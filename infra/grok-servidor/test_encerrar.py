"""python3 -m unittest infra/grok-servidor/test_encerrar.py (dados fictícios)"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import demandas as d  # noqa: E402
import encerrar as e  # noqa: E402


def m(i, lado, texto, autor="Ana"):
    return {"id": i, "em": i * 60, "lado": lado, "autor": autor, "texto": texto}


class Cortesia(unittest.TestCase):
    def test_so_agradeceu(self):
        for t in ("Obrigada, Marcos!", "Ok, muito obrigado pela ajuda pessoal, bom dia", "Valeu 👍", "Perfeito, funcionou!",
                  "Show, deu certo kkkk", "Agradeço a atenção de todos", "foi, obrigada!!", "bom diaa, muito obrigada",
                  "Obrigada Fabi.", "Boa tarde, Igor Muuuuito obrigada", "Perfeito, Leo!! Muito obrigada!"):
            self.assertTrue(d.cortesia(m(1, "cliente", t)), t)

    def test_ainda_pede_algo(self):
        for t in ("Ok, mas e o repasse?", "Obrigado, não funcionou", "Certo, aguardo", "Bom dia", "ok falta o NSU 123",
                  "não deu certo", "Obrigado. O repasse ainda não caiu", "OK PODE LIGAR", "Bom dia Pessoal.", "não foi, obrigada", "Boa tarde, Igor", "Repasse atrasado, obrigada"):
            self.assertFalse(d.cortesia(m(1, "cliente", t)), t)


class Regra(unittest.TestCase):
    def test_encerra_o_obvio(self):
        p = m(1, "cliente", "sem repasse")
        self.assertIsNone(e.pela_regra([p]))
        self.assertEqual(e.pela_regra([p, m(2, "suporte", "pago hoje", "Leo")])[0], "respondida")
        self.assertEqual(e.pela_regra([p, m(2, "suporte", "pago"), m(3, "cliente", "Obrigada!")])[0], "agradecimento")
        self.assertIsNone(e.pela_regra([p, m(2, "suporte", "pago"), m(3, "cliente", "não caiu")]))


class Antiga(unittest.TestCase):
    def test_limite(self):
        self.assertIn("30 dias", e.antiga(0, 30, 30 * 86400))
        self.assertIsNone(e.antiga(0, 30, 30 * 86400 - 1))
        self.assertIsNone(e.antiga(0, 0, 90 * 86400))
        self.assertIsNone(e.antiga(None, 30, 90 * 86400))


class Grok(unittest.TestCase):
    def setUp(self):
        self.lote = {"c1": {"ref": "7", "nome": "Loja", "espera": 60, "ultima": 9,
                            "mensagens": {"m1": m(1, "cliente", "sem repasse"), "m2": m(2, "cliente", "pago hoje", "Colega")},
                            "demandas": {"d1": {"id": "dem_1", "titulo": "t", "desde": 60}}}}

    def rodar(self, **k):
        return e.conferir({"conversas": [{"conversa": "c1", "motivo": "ok", **k}]}, self.lote)[0]

    def test_so_encerra_com_prova_depois_do_pedido(self):
        self.assertEqual(len(self.rodar(situacao="respondida", mensagens=["m2"])["conversas"]), 1)
        self.assertEqual(self.rodar(situacao="respondida", mensagens=["m1"])["conversas"], [])
        self.assertEqual(self.rodar(situacao="respondida", mensagens=[])["conversas"], [])
        self.assertEqual(self.rodar(situacao="aberta", mensagens=["m2"])["conversas"], [])

    def test_demanda(self):
        f = lambda **k: self.rodar(demandas=[{"demanda": "d1", "motivo": "pago", **k}])["demandas"][0]
        self.assertTrue(f(resolvida=True, mensagens=["m2"])["resolvida"])
        self.assertEqual(f(resolvida=True, mensagens=["m2"])["trechos"][0]["texto"], "pago hoje")
        self.assertFalse(f(resolvida=True, mensagens=["m1", "m99"])["resolvida"])
        self.assertFalse(f(resolvida="sim", mensagens=["m2"])["resolvida"])

    def test_resposta_estranha_nao_quebra(self):
        for r in ({}, [], {"conversas": [1, {"conversa": ["x"]}, {"conversa": "c9"}, {"conversa": "c1", "demandas": [3, {"demanda": 1}]}]}):
            self.assertEqual(e.conferir(r, self.lote)[0], {"conversas": [], "demandas": []})


if __name__ == "__main__":
    unittest.main()
