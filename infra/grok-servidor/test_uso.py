import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.dirname(__file__))
import uso as u  # noqa: E402


class Datas(unittest.TestCase):
    def test_meses_fechados(self):
        self.assertEqual(u.meses_fechados(date(2026, 12, 24)), ["2026-08", "2026-09", "2026-10", "2026-11"])
        self.assertEqual(u.meses_fechados(date(2027, 2, 1)), ["2026-10", "2026-11", "2026-12", "2027-01"])

    def test_limites(self):
        self.assertEqual(u.limites_do_mes("2026-12"), (date(2026, 12, 1), date(2027, 1, 1)))
        self.assertEqual(len(u.dias_entre(*u.limites_do_mes("2026-02"))), 28)

    def test_so_le_o_que_falta_e_os_recentes(self):
        lidos = {d: {} for d in u.dias_entre(date(2026, 11, 1), date(2026, 12, 1))}
        self.assertEqual(u.dias_a_ler(lidos, ["2026-11"], date(2026, 12, 24)), [])
        self.assertEqual(u.dias_a_ler(lidos, ["2026-11"], date(2026, 12, 2)), ["2026-11-29", "2026-11-30"])


class Uso(unittest.TestCase):
    def test_mes_incompleto_fica_de_fora(self):
        dias = {d: {"1": 2} for d in u.dias_entre(date(2026, 11, 1), date(2026, 12, 1))}
        self.assertEqual(u.somar_meses(dias, ["2026-10", "2026-11"]), {"2026-11": {"1": 60}})

    def test_cliente_que_sumiu_vira_zero(self):
        r = u.itens_de_uso({"2026-10": {"1": 5}, "2026-11": {}}, {"2026-11": {"2": 7}})
        self.assertEqual(
            r,
            [
                {"customer_id": "1", "mes": "2026-10", "transacoes": 5},
                {"customer_id": "1", "mes": "2026-11", "transacoes": 0},
                {"customer_id": "2", "mes": "2026-11", "urs": 7},
            ],
        )


class Tpv(unittest.TestCase):
    def test_soma_so_mes_completo(self):
        dias = {d: {"1": [2, 1050]} for d in u.dias_entre(date(2026, 11, 1), date(2026, 12, 1))}
        dias["2026-10-31"] = {"1": [9, 9]}
        self.assertEqual(
            u.itens_de_tpv(dias, ["2026-10", "2026-11"]),
            [{"customer_id": "1", "mes": "2026-11", "valor_centavos": 31500, "transacoes": 60}],
        )


class Registradora(unittest.TestCase):
    def test_credencial(self):
        e = lambda status, http=None, sem=False: {"status": status, "http": http, "sem_token": sem, "n": 1}  # noqa: E731
        self.assertEqual(u.credencial([e("failed", 401)], 0), "recusada")
        self.assertEqual(u.credencial([e("failed", 401), e("success", 207)], 0), "ok")
        self.assertEqual(u.credencial([e("pending", None, True)], 0), "sem_token")
        self.assertEqual(u.credencial([e("pending", None, True)], 9), "ok")  # voltou a funcionar
        self.assertEqual(u.credencial([e("failed", 207)], 0), "ok")  # erro de uma loja, não da credencial
        self.assertEqual(u.credencial([], 0), "ok")

    def test_montar(self):
        refs = {
            "a": {"cliente": "223", "registradora": "CERC", "ultima": None},
            "b": {"cliente": "223", "registradora": "CERC", "ultima": None},
        }
        envios = {"2026-12-22": [{"ref": "a", "categoria": "aceita", "bandeira": "VCC", "n": 5}, {"ref": "a", "categoria": "aceita", "bandeira": "MCC", "n": 3},
                                 {"ref": "a", "categoria": "loja_sem_cadastro", "bandeira": None, "n": 2}]}
        r = u.montar_registradora(refs, ["2026-12-21", "2026-12-22"], envios, {"2026-12-21": {}, "2026-12-22": {"223": [50, 48]}}, {},
                                  {"a": [{"codigo": "loja_sem_cadastro", "lojas": 1, "urs": 2, "maior": 2, "http": []}]})
        self.assertEqual(r[0]["dias"][0], {"dia": "2026-12-21", "parcelas": 0, "parcelas_com_ur": 0, "urs": 0, "aceitas": 0, "detalhe": []})
        self.assertEqual(r[0]["dias"][1], {"dia": "2026-12-22", "parcelas": 50, "parcelas_com_ur": 48, "urs": 10, "aceitas": 8,
                                           "detalhe": [{"motivo": "aceita", "bandeira": "MCC", "urs": 3}, {"motivo": "aceita", "bandeira": "VCC", "urs": 5},
                                                       {"motivo": "loja_sem_cadastro", "bandeira": "?", "urs": 2}]})
        self.assertEqual((r[0]["lojas"][0]["lojas"], r[0]["referencia"], r[1]["lojas"]), (1, "a", []))
        self.assertEqual(r[0]["motivos"], [{"codigo": "loja_sem_cadastro", "urs": 2, "desde": "2026-12-22"}])
        self.assertIsNone(r[1]["dias"][1]["parcelas"])  # segunda referência não conta as parcelas de novo
        sem_mysql = u.montar_registradora(refs, ["2026-12-22"], envios, None, {})
        self.assertIsNone(sem_mysql[0]["dias"][0]["parcelas"])


class Parcelas(unittest.TestCase):
    def test_le_o_que_falta_e_repete_so_os_recentes_de_outro_dia(self):
        hoje = date(2026, 12, 24)
        dias = ["2026-12-05", "2026-12-06", "2026-12-22", "2026-12-23"]
        guardadas = {
            "2026-12-05": {"em": "2026-12-20", "n": {}},
            "2026-12-22": {"em": "2026-12-23", "n": {}},
            "2026-12-23": {"em": "2026-12-24", "n": {}},
        }
        self.assertEqual(u.parcelas_a_ler(guardadas, dias, hoje), ["2026-12-22", "2026-12-06"])


class Falhas(unittest.TestCase):
    def test_motivo_nao_mostra_usuario_nem_endereco(self):
        casos = {
            "1045 (28000): Access denied for user 'fulano@x.com'@'10.0.0.1'": "usuário ou senha recusados",
            "2003: Can't connect to MySQL server on 'db.interno:33306' (timed out)": "não respondeu (rede ou servidor fora)",
            "db.interno:27017: [Errno -2] Name or service not known": "endereço não encontrado",
            "not authorized on registradora to execute command": "o usuário não tem permissão de leitura",
            "qualquer coisa em db.interno": "falhou (RuntimeError)",
        }
        for texto, esperado in casos.items():
            self.assertEqual(u.motivo_da_falha(RuntimeError(texto)), esperado)
        self.assertEqual(u.motivo_da_falha(u.Recusa("TPV não trocado")), "TPV não trocado")
        self.assertIn("MONGO_URI", u.motivo_da_falha(KeyError("MONGO_URI")))


if __name__ == "__main__":
    unittest.main()
