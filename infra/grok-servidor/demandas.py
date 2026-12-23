#!/usr/bin/env python3
"""Coleta e envio da rotina `demandas` do grok-servidor. Só biblioteca padrão. Chamado pelo run-demandas.sh.

  demandas.py coletar <arquivo>   lê o Chatwoot, manda a foto "Sem resposta" e grava o que o Grok deve analisar
  demandas.py enviar <arquivo>    valida a resposta do Grok e cria as demandas na Triagem do painel
  demandas.py log <nivel> <texto> registra em Suporte > Logs (origem grok.demandas)
  demandas.py falhou              conta a tentativa (depois de 3, a conversa espera mensagem nova)

As decisões (quem está esperando, o que analisar) são funções puras, testadas em test_demandas.py.
"""
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

MAX_CONVERSAS = 15
MAX_TENTATIVAS = 3
BRASILIA = timezone(timedelta(hours=-3))

# "**+55 41 99999-0000 - Fulano:**\n\ntexto": como o Evolution põe quem falou no grupo
PREFIXO = re.compile(r"^\*\*(\+[0-9 ()-]+?) - (.+?):\*\*\s*", re.S)
# só agradecimento, "ok" ou reação: não é alguém esperando resposta
CORTESIA = re.compile(
    r"^(muito |mto )?(ok(ay)?|obrigad[oa]s?|obg|valeu|vlw|perfeito|certo|combinado|show|beleza|blz|top|"
    r"entendi(do)?|ciente|de nada|excelente|otimo|maravilha|feito|joia|agradeco|gratid[aã]o)"
    r"([ ,!.]*(ok|muito|mto|obrigad[oa]s?|obg|pela (ajuda|atencao)|pelo retorno|pessoal|gente|valeu|a?t[eé] mais))*[ !.,]*$",
    re.I,
)


def sem_acento(s):
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def chave_tel(t):
    """Compara telefone sem ligar para o 9º dígito: 55 + DDD + últimos 8."""
    d = re.sub(r"\D", "", t or "")
    return d[:4] + d[-8:] if d.startswith("55") and len(d) in (12, 13) else d


def mascarar(texto):
    """Cartão, CPF e senha não saem do Chatwoot. (O que vai para o Grok ainda passa pelo mascarar.py.)"""

    def cartao(m):
        d = [int(c) for c in re.sub(r"\D", "", m.group())]
        soma = sum(x if i % 2 == 0 else (x * 2 - 9 if x > 4 else x * 2) for i, x in enumerate(reversed(d)))
        return "[cartão]" if soma % 10 == 0 else m.group()

    texto = re.sub(r"\b\d(?:[ -]?\d){12,18}\b", cartao, texto)
    texto = re.sub(r"\b\d{3}\.\d{3}\.\d{3}-\d{2}\b", "[CPF]", texto)
    return re.sub(r"(?i)\b(senha|password)(\s*(?:é|e|:|=)\s*)\S+", r"\1\2[oculta]", texto)


def ler_mensagem(m, equipe):
    """Mensagem do Chatwoot → o que interessa, ou None (atividade, nota privada, apagada, reação, robô)."""
    attrs = m.get("content_attributes") or {}
    if m.get("message_type") not in (0, 1) or m.get("private") or attrs.get("deleted"):
        return None
    texto = (m.get("content") or "").replace("\\\n", "\n").strip()
    autor = (m.get("sender") or {}).get("name")
    lado = "suporte" if m["message_type"] == 1 else "cliente"
    if lado == "cliente":
        p = PREFIXO.match(texto)
        if p:
            autor, texto = p.group(2).strip(), texto[p.end():].strip()
            if chave_tel(p.group(1)) in equipe:
                lado = "suporte"  # colega respondendo pelo próprio WhatsApp no grupo
        else:
            fone = (m.get("sender") or {}).get("phone_number")
            if fone and chave_tel(fone) in equipe:
                lado = "suporte"
    anexos = [a.get("file_type") or "arquivo" for a in m.get("attachments") or []]
    if not texto and not anexos:
        return None
    if not anexos and not re.search(r"\w", texto):
        return None  # reação pura (só emoji ou símbolo)
    if anexos:
        texto = (texto + " " if texto else "") + "[anexo: " + ", ".join(anexos) + "]"
    return {
        "id": int(m["id"]),
        "em": int(m["created_at"]),
        "lado": lado,
        "autor": autor,
        "texto": mascarar(texto)[:1000],
    }


