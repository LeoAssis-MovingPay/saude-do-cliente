#!/usr/bin/env python3
"""
Máscara de dados da rotina `demandas`: lê o JSON da coleta (stdin) e devolve o mesmo JSON (stdout) com cartão,
CPF, senha, CVV e tokens trocados por marcadores. Só esse arquivo vai para o Grok (agente/entrada/demandas.json).

Segunda camada: o demandas.py já mascara o texto de cada mensagem ao ler; aqui passa por TODOS os textos do JSON
(nome do grupo, títulos, trechos de demandas antigas), com regras um pouco mais largas.

Mantém a estrutura (chaves e tipos). JSON inválido na entrada → código 1 e nada na saída, e a rotina não segue.
  python3 mascarar.py < bruto.json > entrada.json
"""
import json
import re
import sys


def _luhn(digitos):
    soma = 0
    for i, x in enumerate(reversed(digitos)):
        soma += x if i % 2 == 0 else (x * 2 - 9 if x > 4 else x * 2)
    return soma % 10 == 0


def _cpf_valido(d):
    if len(d) != 11 or len(set(d)) == 1:
        return False
    for n in (9, 10):
        s = sum(int(d[i]) * (n + 1 - i) for i in range(n))
        if (s * 10 % 11) % 10 != int(d[n]):
            return False
    return True


def _cartao(m):
    d = [int(c) for c in re.sub(r"\D", "", m.group())]
    return "[cartão]" if 13 <= len(d) <= 19 and _luhn(d) else m.group()


def _cpf_solto(m):
    return "[CPF]" if _cpf_valido(m.group()) else m.group()


CARTAO = re.compile(r"(?<!\d)\d(?:[ .-]?\d){12,18}(?!\d)")
CPF_FORMATADO = re.compile(r"(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)")
CPF_SOLTO = re.compile(r"(?<!\d)\d{11}(?!\d)")
SEGREDO = re.compile(
    r"(?i)\b(senha|password|pass|pwd|token|api[_ -]?key|chave de acesso|secret)(\s*(?:é|e|:|=|-)\s*)\S+"
)
CVV = re.compile(r"(?i)\b(cvv|cvc|c[óo]digo de seguran[çc]a)(\s*(?:é|e|:|=|-)?\s*)\d{3,4}\b")


def mascarar(texto):
    texto = CARTAO.sub(_cartao, texto)
    texto = CPF_FORMATADO.sub("[CPF]", texto)
    texto = CPF_SOLTO.sub(_cpf_solto, texto)
    texto = SEGREDO.sub(r"\1\2[oculta]", texto)
    return CVV.sub(r"\1\2[oculto]", texto)


def percorrer(v):
    if isinstance(v, str):
        return mascarar(v)
    if isinstance(v, list):
        return [percorrer(x) for x in v]
    if isinstance(v, dict):
        return {k: percorrer(x) for k, x in v.items()}
    return v


def main():
    try:
        dados = json.load(sys.stdin)
    except (json.JSONDecodeError, UnicodeDecodeError) as e:
        print(f"mascarar.py: entrada não é JSON válido: {e}", file=sys.stderr)
        return 1
    json.dump(percorrer(dados), sys.stdout, ensure_ascii=False, indent=1)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
