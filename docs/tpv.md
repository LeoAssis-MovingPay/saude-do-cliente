# TPV e prioridade

TPV é quanto a empresa movimenta no console no mês. Ele **não entra no score de saúde**: define o nível
da empresa, o nível tem um peso, e o peso decide a ordem de quem atender primeiro.
Em **Regras > Uso e prioridade** um admin pode trocar o peso do TPV pelo do uso do sistema
([uso e registradora](uso-e-registradora.md)); aí o TPV fica só para consulta, com nível, histórico e alerta.

```
prioridade = (100 − saúde) × peso do nível, até 100   →   P1 ≥ 70 · P2 ≥ 50 · P3 ≥ 30 · P4 ≥ 15 · P5
```

- Nível: pelo TPV do último mês fechado (ou a média dos 3 últimos, se a janela for `media_3m`).
- Empresa sem score (sem dados de saúde) entra com falta 25, só para a ordem; sem TPV, peso 1.
- Alerta de queda: mês fechado X% abaixo da média dos 3 meses anteriores (padrão 30%). Só alerta; não tira ponto.
- Exceção: nível fixo por empresa, com motivo e validade opcional.
- Níveis, pesos, limites P1–P4, janela, alerta e exceções: tela **Regras** (`/regras`, só admin). A tela **TPV** (`/tpv`) é de consulta, para todos.
- Regra pura em `packages/score-engine/src/prioridade.ts`; tabelas na migração `0009_tpv`.

## Entrada: `POST /ingest/tpv` (escopo `ingest:write`)

```json
{
  "fonte": "grok",
  "itens": [
    { "customer_id": "147", "mes": "2026-11", "valor": 1234567.89, "transacoes": 5321 },
    { "customer_id": "147", "mes": "2026-10", "valor_centavos": 98765432 }
  ]
}
```

- `customer_id` é o id da planilha de empresas (`empresas.customer_id`); ou mande `empresa_id` do painel.
- `valor` em reais **ou** `valor_centavos`. Transações aprovadas, sem estornos/cancelamentos.
- Linhas da mesma empresa e mês no mesmo lote são **somadas** (ex.: GREG PAY antiga e nova: mande as duas
  com `customer_id` 147). Reenviar um mês **substitui** o valor: dá para mandar os 12 meses toda vez.
- `conferir: true` recusa o lote (409) se um mês que o painel já tem vier mais de 5% diferente. A rotina `uso` do servidor manda
  sempre assim; para aceitar a troca, `run-uso.sh --aceitar-tpv`.
- Resposta: `{ recebidos, gravados, empresas, nao_encontrados: ["customer:999"] }`.

## Leitura

- `GET /painel/empresas`: cada empresa traz `tpv` (atual, anterior, médias, variação, nível, peso, prioridade).
- `GET /painel/empresas/:id`: o mesmo, mais a série de 12 meses, a posição e a participação na carteira.
- `GET /painel/tpv/carteira`: 12 meses, transações e nível de cada empresa (tela TPV).
- `GET /painel/tpv`: níveis, regras, exceções e distribuição da carteira.
- `PUT /painel/tpv/niveis`, `PUT /painel/tpv/config`, `POST /painel/tpv/excecoes`,
  `DELETE /painel/tpv/excecoes/:empresa` (escopo `painel:write`).