def cortesia(m):
    return bool(CORTESIA.match(sem_acento(m["texto"]).strip()))


def esperando(msgs):
    """Primeira mensagem do cliente ainda sem resposta (ignora se só agradeceu). None = respondido."""
    bloco = []
    for m in reversed(msgs):
        if m["lado"] == "suporte":
            break
        bloco.append(m)
    uteis = [m for m in reversed(bloco) if not cortesia(m)]
    return uteis[0] if uteis else None


def precisa_analisar(msgs, analisada, agora, espera_min, promessas=True):
    """Cliente trouxe algo novo e nada andou: está esperando há 30 min, ou a conversa parou há 30 min.
    A segunda condição pega o "vou verificar" que ninguém verificou; quem decide se é promessa é o Grok.
    Com promessas=False (tela Regras), só conta quem não teve resposta nenhuma."""
    novas = [m for m in msgs if m["id"] > analisada and m["lado"] == "cliente" and not cortesia(m)]
    if not novas:
        return False
    limite = agora - espera_min * 60
    e = esperando(msgs)
    if e and e["id"] > analisada and e["em"] <= limite:
        return True
    return promessas and msgs[-1]["em"] <= limite


def participantes(ref, brutas):
    """Quem falou no grupo (telefone e nome): a tela Regras usa para sugerir colegas."""
    vistos = {}
    for m in brutas:
        p = PREFIXO.match(m.get("content") or "") if m.get("message_type") == 0 else None
        if p:
            vistos[chave_tel(p.group(1))] = {
                "conversa_ref": ref,
                "telefone": "+" + re.sub(r"\D", "", p.group(1)),
                "nome": p.group(2).strip()[:120] or None,
            }
    return list(vistos.values())


def iso(ts):
    return datetime.fromtimestamp(ts, BRASILIA).isoformat()


# ---------------- rede ----------------


def pedir(url, cab, corpo=None):
    dados = json.dumps(corpo).encode() if corpo is not None else None
    req = urllib.request.Request(url, data=dados, headers={"Content-Type": "application/json", **cab})
    for tentativa in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            if e.code < 500 or tentativa == 2:
                detalhe = e.read(300).decode("utf-8", "replace")
                raise RuntimeError(f"HTTP {e.code} em {url.split('?')[0]}: {detalhe}") from None
        except OSError as e:
            if tentativa == 2:
                raise RuntimeError(f"sem resposta de {url.split('?')[0]}: {e}") from None
        time.sleep(2 * (tentativa + 1))


def painel(caminho, corpo=None):
    cab = {"Authorization": "Bearer " + os.environ["DEMANDAS_PAINEL_TOKEN"]}
    return pedir(os.environ["DEMANDAS_PAINEL_URL"] + caminho, cab, corpo)


def chatwoot(caminho):
    base = os.environ["DEMANDAS_CW_URL"].rstrip("/")
    conta = os.environ["DEMANDAS_CW_CONTA"]
    return pedir(f"{base}/api/v1/accounts/{conta}{caminho}", {"api_access_token": os.environ["DEMANDAS_CW_TOKEN"]})


def conversas_ativas(desde):
    """Conversas com movimento depois de `desde`, mais recentes primeiro."""
    inbox = os.environ.get("DEMANDAS_CW_INBOX")
    vistas = {}
    for pagina in range(1, 41):
        q = f"/conversations?status=all&assignee_type=all&sort_by=last_activity_at_desc&page={pagina}"
        lote = chatwoot(q + (f"&inbox_id={inbox}" if inbox else ""))["data"]["payload"]
        novas = [c for c in lote if c["last_activity_at"] >= desde and c["id"] not in vistas]
        for c in novas:
            vistas[c["id"]] = c
        if not lote or not novas:
            break
    return list(vistas.values())


