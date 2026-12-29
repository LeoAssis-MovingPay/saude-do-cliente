#!/usr/bin/env python3
"""Rotina `encerrar` do grok-servidor: relê o que está parado no modo Suporte e encerra o que já acabou.
Separada da `demandas`: outra hora, outro estado, outro log. Chamada pelo run-encerrar.sh.

  encerrar.py coletar           pergunta ao painel o que está parado, relê no Chatwoot, encerra o óbvio (sem IA) e
                                põe na fila o que precisa do Grok
  encerrar.py proximo <arquivo> separa o próximo lote para o Grok (imprime quantas conversas tem)
  encerrar.py enviar <arquivo>  valida a resposta do Grok e manda ao painel
  encerrar.py falhou            conta a tentativa do lote (depois de 3, espera mensagem nova)
  encerrar.py fim               fecha a rodada e imprime o resumo
  encerrar.py log <nivel> <texto>

Quem decide se conclui ou só sugere é o painel (Regras > Encerramento).
"""
import hashlib
import json
import os
import sys
import time
from datetime import datetime

import demandas as d

LOTE = 10
MAX_FILA = 60  # conversas por rodada; o resto fica para a próxima
LETRAS = 9000  # por conversa
MAX_TENTATIVAS = 3
SIMULAR = os.environ.get("DEMANDAS_SIMULAR") == "1"


def ts(v):
    return int(datetime.fromisoformat(v.replace("Z", "+00:00")).timestamp()) if v else 0


def dia_hora(t):
    return datetime.fromtimestamp(t, d.BRASILIA).strftime("%d/%m às %H:%M")


def pela_regra(msgs):
    """(motivo, frase) quando nem precisa de IA; None quando ainda tem alguém esperando."""
    if not msgs or d.esperando(msgs):
        return None
    ultima = msgs[-1]
    if ultima["lado"] == "cliente":
        return "agradecimento", f"O cliente só agradeceu: \"{ultima['texto'][:120]}\""
    return "respondida", f"{ultima['autor'] or 'O suporte'} respondeu em {dia_hora(ultima['em'])}"


def antiga(espera, dias, agora):
    """Frase quando a espera passou do limite de Regras > Encerramento (0 = não encerra por tempo)."""
    parada = int(agora - espera) // 86400 if espera is not None else 0
    return f"Parada há {parada} dias sem mensagem nova" if dias and parada >= dias else None


def agrupar(conversas, demandas):
    """Uma leitura por conversa: a espera e as demandas dela vão juntas. Mais antigas primeiro."""
    g = {}
    for c in conversas:
        g[c["conversa_ref"]] = {"ref": c["conversa_ref"], "nome": c["nome"], "espera": ts(c["esperando_desde"]), "demandas": []}
    for x in demandas:
        i = g.setdefault(x["conversa_ref"], {"ref": x["conversa_ref"], "nome": x["nome"], "espera": None, "demandas": []})
        trechos = x["trechos"] or []
        i["demandas"].append({
            "id": x["id"], "titulo": x["titulo"], "resumo": x["resumo"], "proximo_passo": x["proximo_passo"],
            "desde": min([ts(t["quando"]) for t in trechos] or [ts(x["criado_em"])]),
        })
    return sorted(g.values(), key=lambda i: min([i["espera"] or 1 << 40] + [x["desde"] for x in i["demandas"]]))


