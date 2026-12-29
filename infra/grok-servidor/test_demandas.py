"""python3 -m unittest infra/grok-servidor/test_demandas.py (dados fictícios)"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import demandas as d  # noqa: E402
import mascarar as mk  # noqa: E402

EQUIPE = {d.chave_tel("+5514988887777")}


def cw(i, min_, texto, tipo=0, **k):
    return {"id": i, "created_at": min_ * 60, "content": texto, "message_type": tipo, **k}


def ler(*ms):
    return [x for x in (d.ler_mensagem(m, EQUIPE) for m in ms) if x]


class Cortar(unittest.TestCase):
    def test_conta_como_o_painel(self):
        for t in ("🙏" * 400, "a" * 399 + "🙏", "a" * 500, "curta 🙏", "👍🏻 ok " * 90):
            c = d.cortar(t, 400)
            self.assertLessEqual(len(c.encode("utf-16-le")) // 2, 400)
            self.assertTrue(t.startswith(c))
        self.assertEqual(d.cortar("curta 🙏", 400), "curta 🙏")


class Leitura(unittest.TestCase):
    def test_prefixo_do_grupo(self):
        for fone in ("+55 41 99999 0000", "+55 41 999990000", "+55 41 9999 0000"):
            m = ler(cw(1, 0, f"**{fone} - Ana - Loja 3:**\n\nBom dia, sem repasse"))[0]
            self.assertEqual((m["autor"], m["texto"], m["lado"]), ("Ana - Loja 3", "Bom dia, sem repasse", "cliente"))

    def test_colega_no_grupo_conta_como_suporte(self):
        # cadastrado com o 9º dígito, chega sem ele
        self.assertEqual(ler(cw(1, 0, "**+55 14 8888 7777 - Colega:**\n\nvou ver"))[0]["lado"], "suporte")

    def test_o_que_nao_conta(self):
        self.assertEqual(ler(
            cw(1, 0, "👍"), cw(2, 0, "nota", 1, private=True), cw(3, 0, "abriu", 2), cw(4, 0, ""),
            cw(5, 0, "x", content_attributes={"deleted": True})), [])

    def test_anexo_sem_texto_conta(self):
        self.assertEqual(ler(cw(1, 0, "", attachments=[{"file_type": "image"}]))[0]["texto"], "[anexo: image]")

    def test_mascara(self):
        t = d.mascarar("cartao 4111 1111 1111 1111 cpf 123.456.789-09 senha: abc123 nsu 123456789012345")
        self.assertEqual(t, "cartao [cartão] cpf [CPF] senha: [oculta] nsu 123456789012345")


class Mascara(unittest.TestCase):
    def test_textos(self):
        self.assertEqual(
            mk.mascarar("cartao 4111.1111.1111.1111 cpf 52998224725 cvv 123 token: sk-abc senha=xyz"),
            "cartao [cartão] cpf [CPF] cvv [oculto] token: [oculta] senha=[oculta]",
        )

    def test_nao_mexe_no_que_nao_e_dado_sensivel(self):
        for t in ("nsu 123456789012345", "pedido 12345678901", "R$ 1.234,56", "conversa c1", "+5514988887777"):
            self.assertEqual(mk.mascarar(t), t)

    def test_json_inteiro_mantem_estrutura(self):
        bruto = {"agora": "2026-12-24T08:15", "conversas": [{"conversa": "c1", "grupo": "Loja 123.456.789-09",
                 "mensagens": [{"id": "m1", "texto": "cpf 529.982.247-25", "ja_analisada": False}]}],
                 "contextos": [{"pedido": "p1", "partiu_de": ["senha: 1234"]}]}
        r = mk.percorrer(bruto)
        self.assertEqual(r["conversas"][0]["mensagens"][0], {"id": "m1", "texto": "cpf [CPF]", "ja_analisada": False})
        self.assertEqual(r["conversas"][0]["grupo"], "Loja [CPF]")
        self.assertEqual(r["contextos"][0]["partiu_de"], ["senha: [oculta]"])
        self.assertEqual(r["agora"], "2026-12-24T08:15")


class Espera(unittest.TestCase):
    def test_conta_da_primeira_sem_resposta(self):
        m = ler(cw(1, 0, "oi"), cw(2, 1, "olá", 1), cw(3, 5, "cadê o repasse?"), cw(4, 9, "alguém?"))
        self.assertEqual(d.esperando(m)["id"], 3)

    def test_agradecimento_nao_espera(self):
        for t in ("Obrigado!", "ok, obrigada", "Perfeito, muito obrigado", "Valeu pessoal"):
            self.assertIsNone(d.esperando(ler(cw(1, 0, "ajuda"), cw(2, 1, "feito", 1), cw(3, 2, t))), t)
        self.assertIsNotNone(d.esperando(ler(cw(1, 0, "ok, mas e o repasse de ontem?"))))

    def test_quando_analisar(self):
        pergunta, promessa = cw(1, 0, "sem repasse"), cw(2, 5, "vou verificar", 1)
        f = lambda ms, agora, vista=0: d.precisa_analisar(ler(*ms), vista, agora * 60, 30)
        self.assertFalse(f([pergunta], 29))
        self.assertTrue(f([pergunta], 30))
        self.assertFalse(f([pergunta, promessa], 30))
        self.assertTrue(f([pergunta, promessa], 35))  # parou na promessa
        self.assertFalse(d.precisa_analisar(ler(pergunta, promessa), 0, 99 * 60, 30, promessas=False))
        self.assertTrue(d.precisa_analisar(ler(pergunta), 0, 99 * 60, 30, promessas=False))
        self.assertFalse(f([pergunta, promessa], 99, vista=2))  # já analisada
        self.assertFalse(f([pergunta, promessa, cw(3, 6, "obrigado")], 99, vista=2))


class Gente(unittest.TestCase):
    def test_um_por_pessoa(self):
        p = d.participantes("7", [cw(1, 0, "**+55 41 9999 0000 - Ana:**\n\noi"), cw(2, 0, "**+55 41 99999 0000 - Ana L:**\n\noi"),
                                  cw(3, 0, "resposta", 1), cw(4, 0, "sem prefixo")])
        self.assertEqual(p, [{"conversa_ref": "7", "telefone": "+5541999990000", "nome": "Ana L"}])


class Historia(unittest.TestCase):
    def test_cabe_o_mais_recente(self):
        ms = ler(*[cw(i, i, "x" * 100) for i in range(1, 11)])
        self.assertEqual([m["id"] for m in d.caber(ms, 500)], [8, 9, 10])
        self.assertEqual(len(d.caber(ms, 1)), 1)

    def test_contexto_de_demanda_que_ja_existe(self):
        pedido = {"id": "dem_1", "mensagens": Resposta.lote["c1"]["mensagens"]}
        r = d.montar_pedido({"resumo": "Ana pediu…", "proximo_passo": "Responder", "mensagens": ["m2", "m1", "m9"]}, pedido)
        self.assertEqual([t["lado"] for t in r["contexto"]["trechos"]], ["cliente", "suporte"])
        self.assertEqual(r["contexto"]["proximo_passo"], "Responder")
        self.assertIsNone(d.montar_pedido({"mensagens": ["m1"]}, pedido))
        self.assertIsNone(d.montar_pedido(None, pedido))


class Resposta(unittest.TestCase):
    lote = {"c1": {"ref": "77", "link": "https://x/77", "ultima": 9, "mensagens": {
        "m1": {"id": 8, "em": 0, "lado": "cliente", "autor": "Ana", "texto": "sem repasse"},
        "m2": {"id": 9, "em": 60, "lado": "suporte", "autor": "Leo", "texto": "vou ver"}}}}

    def test_trechos_vem_da_leitura(self):
        r = d.montar({"conversa": "c1", "mensagens": ["m2", "m1", "m99"], "titulo": "Repasse", "assunto": "repasse",
                      "prioridade": "urgentíssima", "prometido_para": "1999-01-01"}, self.lote)
        self.assertEqual([t["texto"] for t in r["contexto"]["trechos"]], ["sem repasse", "vou ver"])
        self.assertEqual((r["origem_ref"], r["prioridade"], r["prazo_em"], r["solicitante"]),
                         ("chatwoot:77:8:repasse", "media", None, "Ana"))

    def test_cobranca_nova_tem_referencia_nova(self):
        lote = {"c1": {**self.lote["c1"], "analisada": 9, "mensagens": {
            **self.lote["c1"]["mensagens"],
            "m3": {"id": 12, "em": 99, "lado": "cliente", "autor": "Ana", "texto": "e aí?"}}}}
        r = d.montar({"conversa": "c1", "mensagens": ["m1", "m3"], "titulo": "Repasse", "assunto": "repasse"}, lote)
        self.assertEqual(r["origem_ref"], "chatwoot:77:12:repasse")

    def test_recusa_o_que_nao_bate(self):
        for ruim in ("x", {}, {"conversa": "c9"}, {"conversa": "c1", "titulo": "t", "assunto": "a", "mensagens": ["m2"]}):
            self.assertIsNone(d.montar(ruim, self.lote))


if __name__ == "__main__":
    unittest.main()