def mensagens(conv, desde):
    todas, antes = {}, None
    for _ in range(10):
        lote = chatwoot(f"/conversations/{conv}/messages" + (f"?before={antes}" if antes else ""))["payload"]
        novas = [m for m in lote if m["id"] not in todas]
        todas.update((m["id"], m) for m in novas)
        # volta até a última resposta do suporte, senão a espera pareceria mais curta do que é
        respondida = any(m["message_type"] == 1 and not m.get("private") for m in todas.values())
        if not novas or (respondida and min(m["created_at"] for m in lote) < desde):
            break
        antes = min(m["id"] for m in lote)
    return [todas[i] for i in sorted(todas)]


# ---------------- estado ----------------


def carregar():
    try:
        with open(os.environ["DEMANDAS_ESTADO"], encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {"conversas": {}, "lote": {}}


def salvar(estado):
    caminho = os.environ["DEMANDAS_ESTADO"]
    with open(caminho + ".novo", "w", encoding="utf-8") as f:
        json.dump(estado, f, ensure_ascii=False)
    os.chmod(caminho + ".novo", 0o600)
    os.replace(caminho + ".novo", caminho)


# ---------------- passos ----------------


def coletar(destino):
    agora = int(time.time())
    simular = os.environ.get("DEMANDAS_SIMULAR") == "1"
    rotina = painel("/suporte/rotina")
    regras = rotina["regras"]
    if rotina["pular"] and os.environ.get("DEMANDAS_FORCAR") != "1":
        with open(destino, "w", encoding="utf-8") as f:
            json.dump({"conversas": [], "ia": False, "pular": rotina["pular"]}, f)
        print("não rodou: " + rotina["pular"])
        return
    espera, promessas = regras["demanda"]["espera_min"], regras["demanda"]["promessas"]
    inicio = agora - int(os.environ["DEMANDAS_JANELA_H"]) * 3600
    estado = carregar()
    conhecidas = estado["conversas"]
    equipe = {chave_tel(t) for t in rotina["equipe_telefones"]}
    base = os.environ["DEMANDAS_CW_URL"].rstrip("/")
    conta = os.environ["DEMANDAS_CW_CONTA"]

    # equipe mudou na tela Regras: relê 7 dias, porque quem era "cliente" pode ser colega que já respondeu
    versao = hashlib.sha256(",".join(sorted(equipe)).encode()).hexdigest()[:12]
    releitura = estado.get("equipe") != versao
    estado["equipe"] = versao
    ativas = conversas_ativas(min(inicio, agora - 7 * 86400) if releitura else inicio)
    foto, analisar, gente = [], [], []
    for c in ativas:
        ref = str(c["id"])
        e = conhecidas.setdefault(ref, {"atividade": 0, "analisada": 0, "tentativas": 0, "pendente": False})
        # sem mensagem nova e sem análise esperando os 30 min: nada mudou desde a última rodada
        if e["atividade"] == c["last_activity_at"] and not e["pendente"] and not releitura:
            continue
        brutas = mensagens(c["id"], inicio)
        gente += participantes(ref, brutas)
        msgs = [x for x in (ler_mensagem(m, equipe) for m in brutas) if x]
        e["atividade"] = c["last_activity_at"]
        if not msgs:
            e["pendente"] = False
            continue
        quem = (c.get("meta") or {}).get("sender") or {}
        link = f"{base}/app/accounts/{conta}/conversations/{ref}"
        ini = esperando(msgs)
        foto.append({
            "conversa_ref": ref,
            "nome": (quem.get("name") or "")[:200] or None,
            "jid": quem.get("identifier") or quem.get("phone_number"),
            "link": link,
            "ultima_msg_ref": str(msgs[-1]["id"]),
            "ultima_em": iso(msgs[-1]["em"]),
            "esperando_desde": iso(ini["em"]) if ini else None,
            "autor": (ini["autor"] or "")[:120] or None if ini else None,
            "trecho": ini["texto"][:400] if ini else None,
        })
        recente = c["last_activity_at"] >= inicio  # conversa só da releitura não vai para o Grok
        novas = recente and any(m["id"] > e["analisada"] and m["lado"] == "cliente" and not cortesia(m) for m in msgs)
        e["pendente"] = novas
        if novas and precisa_analisar(msgs, e["analisada"], agora, espera, promessas):
            analisar.append((ini["em"] if ini else msgs[-1]["em"], ref, quem.get("name"), link, msgs, e["analisada"]))

    # sai do estado quem saiu da janela
    vivas = {str(c["id"]) for c in ativas}
    estado["conversas"] = {k: v for k, v in conhecidas.items() if k in vivas}

    abertas = {}
    for d in rotina["demandas_abertas"]:
        abertas.setdefault(d["conversa_ref"], []).append({"titulo": d["titulo"], "assunto": d["assunto"]})

    # quem espera há mais tempo primeiro; o que passar do limite fica para a próxima rodada
    analisar.sort(key=lambda x: x[0])
    lote, para_grok = {}, []
    for i, (_, ref, nome, link, msgs, analisada) in enumerate(analisar[:MAX_CONVERSAS], 1):
        corte = msgs[-40:]
        apelidos = {f"m{j}": m for j, m in enumerate(corte, 1)}
        lote[f"c{i}"] = {"ref": ref, "link": link, "ultima": msgs[-1]["id"], "analisada": analisada, "mensagens": apelidos}
        para_grok.append({
            "conversa": f"c{i}",
            "grupo": nome,
            "demandas_abertas": abertas.get(ref, []),
            "mensagens": [
                {
                    "id": k,
                    "quando": iso(m["em"])[:16],
                    "lado": m["lado"],
                    "autor": m["autor"],
                    "texto": m["texto"],
                    "ja_analisada": m["id"] <= analisada,
                }
                for k, m in apelidos.items()
            ],
        })
    estado["lote"] = lote
    if not simular:
        painel("/suporte/conversas", {"conversas": foto, "participantes": gente})
        salvar(estado)
    else:
        os.environ["DEMANDAS_ESTADO"] += ".simulacao"
        salvar(estado)
    with open(destino, "w", encoding="utf-8") as f:
        json.dump(
            {
                "agora": iso(agora)[:16],
                "ia": regras["rotina"]["ia"],
                "regras_do_time": {
                    k: regras["demanda"][k]
                    for k in ("espera_min", "promessas", "considerar", "nao_considerar", "prioridades")
                },
                "assuntos_ja_usados": rotina["assuntos"],
                "conversas": para_grok,
            },
            f,
            ensure_ascii=False,
            indent=1,
        )
    esperam = sum(1 for x in foto if x["esperando_desde"])
    print(f"lidas={len(foto)} sem_resposta={esperam} analisar={len(para_grok)}")


def texto(v, maximo):
    return re.sub(r"[ \t]+", " ", v).strip()[:maximo] or None if isinstance(v, str) else None


def prazo(v):
    """Só aceita data que faz sentido (de hoje até 60 dias); sem hora, vale o fim do dia."""
    if not isinstance(v, str):
        return None
    try:
        d = datetime.fromisoformat(v)
    except ValueError:
        return None
    if len(v) <= 10:
        d = d.replace(hour=23, minute=59)
    d = d.replace(tzinfo=BRASILIA) if d.tzinfo is None else d
    agora = datetime.now(BRASILIA)
    return d.isoformat() if agora - timedelta(days=1) < d < agora + timedelta(days=60) else None


def montar(d, lote):
    """Item do Grok → corpo do POST /suporte/demandas, ou None se não bate com o que foi enviado a ele.
    Trechos, autor e link vêm do que foi lido no Chatwoot, nunca do texto do Grok."""
    c = lote.get(d.get("conversa")) if isinstance(d, dict) else None
    titulo, assunto = (texto(d.get("titulo"), 200), texto(d.get("assunto"), 60)) if c else (None, None)
    ids = d.get("mensagens") if c else None
    citadas = [c["mensagens"][k] for k in ids if k in c["mensagens"]] if isinstance(ids, list) else []
    do_cliente = [m for m in citadas if m["lado"] == "cliente"]
    if not (titulo and assunto and do_cliente):
        return None
    citadas.sort(key=lambda m: m["id"])
    # a referência é a primeira mensagem NOVA: citar também a antiga não pode parecer repetição da demanda anterior
    novas = [m for m in do_cliente if m["id"] > c.get("analisada", 0)] or do_cliente
    prio = d.get("prioridade")
    tipo = d.get("tipo_sugerido")
    return {
        "titulo": titulo,
        "origem": "whatsapp",
        "origem_ref": f"chatwoot:{c['ref']}:{min(m['id'] for m in novas)}:{assunto}"[:200],
        "origem_link": c["link"],
        "conversa_ref": c["ref"],
        "solicitante": do_cliente[0]["autor"],
        "assunto": assunto,
        "assunto_rotulo": texto(d.get("assunto_rotulo"), 120),
        "prioridade": prio if prio in ("critica", "alta", "media", "baixa") else "media",
        "prazo_em": prazo(d.get("prometido_para")),
        "contexto": {
            "resumo": texto(d.get("resumo"), 2000),
            "problema": texto(d.get("problema"), 4000),
            "como_replicar": texto(d.get("como_replicar"), 4000),
            "evidencias": texto(d.get("evidencias"), 4000),
            "observacoes": texto(d.get("observacoes"), 4000),
            "tipo_sugerido": tipo if tipo in ("bug", "melhoria") else None,
            "trechos": [
                {"quando": iso(m["em"]), "autor": m["autor"], "lado": m["lado"], "texto": m["texto"]}
                for m in citadas[-20:]
            ],
        },
    }


def enviar(origem):
    simular = os.environ.get("DEMANDAS_SIMULAR") == "1"
    if simular:
        os.environ["DEMANDAS_ESTADO"] += ".simulacao"
    estado = carregar()
    with open(origem, encoding="utf-8") as f:
        itens = json.load(f)["demandas"]
    criadas = juntadas = ignoradas = 0
    for d in itens if isinstance(itens, list) else []:
        corpo = montar(d, estado["lote"])
        if not corpo:
            ignoradas += 1
            continue
        if simular:
            print(json.dumps(corpo, ensure_ascii=False, indent=1), file=sys.stderr)
            criadas += 1
            continue
        r = painel("/suporte/demandas", corpo)
        if r.get("duplicada"):
            juntadas += 1
        else:
            criadas += 1
    # só agora a conversa conta como analisada: se o envio falhar no meio, repetir não duplica (origem_ref)
    for c in estado["lote"].values():
        e = estado["conversas"].get(c["ref"])
        if e:
            e.update(analisada=c["ultima"], tentativas=0, pendente=False)
    estado["lote"] = {}
    salvar(estado)
    print(f"criadas={criadas} juntadas={juntadas} ignoradas={ignoradas}")


def falhou():
    if os.environ.get("DEMANDAS_SIMULAR") == "1":
        return
    estado = carregar()
    for c in estado["lote"].values():
        e = estado["conversas"].get(c["ref"])
        if not e:
            continue
        e["tentativas"] += 1
        if e["tentativas"] >= MAX_TENTATIVAS:
            e.update(analisada=c["ultima"], tentativas=0, pendente=False)
    estado["lote"] = {}
    salvar(estado)


def registrar(nivel, mensagem):
    if os.environ.get("DEMANDAS_SIMULAR") == "1":
        return
    painel("/logs", {"nivel": nivel, "origem": "grok.demandas", "mensagem": mensagem[:2000]})


if __name__ == "__main__":
    passos = {"coletar": coletar, "enviar": enviar, "falhou": falhou, "log": registrar}
    if len(sys.argv) < 2 or sys.argv[1] not in passos:
        sys.exit(__doc__)
    try:
        passos[sys.argv[1]](*sys.argv[2:])
    except (RuntimeError, KeyError, ValueError, OSError) as erro:
        sys.exit(f"demandas: {type(erro).__name__}: {erro}")