def carregar():
    try:
        with open(os.environ["ENCERRAR_ESTADO"], encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def salvar(est):
    caminho = os.environ["ENCERRAR_ESTADO"]
    with open(caminho + ".novo", "w", encoding="utf-8") as f:
        json.dump(est, f, ensure_ascii=False)
    os.chmod(caminho + ".novo", 0o600)
    os.replace(caminho + ".novo", caminho)


def mandar(est, corpo):
    if SIMULAR:
        r = {
            "conversas": len(corpo.get("conversas", [])),
            "concluidas": sum(x["resolvida"] for x in corpo.get("demandas", [])),
            "sugeridas": 0,
        }
    else:
        r = d.painel("/suporte/revisao", corpo)
    soma = est.setdefault("soma", {})
    for k in ("conversas", "concluidas", "sugeridas"):
        soma[k] = soma.get(k, 0) + r[k]


def mostrar(titulo, frase):
    if SIMULAR:
        print(f"  {titulo[:70]}: {frase}", file=sys.stderr)


def coletar():
    entrada = d.painel("/suporte/revisao")
    est = carregar()
    est["soma"], est["fila"], est["lote"] = {}, [], {}
    if entrada["pular"] and os.environ.get("DEMANDAS_FORCAR") != "1":
        salvar(est)
        print("não rodou: " + entrada["pular"])
        return
    equipe = {d.chave_tel(t) for t in entrada["equipe_telefones"]}
    versao = hashlib.sha256(",".join(sorted(equipe)).encode()).hexdigest()[:12]
    if est.get("equipe") != versao:  # quem era "cliente" pode ser colega: o que já foi visto precisa de outra olhada
        est["equipe"], est["vistas"] = versao, {}
    vistas = est.setdefault("vistas", {})
    itens = agrupar(entrada["conversas"], entrada["demandas"])
    vivas = {"c:" + i["ref"] for i in itens}
    # as demandas ficam: se alguém reabrir uma que a rotina concluiu, ela não pode concluir de novo sem mensagem nova
    vistas = {k: v for k, v in vistas.items() if k in vivas or k.startswith("d:")}
    est["vistas"] = vistas = dict(list(vistas.items())[-3000:])
    prontas, falhas = [], []
    for i in itens:
        ref = i["ref"]
        try:
            pagina = d.chatwoot(f"/conversations/{ref}/messages")["payload"]
            ultima = max((m["id"] for m in pagina), default=0)
            velha = antiga(i["espera"], entrada["dias_parada"], time.time())
            espera = i["espera"] is not None and (bool(velha) or vistas.get("c:" + ref) != ultima)
            abertas = [x for x in i["demandas"] if vistas.get("d:" + x["id"]) != ultima]
            if not espera and not abertas:
                continue  # nada novo desde a última vez que foi analisada
            desde = min([i["espera"] or 1 << 40] + [x["desde"] for x in abertas])
            msgs = [x for x in (d.ler_mensagem(m, equipe) for m in d.mensagens(ref, desde - 86400)) if x]
        except RuntimeError as erro:
            if "HTTP 404" in str(erro):
                if i["espera"] is not None:
                    prontas.append({"conversa_ref": ref, "ultima_msg_ref": None, "ultima_em": None, "motivo": "apagada",
                                    "texto": "A conversa não existe mais no Chatwoot"})
            else:
                falhas.append(f"conversa {ref}: {erro}")
            continue
        if not msgs:
            continue
        if espera and (regra := pela_regra(msgs) or (velha and ("antiga", velha))):
            prontas.append({"conversa_ref": ref, "ultima_msg_ref": str(msgs[-1]["id"]), "ultima_em": d.iso(msgs[-1]["em"]),
                            "motivo": regra[0], "texto": d.cortar(regra[1], 400)})
            mostrar(i["nome"] or ref, regra[1])
            espera = False
        # demanda sem nada depois do pedido: não tem como ter sido resolvida ali
        abertas = [x for x in abertas if any(m["em"] > x["desde"] for m in msgs)]
        if entrada["ia"] and (espera or abertas) and len(est["fila"]) < MAX_FILA:
            est["fila"].append({"ref": ref, "nome": i["nome"], "espera": i["espera"] if espera else None, "ultima": ultima,
                                "demandas": abertas, "mensagens": d.caber(msgs, LETRAS)})
    if falhas and len(falhas) == len(itens):
        raise RuntimeError(f"nenhuma conversa lida; {falhas[0]}")
    for k in range(0, len(prontas), 500):
        mandar(est, {"conversas": prontas[k : k + 500]})
    salvar(est)
    if falhas:
        registrar("aviso", f"{len(falhas)} conversa(s) não lida(s); {falhas[0]}")
    print(f"paradas={len(itens)} encerradas_sem_ia={len(prontas)} para_o_grok={len(est['fila'])}")


def proximo(destino):
    est = carregar()
    fila = est.get("fila") or []
    est["lote"], para_grok = {}, []
    for n, i in enumerate(fila[:LOTE], 1):
        apelidos = {f"m{j}": m for j, m in enumerate(i["mensagens"], 1)}
        dem = {f"d{j}": x for j, x in enumerate(i["demandas"], 1)}
        est["lote"][f"c{n}"] = {**{k: i[k] for k in ("ref", "nome", "espera", "ultima")}, "mensagens": apelidos, "demandas": dem}
        para_grok.append({
            "conversa": f"c{n}",
            "grupo": i["nome"],
            "na_lista_sem_resposta": i["espera"] is not None,
            "demandas": [
                {"demanda": k, "titulo": x["titulo"], "aberta_em": d.iso(x["desde"])[:16], "resumo": x["resumo"],
                 "proximo_passo": x["proximo_passo"]}
                for k, x in dem.items()
            ],
            "mensagens": [
                {"id": k, "quando": d.iso(m["em"])[:16], "lado": m["lado"], "autor": m["autor"], "texto": m["texto"]}
                for k, m in apelidos.items()
            ],
        })
    est["fila"] = fila[LOTE:]
    salvar(est)
    with open(destino, "w", encoding="utf-8") as f:
        json.dump({"agora": d.iso(int(time.time()))[:16], "conversas": para_grok}, f, ensure_ascii=False, indent=1)
    print(len(para_grok))


def citadas(ids, mensagens, depois):
    """As mensagens que o Grok citou, só as que existem e vieram depois do pedido."""
    ids = ids if isinstance(ids, list) else []
    achadas = [mensagens[k] for k in ids if isinstance(k, str) and k in mensagens]
    return sorted((m for m in achadas if m["em"] > depois), key=lambda m: m["id"])


def conferir(resposta, lote):
    """Resposta do Grok → corpo do POST /suporte/revisao. Sem prova na conversa (mensagem posterior), não encerra."""
    conversas, demandas, respondidos = [], [], set()
    itens = resposta.get("conversas") if isinstance(resposta, dict) else None
    for r in itens if isinstance(itens, list) else []:
        c = lote.get(r.get("conversa")) if isinstance(r, dict) and isinstance(r.get("conversa"), str) else None
        if not c or r["conversa"] in respondidos:
            continue
        respondidos.add(r["conversa"])
        msgs = list(c["mensagens"].values())
        frase = d.texto(r.get("motivo"), 400)
        situacao = r.get("situacao")
        if c["espera"] is not None and frase and situacao in ("respondida", "agradecimento"):
            # "respondida" precisa apontar a resposta; "agradecimento", a mensagem que só agradece
            if citadas(r.get("mensagens"), c["mensagens"], c["espera"] - (situacao == "agradecimento")):
                conversas.append({"conversa_ref": c["ref"], "ultima_msg_ref": str(msgs[-1]["id"]),
                                  "ultima_em": d.iso(msgs[-1]["em"]), "motivo": situacao, "texto": frase})
        for x in r.get("demandas") if isinstance(r.get("demandas"), list) else []:
            alvo = c["demandas"].get(x.get("demanda")) if isinstance(x, dict) and isinstance(x.get("demanda"), str) else None
            motivo = d.texto(x.get("motivo"), 400) if alvo else None
            if not motivo:
                continue
            provas = citadas(x.get("mensagens"), c["mensagens"], alvo["desde"])
            demandas.append({
                "id": alvo["id"],
                "resolvida": x.get("resolvida") is True and bool(provas),
                "motivo": motivo,
                "trechos": [{"quando": d.iso(m["em"]), "autor": d.cortar(m["autor"] or "", 120) or None, "lado": m["lado"],
                             "texto": m["texto"]} for m in provas[-5:]],
            })
    return {"conversas": conversas, "demandas": demandas}, respondidos


def marcar_vistas(est, chaves):
    for k in chaves:
        c = est["lote"][k]
        if c["espera"] is not None:
            est["vistas"]["c:" + c["ref"]] = c["ultima"]
        for x in c["demandas"].values():
            est["vistas"]["d:" + x["id"]] = c["ultima"]


def enviar(origem):
    est = carregar()
    with open(origem, encoding="utf-8") as f:
        corpo, respondidos = conferir(json.load(f), est["lote"])
    nomes = {c["ref"]: c["nome"] or c["ref"] for c in est["lote"].values()}
    titulos = {x["id"]: x["titulo"] for c in est["lote"].values() for x in c["demandas"].values()}
    for c in corpo["conversas"]:
        mostrar(nomes[c["conversa_ref"]], c["texto"])
    for x in corpo["demandas"]:
        if x["resolvida"]:
            mostrar("demanda " + titulos[x["id"]], x["motivo"])
    mandar(est, corpo)
    marcar_vistas(est, respondidos)
    # o que o Grok pulou conta como tentativa, para não voltar toda rodada
    tentativa(est, [k for k in est["lote"] if k not in respondidos])
    est["lote"] = {}
    salvar(est)


def tentativa(est, chaves):
    t = est.setdefault("tentativas", {})
    for k in chaves:
        ref = est["lote"][k]["ref"]
        t[ref] = t.get(ref, 0) + 1
        if t[ref] >= MAX_TENTATIVAS:
            marcar_vistas(est, [k])
            del t[ref]


def falhou():
    est = carregar()
    tentativa(est, list(est.get("lote") or {}))
    est["lote"], est["fila"] = {}, []
    salvar(est)


def fim():
    est = carregar()
    if not SIMULAR:
        d.painel("/suporte/revisao", {"fim": True})
    s, est["fila"] = est.get("soma") or {}, []
    salvar(est)
    if SIMULAR:
        print(f"SIMULAÇÃO, nada foi mudado: {s.get('conversas', 0)} conversa(s) sairiam da lista, {s.get('concluidas', 0)} "
              "demanda(s) parecem resolvidas (concluir ou só sugerir depende das regras)")
        return
    partes = [f"{s.get('conversas', 0)} conversa(s) encerrada(s)", f"{s.get('concluidas', 0)} demanda(s) concluída(s)",
              f"{s.get('sugeridas', 0)} sugerida(s)"]
    print(", ".join(partes))


def registrar(nivel, mensagem):
    if not SIMULAR:
        d.painel("/logs", {"nivel": nivel, "origem": "grok.encerrar", "mensagem": d.cortar(mensagem, 2000)})


if __name__ == "__main__":
    passos = {"coletar": coletar, "proximo": proximo, "enviar": enviar, "falhou": falhou, "fim": fim, "log": registrar}
    if len(sys.argv) < 2 or sys.argv[1] not in passos:
        sys.exit(__doc__)
    try:
        passos[sys.argv[1]](*sys.argv[2:])
    except (RuntimeError, KeyError, ValueError, OSError) as erro:
        sys.exit(f"encerrar: {type(erro).__name__}: {erro}")
