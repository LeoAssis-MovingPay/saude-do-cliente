#!/usr/bin/env python3
"""Rotina `uso` do grok-servidor: transações, URs e saúde da registradora de cada cliente. Sem IA e só leitura.

  uso.py conexoes   só confere se o MySQL e o MongoDB respondem e conta ao painel (cron de 15 em 15 min)
  uso.py testar     confere MySQL, MongoDB e painel, um dia só; não grava nada
  uso.py simular    lê tudo e mostra o que mandaria; não manda nada (o que leu fica guardado para a próxima rodada)
  uso.py rodar      lê e manda ao painel (POST /ingest/tpv, /ingest/uso e /ingest/registradora)
  uso.py pedidos    roda só o que alguém pediu nos botões da tela Logs (cron de 5 em 5 min)

Opção --aceitar-tpv: troca o TPV que o painel já tem mesmo que venha mais de 5% diferente.

Do MySQL e do MongoDB saem só totais por cliente e dia (contagens e TPV): nenhum nome, documento ou conta.
Cada consulta cobre um dia, com tempo máximo, para não pesar na réplica. O que já foi lido fica em estado/uso.json:
se parar no meio, continua de onde estava. Se um dos bancos falhar, manda o que o outro trouxe e avisa nos logs.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

MESES = 4  # o último fechado e os 3 anteriores (a média da queda de uso)
DIAS_INICIAL, DIAS_ROTINA = 21, 8  # registradora: na primeira vez e nas seguintes
RELER_TX = 3  # dias recentes de transação lidos de novo (chegam atrasadas)
TEMPO_S = 120
BRASILIA = timezone(timedelta(hours=-3))
LOTE = 2000


# ---------------- Contas (testadas em test_uso.py) ----------------

def meses_fechados(hoje, n=MESES):
    """['2026-08', ..., '2026-11'] para um dia de dezembro."""
    r, y, m = [], hoje.year, hoje.month
    for _ in range(n):
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
        r.append(f"{y}-{m:02d}")
    return r[::-1]


def limites_do_mes(mes):
    y, m = map(int, mes.split("-"))
    return date(y, m, 1), date(y + m // 12, m % 12 + 1, 1)


def dias_entre(de, ate):
    """De `de` até a véspera de `ate`."""
    return [(de + timedelta(days=i)).isoformat() for i in range((ate - de).days)]


def dias_a_ler(ja_lidos, meses, hoje):
    """Dias dos meses fechados que faltam, mais os últimos (transação que chegou atrasada)."""
    recentes = {(hoje - timedelta(days=i)).isoformat() for i in range(1, RELER_TX + 1)}
    todos = [d for m in meses for d in dias_entre(*limites_do_mes(m))]
    return [d for d in todos if d not in ja_lidos or d in recentes]


def parcelas_a_ler(guardadas, dias, hoje):
    """O que falta e os últimos dias (a UR chega depois da venda), uma vez por dia de rodada. Do mais novo ao mais antigo."""
    recente = (hoje - timedelta(days=DIAS_ROTINA)).isoformat()
    return [
        d
        for d in sorted(dias, reverse=True)
        if d not in guardadas or (d >= recente and guardadas[d]["em"] != hoje.isoformat())
    ]


def somar_meses(por_dia, meses):
    """{mes: {cliente: n}}, só dos meses com todos os dias lidos."""
    r = {}
    for m in meses:
        dias = dias_entre(*limites_do_mes(m))
        if all(d in por_dia for d in dias):
            s = defaultdict(int)
            for d in dias:
                for c, n in por_dia[d].items():
                    s[c] += n
            r[m] = dict(s)
    return r


def itens_de_tpv(vendas, meses):
    """TPV e transações por cliente, só dos meses com todos os dias lidos."""
    n = somar_meses({d: {c: v[0] for c, v in x.items()} for d, x in vendas.items()}, meses)
    centavos = somar_meses({d: {c: v[1] for c, v in x.items()} for d, x in vendas.items()}, meses)
    return [
        {"customer_id": c, "mes": m, "valor_centavos": v, "transacoes": n[m][c]}
        for m in sorted(centavos)
        for c, v in sorted(centavos[m].items())
    ]


def itens_de_uso(tx, urs):
    """Junta transações e URs por cliente e mês. Mês lido e cliente ausente = zero, se ele aparece em outro mês."""
    itens = {}
    for campo, por_mes in (("transacoes", tx), ("urs", urs)):
        clientes = {c for m in por_mes.values() for c in m}
        for mes, m in por_mes.items():
            for c in clientes:
                itens.setdefault((c, mes), {"customer_id": c, "mes": mes})[campo] = m.get(c, 0)
    return [itens[k] for k in sorted(itens)]


def credencial(envios_loja, aceitas):
    """envios_loja: [{status, http, sem_token, n}] do cadastro de lojas do cliente na registradora."""
    if any(e["status"] == "success" for e in envios_loja) or not envios_loja:
        return "ok"
    if any(e["http"] in (401, 403) for e in envios_loja):
        return "recusada"
    if aceitas == 0 and any(e["sem_token"] for e in envios_loja):
        return "sem_token"
    return "ok"


def montar_registradora(refs, dias, envios, parcelas, lojas, paradas=None):
    """
    refs: {ref: {cliente, registradora, ultima}} · dias: lidos nesta rodada
    envios: {dia: [{ref, categoria, bandeira, n}]} · paradas: {ref: [{codigo, lojas, urs, maior, http}]} · parcelas: {dia: {cliente: [parcelas, com_ur]}} ou None · lojas: {ref: [...]}
    As parcelas são por cliente: entram só na primeira referência dele, para não contar em dobro.
    """
    itens, com_parcelas = [], set()
    for ref, r in sorted(refs.items()):
        linhas, motivos, aceitas_total = [], {}, 0
        levar = parcelas is not None and r["cliente"] not in com_parcelas
        com_parcelas.add(r["cliente"])
        for d in dias:
            doDia = [e for e in envios.get(d, []) if e["ref"] == ref]
            urs = sum(e["n"] for e in doDia)
            aceitas = sum(e["n"] for e in doDia if e["categoria"] == "aceita")
            aceitas_total += aceitas
            for e in doDia:
                if e["categoria"] != "aceita":
                    m = motivos.setdefault(e["categoria"], {"codigo": e["categoria"], "urs": 0, "desde": d})
                    m["urs"] += e["n"]
                    m["desde"] = min(m["desde"], d)
            p = parcelas.get(d) if levar else None
            n, com = p.get(r["cliente"], [0, 0]) if p is not None else (None, None)
            detalhe = defaultdict(int)
            for e in doDia:
                detalhe[(e["categoria"], e.get("bandeira") or "?")] += e["n"]
            linhas.append(
                {
                    "dia": d, "parcelas": n, "parcelas_com_ur": com, "urs": urs, "aceitas": aceitas,
                    "detalhe": [{"motivo": m, "bandeira": b, "urs": x} for (m, b), x in sorted(detalhe.items())],
                }
            )
        itens.append(
            {
                "customer_id": r["cliente"],
                "registradora": r["registradora"],
                "credencial": credencial(lojas.get(ref, []), aceitas_total),
                "ultima_ur": r.get("ultima"),
                "dias": linhas,
                "motivos": sorted(motivos.values(), key=lambda m: -m["urs"]),
                "lojas": (paradas or {}).get(ref, []),
                "referencia": ref,
            }
        )
    return itens


# ---------------- MySQL (réplica) ----------------

class Mysql:
    def __init__(self):
        import mysql.connector

        e = os.environ
        self.con = mysql.connector.connect(
            host=e["MYSQL_HOST"],
            port=int(e.get("MYSQL_PORT") or 33306),
            user=e["MYSQL_USER"],
            password=e.get("MYSQL_PASS") or e.get("MYSQL_PASSWORD") or "",
            database=e.get("MYSQL_DB") or "ebdb",
            use_pure=True,  # o Warpgate pede a senha em claro (dentro do SSL); a versão em C recusa
            connection_timeout=20,
            autocommit=True,
        )

    def consultar(self, sql, params):
        c = self.con.cursor()
        try:
            c.execute(sql, params)
            return c.fetchall()
        finally:
            c.close()

    def vendas(self, dia):
        """{cliente: [transações aprovadas, valor em centavos]} do dia."""
        seguinte = (date.fromisoformat(dia) + timedelta(days=1)).isoformat()
        r = self.consultar(
            f"""SELECT /*+ MAX_EXECUTION_TIME({TEMPO_S * 1000}) */ t.customers_id, COUNT(*), SUM(IFNULL(t.amount, 0))
                  FROM transactions t
                 WHERE t.status = 'APPR' AND t.distributor_id IS NULL
                   AND t.start_date >= %s AND t.start_date < %s
                 GROUP BY t.customers_id""",
            (f"{dia} 00:00:00", f"{seguinte} 00:00:00"),
        )
        return {str(c): [int(n), round(v * 100)] for c, n, v in r if c is not None}

    def parcelas(self, dia, clientes):
        """Parcelas que precisam de UR e quantas têm: mesmas condições da task que gera as URs."""
        seguinte = (date.fromisoformat(dia) + timedelta(days=1)).isoformat()
        marcas = ",".join(["%s"] * len(clientes))
        r = self.consultar(
            f"""SELECT /*+ MAX_EXECUTION_TIME({TEMPO_S * 1000}) */ t.customers_id, COUNT(*),
                       SUM(CASE WHEN IFNULL(p.chave_registro, '') <> '' THEN 1 ELSE 0 END)
                  FROM transactions t
                  JOIN payables p ON p.transactions_id = t.id
                  JOIN merchants m ON m.id = t.merchants_id
                   AND m.registradora_informe_registro = 1 AND m.deleted_at IS NULL
                 WHERE t.status = 'APPR' AND t.card_brand <> 'PIX'
                   AND (p.status = 'waiting_funds' OR IFNULL(p.chave_registro, '') <> '')
                   AND t.created_at >= %s AND t.created_at < %s
                   AND t.customers_id IN ({marcas})
                 GROUP BY t.customers_id""",
            # created_at é UTC: o dia de Brasília começa às 03:00
            (f"{dia} 03:00:00", f"{seguinte} 03:00:00", *clientes),
        )
        return {str(c): [int(n), int(com or 0)] for c, n, com in r}


# ---------------- MongoDB (registradora) ----------------

def _categoria():
    def motivo(regex):
        return {"$regexMatch": {"input": {"$ifNull": ["$motivo", ""]}, "regex": regex, "options": "i"}}

    return {
        "$switch": {
            "branches": [
                {"case": {"$eq": ["$ok", 1]}, "then": "aceita"},
                {"case": motivo("registrado ou inativo"), "then": "loja_sem_cadastro"},
                {"case": motivo("sem token"), "then": "sem_token"},
                {"case": motivo("hor.rio"), "then": "fora_horario"},
                {"case": {"$eq": ["$status", "failed"]}, "then": "erro_registradora"},
            ],
            "default": "outro",
        }
    }


# cada registradora guarda a bandeira e a loja num lugar do envio
BANDEIRA = {"$ifNull": ["$payload.codigoArranjoPagamento", {"$ifNull": ["$payload.data.payment_arrangement", {"$first": "$payload.receivables.paymentScheme"}]}]}
LOJA = {
    "$ifNull": [
        "$payload.documentoUsuarioFinalRecebedor",
        {"$ifNull": ["$payload.data.commercial_establishment_document_number", {"$first": "$payload.receivables.originalAssetHolder"}]},
    ]
}


class Mongo:
    def __init__(self):
        import warnings

        from pymongo import MongoClient

        warnings.filterwarnings("ignore", message="Unknown option", module="pymongo")
        self.cli = MongoClient(
            os.environ["MONGO_URI"], readPreference="secondaryPreferred", serverSelectionTimeoutMS=15000, appname="saude-uso"
        )
        self.db = self.cli[os.environ.get("MONGO_DB") or "registradora"]

    @staticmethod
    def instante(dia, mais=0):
        return datetime.combine(date.fromisoformat(dia) + timedelta(days=mais), datetime.min.time(), BRASILIA)

    def envios(self, dia):
        """URs novas enviadas no dia, por cliente: aceitas ou o motivo de ter parado. Conta UR, não tentativa."""
        r = self.db.Transmission.aggregate(
            [
                {"$match": {"operationType": "Receivable", "createdAt": {"$gte": self.instante(dia), "$lt": self.instante(dia, 1)}}},
                {"$project": {"customerReference": 1, "operationReference": 1, "registerName": 1, "status": 1, "lastReason": 1, "arr": BANDEIRA}},
                {
                    "$group": {
                        "_id": {"ref": "$customerReference", "ur": "$operationReference"},
                        "arr": {"$last": "$arr"},
                        "reg": {"$last": "$registerName"},
                        "ok": {"$max": {"$cond": [{"$eq": ["$status", "success"]}, 1, 0]}},
                        "status": {"$last": "$status"},
                        "motivo": {"$last": "$lastReason"},
                    }
                },
                {"$group": {"_id": {"ref": "$_id.ref", "reg": "$reg", "arr": "$arr", "cat": _categoria()}, "n": {"$sum": 1}}},
            ],
            maxTimeMS=TEMPO_S * 1000,
            allowDiskUse=True,
        )
        return [
            {"ref": x["_id"]["ref"], "reg": x["_id"].get("reg"), "bandeira": str(x["_id"].get("arr") or "?")[:12], "categoria": x["_id"]["cat"], "n": x["n"]}
            for x in r
            if x["_id"].get("ref")
        ]

    def paradas(self, hoje):
        """Quantas lojas cada motivo atinge em 21 dias. O documento da loja só serve para contar: não sai do MongoDB."""
        r = self.db.Transmission.aggregate(
            [
                {"$match": {"operationType": "Receivable", "status": {"$in": ["failed", "ignored"]}, "createdAt": {"$gte": self.instante(hoje, -DIAS_INICIAL)}}},
                {"$project": {"customerReference": 1, "operationReference": 1, "status": 1, "motivo": "$lastReason", "http": "$response.status", "loja": LOJA, "ok": {"$literal": 0}}},
                {
                    "$group": {
                        "_id": {"ref": "$customerReference", "loja": "$loja", "cat": _categoria(), "ur": "$operationReference"},
                        "http": {"$last": "$http"},
                    }
                },
                {"$group": {"_id": {"ref": "$_id.ref", "loja": "$_id.loja", "cat": "$_id.cat"}, "urs": {"$sum": 1}, "http": {"$addToSet": "$http"}}},
                {
                    "$group": {
                        "_id": {"ref": "$_id.ref", "cat": "$_id.cat"},
                        "lojas": {"$sum": 1}, "urs": {"$sum": "$urs"}, "maior": {"$max": "$urs"}, "http": {"$push": "$http"},
                    }
                },
            ],
            maxTimeMS=TEMPO_S * 1000,
            allowDiskUse=True,
        )
        paradas = defaultdict(list)
        for x in r:
            http = sorted({h for lista in x["http"] for h in lista if isinstance(h, int)})[:20]
            paradas[x["_id"].get("ref")].append({"codigo": x["_id"]["cat"], "lojas": x["lojas"], "urs": x["urs"], "maior": x["maior"], "http": http})
        return dict(paradas)

    def lojas(self, hoje):
        """Cadastro de lojas nos últimos 14 dias: é onde a credencial recusada aparece primeiro."""
        r = self.db.Transmission.aggregate(
            [
                {"$match": {"operationType": "Establishiment", "createdAt": {"$gte": self.instante(hoje, -14)}}},
                {"$project": {"customerReference": 1, "status": 1, "http": "$response.status", "lastReason": 1}},
                {
                    "$group": {
                        "_id": {
                            "ref": "$customerReference",
                            "status": "$status",
                            "http": "$http",
                            "sem": {"$regexMatch": {"input": {"$ifNull": ["$lastReason", ""]}, "regex": "sem token", "options": "i"}},
                        },
                        "n": {"$sum": 1},
                    }
                },
            ],
            maxTimeMS=TEMPO_S * 1000,
        )
        lojas = defaultdict(list)
        for x in r:
            i = x["_id"]
            lojas[i.get("ref")].append({"status": i.get("status"), "http": i.get("http"), "sem_token": i["sem"], "n": x["n"]})
        return dict(lojas)

    def cliente(self, ref):
        """tenantId é o id do cliente com zeros à esquerda ('000156'). Algumas URs não têm: pega de uma que tenha."""
        d = self.db.Receivables.find_one(
            {"customerReference": ref, "tenantId": {"$type": "string"}}, {"tenantId": 1}, sort=[("createdAt", -1)], max_time_ms=30000
        )
        return d["tenantId"].lstrip("0") or None if d else None

    def ultima_ur(self, ref):
        d = self.db.Receivables.find_one({"customerReference": ref}, {"createdAt": 1}, sort=[("createdAt", -1)], max_time_ms=30000)
        em = d and d.get("createdAt")
        return em.replace(tzinfo=timezone.utc).isoformat() if isinstance(em, datetime) else None

    def urs_do_mes(self, ref, mes):
        de, ate = limites_do_mes(mes)
        return self.db.Receivables.count_documents(
            {"customerReference": ref, "createdAt": {"$gte": self.instante(de.isoformat()), "$lt": self.instante(ate.isoformat())}},
            maxTimeMS=TEMPO_S * 1000,
        )


# ---------------- Painel e estado ----------------

class Recusa(RuntimeError):
    """O painel não aceitou e disse por quê, em frase que dá para mostrar."""


def painel(caminho, corpo=None):
    base = os.environ["USO_PAINEL_URL"].rstrip("/")
    req = urllib.request.Request(
        base + caminho,
        data=None if corpo is None else json.dumps(corpo).encode(),
        headers={"content-type": "application/json", "authorization": "Bearer " + os.environ["USO_PAINEL_TOKEN"]},
        method="GET" if corpo is None else "POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        corpo = e.read()[:2000].decode(errors="replace")
        try:
            frase = json.loads(corpo).get("mensagem")
        except (ValueError, AttributeError):
            frase = None
        raise Recusa(frase) if frase else RuntimeError(f"painel {caminho}: HTTP {e.code} {corpo[:300]}") from None


def registrar(nivel, mensagem):
    try:
        painel("/logs", {"nivel": nivel, "origem": "grok.uso", "mensagem": mensagem[:1900]})
    except Exception as e:  # log não pode derrubar a rotina
        print(f"não consegui registrar no painel: {e}", file=sys.stderr)


def curto(e):
    return f"{type(e).__name__}: {e}"[:300]


def motivo_da_falha(e):
    """Frase para a tela: o erro original traz usuário e endereço, e todo mundo do painel leria."""
    if isinstance(e, Recusa):
        return str(e)
    t = f"{type(e).__name__}: {e}".lower()
    if isinstance(e, KeyError):
        return f"falta {e.args[0]} no .env do grok-servidor"
    if any(x in t for x in ("access denied", "authentication failed", "auth error", "bad auth", "1045")):
        return "usuário ou senha recusados"
    if "not authorized" in t or "command denied" in t:
        return "o usuário não tem permissão de leitura"
    if "maximum statement execution time" in t or "exceeded time limit" in t:
        return "a consulta passou do tempo máximo"
    if any(x in t for x in ("timed out", "timeout", "can't connect", "refused", "2003", "unreachable", "lost connection")):
        return "não respondeu (rede ou servidor fora)"
    if any(x in t for x in ("getaddrinfo", "name or service", "name resolution", "unknown mysql server host", "dns")):
        return "endereço não encontrado"
    return f"falhou ({type(e).__name__})"


def verificar(id_, abrir, conferir):
    """Abre, faz a menor leitura possível e mede o tempo."""
    t = time.monotonic()
    try:
        conferir(abrir())
        return {"id": id_, "ok": True, "latencia_ms": round((time.monotonic() - t) * 1000)}
    except Exception as e:
        print(f"{id_}: {curto(e)}", file=sys.stderr)
        return {"id": id_, "ok": False, "erro": motivo_da_falha(e)}


def conexoes():
    itens = [
        verificar("mysql", Mysql, lambda b: b.consultar("SELECT 1", ())),
        verificar("mongodb", Mongo, lambda b: b.db.Transmission.find_one({}, {"_id": 1}, max_time_ms=15000)),
    ]
    painel("/ingest/conexoes", {"itens": itens})
    print("; ".join(f"{i['id']}: " + (f"ok em {i['latencia_ms']} ms" if i["ok"] else i["erro"]) for i in itens))
    return 0


def ler_estado(caminho):
    try:
        with open(caminho) as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def gravar_estado(caminho, e):
    tmp = caminho + ".tmp"
    with open(tmp, "w") as f:
        json.dump(e, f)
    os.replace(tmp, caminho)


# ---------------- Rodada ----------------

class Andamento:
    """Conta ao painel em que pé está cada atualização (cartão "Atualizar dados" da tela Logs)."""

    def __init__(self, id_, avisar, calado):
        self.id, self.avisar, self.calado, self.ultimo = id_, avisar, calado, 0.0

    def _mandar(self, situacao, progresso=None, mensagem=None):
        if self.calado:
            return
        try:
            corpo = {"id": self.id, "situacao": situacao, "progresso": progresso, "mensagem": mensagem and mensagem[:300]}
            painel("/ingest/rotinas", corpo)
        except Exception as e:  # o cartão não pode derrubar a rotina
            self.avisar(f"não consegui informar o andamento: {curto(e)}")

    def comecou(self):
        self._mandar("rodando", 0)

    def passo(self, feito, total, mensagem):
        agora = time.monotonic()
        if agora - self.ultimo >= 15:
            self.ultimo = agora
            self._mandar("rodando", min(99, max(1, 100 * feito // max(1, total))), mensagem)

    def terminou(self, mensagem):
        self._mandar("ok", 100, mensagem)

    def falhou(self, mensagem):
        self._mandar("erro", None, mensagem)


def ler_tpv(est, meses, hoje, my, salvar, avisar, andamento):
    """Vendas por dia dos meses fechados. Um dia por consulta; o que já leu fica guardado."""
    vendas = est.setdefault("vendas", {})
    faltam = dias_a_ler(vendas, meses, hoje)
    avisar(f"vendas: {len(faltam)} dia(s) para ler")
    try:
        for i, d in enumerate(faltam, 1):
            vendas[d] = my.vendas(d)
            andamento.passo(i, len(faltam), f"Lendo as vendas: {i} de {len(faltam)} dias")
            if i % 10 == 0:
                avisar(f"  {i}/{len(faltam)}")
                salvar()
    finally:
        validos = {d for m in meses for d in dias_entre(*limites_do_mes(m))}
        for d in [d for d in vendas if d not in validos]:
            del vendas[d]
        salvar()
    return itens_de_tpv(vendas, meses)


def ler_registradora(est, meses, hoje, my, mg, salvar, avisar, andamento, problemas):
    """URs e envios (MongoDB) e parcelas (MySQL). Devolve (itens da registradora, URs por mês e cliente)."""
    refs, parc = est.setdefault("refs", {}), est.setdefault("parcelas", {})  # parcelas: {dia: {"em", "n": {cliente: [parcelas, com_ur]}}}
    n = DIAS_ROTINA if est.get("registradora_lida") and est.get("detalhe_lido") else DIAS_INICIAL
    dias = [(hoje - timedelta(days=i)).isoformat() for i in range(n, 0, -1)]
    avisar(f"registradora: {len(dias)} dia(s)")
    envios = {}
    for i, d in enumerate(dias, 1):
        envios[d] = mg.envios(d)
        andamento.passo(i, len(dias) * 3, f"Lendo os envios: {i} de {len(dias)} dias")
    avisar("  envios lidos")
    for d in dias:
        for e in envios[d]:
            r = refs.setdefault(e["ref"], {})
            r["registradora"] = e["reg"] or r.get("registradora") or "CERC"
    for ref, r in refs.items():
        r["cliente"] = r.get("cliente") or mg.cliente(ref)
        r["ultima"] = mg.ultima_ur(ref)
        for m in meses:
            if m not in r.setdefault("urs", {}):
                r["urs"][m] = mg.urs_do_mes(ref, m)
                andamento.passo(1, 3, "Contando as URs de cada cliente")
        r["urs"] = {m: v for m, v in r["urs"].items() if m in meses}
    sem = [ref for ref, r in refs.items() if not r["cliente"]]
    if sem:
        problemas.append(f"{len(sem)} referência(s) da registradora sem id de cliente")
    conhecidas = {k: r for k, r in refs.items() if r["cliente"]}
    urs = {}
    for m in meses:
        s = urs.setdefault(m, defaultdict(int))
        for r in conhecidas.values():
            s[r["cliente"]] += r["urs"][m]
    avisar(f"  {len(conhecidas)} referência(s) com cliente")
    salvar()
    parcelas = None
    if my and conhecidas:
        clientes = sorted({r["cliente"] for r in conhecidas.values()}, key=int)
        ler = parcelas_a_ler(parc, dias, hoje)
        avisar(f"parcelas: {len(ler)} dia(s) para ler, até {TEMPO_S // 60} min cada")
        try:
            for i, d in enumerate(ler, 1):
                t = time.monotonic()
                parc[d] = {"em": hoje.isoformat(), "n": my.parcelas(d, clientes)}
                avisar(f"  {i}/{len(ler)} {d} em {time.monotonic() - t:.0f} s")
                andamento.passo(len(ler) + 2 * i, len(ler) * 3, f"Lendo as parcelas: {i} de {len(ler)} dias")
                salvar()
        except Exception as e:
            avisar(f"parcelas: {curto(e)}")
            problemas.append(f"Parcelas pararam em {d} ({motivo_da_falha(e)}); a nota usa os dias já lidos")
        for d in [d for d in parc if d < (hoje - timedelta(days=DIAS_INICIAL + 7)).isoformat()]:
            del parc[d]
        parcelas = {d: parc[d]["n"] for d in dias if d in parc} or None
    try:
        paradas = mg.paradas(hoje.isoformat())
    except Exception as e:  # é um detalhe da tela: sem ele, o resto continua valendo
        avisar(f"lojas com envio parado: {curto(e)}")
        paradas = {}
    return montar_registradora(conhecidas, dias, envios, parcelas, mg.lojas(hoje.isoformat()), paradas), {m: dict(v) for m, v in urs.items()}


def mandar(caminho, itens, **mais):
    """Em lotes. Devolve quem o painel não tem no cadastro."""
    fora = set()
    for k in range(0, len(itens), LOTE):
        fora |= set(painel(caminho, {**mais, "itens": itens[k : k + LOTE]}).get("nao_encontrados", []))
    return fora


def rodar(simular=False, avisar=lambda m: print(m, file=sys.stderr), partes=("tpv", "registradora"), zerar=False, aceitar_tpv=False):
    hoje = datetime.now(BRASILIA).date()
    meses, arquivo = meses_fechados(hoje), os.environ["USO_ESTADO"]
    est = ler_estado(arquivo)
    est.pop("tx", None)  # formato antigo, sem o valor
    est.pop("urs", None)
    if zerar and "tpv" in partes:
        est.pop("vendas", None)
    if zerar and "registradora" in partes:
        for k in ("parcelas", "registradora_lida", "detalhe_lido"):
            est.pop(k, None)
        for r in est.get("refs", {}).values():  # quem é cada cliente não muda: só as contagens são refeitas
            r.pop("urs", None)

    def salvar():
        gravar_estado(arquivo, est)

    problemas, resumo, fora = [], [], set()
    situacao = {"mysql": {"ok": True}, "mongodb": {"ok": True}}  # vai para os cartões da tela Logs
    andamentos = {p: Andamento(p, avisar, simular) for p in partes}

    def abrir(id_, nome, classe):
        try:
            b = classe()
            if id_ == "mongodb":
                b.cli.admin.command("ping")
            return b
        except Exception as e:
            avisar(f"{nome}: {curto(e)}")
            situacao[id_] = {"ok": False, "erro": motivo_da_falha(e)}
            problemas.append(f"{nome} não abriu: {motivo_da_falha(e)}")

    my = abrir("mysql", "MySQL", Mysql)
    mg = abrir("mongodb", "MongoDB", Mongo) if "registradora" in partes else None
    if "registradora" not in partes:
        del situacao["mongodb"]
    certos = 0

    if "tpv" in partes:
        a = andamentos["tpv"]
        a.comecou()
        try:
            if not my:
                raise RuntimeError(problemas[0])
            tpv = ler_tpv(est, meses, hoje, my, salvar, avisar, a)
            situacao["mysql"]["leu_dados"] = True
            frase = f"{len({i['customer_id'] for i in tpv})} clientes em {len({i['mes'] for i in tpv})} mês(es)"
            if not simular:
                # as transações valem mesmo que o TPV seja recusado
                transacoes = somar_meses({d: {c: v[0] for c, v in x.items()} for d, x in est["vendas"].items()}, meses)
                fora |= mandar("/ingest/uso", itens_de_uso(transacoes, {}), fonte="grok-servidor")
                # um lote só, para a conferência do painel ver o mês inteiro
                if tpv:
                    fora |= set(painel("/ingest/tpv", {"fonte": "grok-servidor", "conferir": not aceitar_tpv, "itens": tpv}).get("nao_encontrados", []))
            resumo.append("TPV: " + frase)
            a.terminou(frase)
            certos += 1
        except Exception as e:
            m = problemas[0] if not my else motivo_da_falha(e)
            avisar(f"TPV: {curto(e)}")
            if my:
                problemas.append(f"TPV: {m}")
            a.falhou(m)

    if "registradora" in partes:
        a = andamentos["registradora"]
        a.comecou()
        try:
            if not mg:
                raise RuntimeError(situacao["mongodb"]["erro"])
            itens, urs = ler_registradora(est, meses, hoje, my, mg, salvar, avisar, a, problemas)
            if not itens:
                raise RuntimeError("nenhum envio encontrado")
            ruins = sum(i["credencial"] != "ok" for i in itens)
            frase = f"{len(itens)} clientes" + (f", {ruins} com problema de credencial" if ruins else "")
            if simular:
                mostrar(itens, avisar)
            else:
                fora |= mandar("/ingest/uso", itens_de_uso({}, urs), fonte="grok-servidor")
                fora |= set(painel("/ingest/registradora", {"itens": itens}).get("nao_encontrados", []))
                est["registradora_lida"] = est["detalhe_lido"] = hoje.isoformat()
                salvar()
            situacao["mongodb"]["leu_dados"] = True
            resumo.append("registradora: " + frase)
            avisos = [p for p in problemas if p.startswith("Parcelas")]
            a.terminou("; ".join([frase, *avisos]))
            certos += 1
        except Exception as e:
            m = f"MongoDB: {situacao['mongodb']['erro']}" if not mg else motivo_da_falha(e)
            avisar(f"registradora: {curto(e)}")
            if mg:
                problemas.append(f"Registradora não foi lida: {m}")
            a.falhou(m)

    texto = "; ".join(resumo) or "nada foi atualizado"
    if fora:
        texto += f"; {len(fora)} fora do cadastro do painel"
    if not simular:
        try:
            painel("/ingest/conexoes", {"itens": [{"id": k, **v} for k, v in situacao.items()]})
        except Exception as e:
            avisar(f"não consegui informar as conexões: {curto(e)}")
        for p in problemas:
            registrar("aviso" if certos else "erro", p)
        if certos:
            registrar("info", texto[0].upper() + texto[1:])
    for p in problemas:
        avisar("ATENÇÃO: " + p)
    print(texto)
    return 0 if certos else 1


def mostrar(itens, avisar):
    for i in sorted(itens, key=lambda i: -sum(d["urs"] - d["aceitas"] for d in i["dias"]))[:12]:
        u, a = sum(d["urs"] for d in i["dias"]), sum(d["aceitas"] for d in i["dias"])
        p = [d for d in i["dias"] if d["parcelas"]]
        cob = f"{100 * sum(d['parcelas_com_ur'] for d in p) / sum(d['parcelas'] for d in p):.1f}%" if p else "sem leitura"
        avisar(f"  cliente {i['customer_id']:>4} {i['registradora']:<12} urs={u} aceitas={a} cobertura={cob} credencial={i['credencial']}")


def pedidos():
    """O que alguém pediu na tela Logs. Sem pedido, sai na hora e sem abrir banco nenhum."""
    p = painel("/ingest/rotinas")
    if not p.get("ids"):
        print("sem pedidos")
        return 0
    return rodar(partes=tuple(i for i in ("tpv", "registradora") if i in p["ids"]), zerar=bool(p.get("completo")))


def testar():
    ontem = (datetime.now(BRASILIA).date() - timedelta(days=1)).isoformat()
    ruim = 0

    def passo(nome, f):
        nonlocal ruim
        try:
            print(f"ok     {nome}: {f()}")
        except Exception as e:
            ruim = 1
            print(f"FALHOU {nome}: {curto(e)}")

    my, mg = [], []
    passo("painel", lambda: "respondeu" if painel("/painel/integracoes") is not None else "")
    passo("MySQL", lambda: (my.append(Mysql()), "conectou")[1])
    if my:
        passo("  transações de ontem", lambda: f"{sum(n for n, _ in my[0].vendas(ontem).values())} em {ontem}")
    passo("MongoDB", lambda: (mg.append(Mongo()), mg[0].cli.admin.command("ping"), "conectou")[2])
    if mg:
        refs = []
        passo("  URs enviadas ontem", lambda: (refs.extend(mg[0].envios(ontem)), f"{sum(e['n'] for e in refs)} em {ontem}")[1])
        if my and refs:
            c = []
            passo("  id do cliente", lambda: (c.append(mg[0].cliente(refs[0]["ref"])), c[0])[1])
            if c and c[0]:
                passo("  parcelas de ontem (um cliente)", lambda: my[0].parcelas(ontem, [c[0]]).get(c[0], [0, 0]))
    return ruim


if __name__ == "__main__":
    modo = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        if modo == "conexoes":
            sys.exit(conexoes())
        if modo == "testar":
            sys.exit(testar())
        if modo == "pedidos":
            sys.exit(pedidos())
        if modo in ("rodar", "simular"):
            sys.exit(rodar(simular=modo == "simular", aceitar_tpv="--aceitar-tpv" in sys.argv))
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    except KeyError as e:
        print(f"falta no .env: {e}", file=sys.stderr)
        sys.exit(1)
    except Exception as e:
        registrar("erro", f"A rotina de uso falhou: {curto(e)}")
        print(curto(e), file=sys.stderr)
        sys.exit(1)
