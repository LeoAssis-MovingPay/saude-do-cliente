# Uso do sistema, registradora e a tela Regras

## Uso (prioridade)

- **Índice de uso (0 a 100):** posição do cliente na carteira em transações (60%) e URs (40%) do último mês fechado.
  A UR só pode somar: quem não usa registradora não perde. Sem dado, peso neutro.
- Níveis A a E pelo índice, cada um com um peso: `prioridade = (100 − saúde) × peso`.
- A prioridade é **pelo uso** (padrão desde a migração 0025). Em **Regras > Uso e classes P1 a P5** dá para voltar ao `tpv`. A mesma tela simula a carteira
  antes de salvar.
- **Queda de uso** entra na saúde: transações 20% ou mais abaixo da média dos 3 meses anteriores do próprio cliente,
  descontada a variação mediana da carteira. −5, mais 1 a cada 3%, até −15.

## Registradora (nota separada)

UR não é uma por parcela: ela junta loja, data de pagamento, bandeira e forma. Por isso a conta é de cobertura:
parcelas que precisam de UR e têm uma ligada (`payables.chave_registro`).

- Janela de 21 dias, sem os 2 últimos dias úteis (a UR ainda pode estar a caminho).
- A nota começa em 100 e perde pontos por parcela sem UR, UR parada e dia útil vendendo sem UR nova.
- **Caso crítico:** credencial recusada, cliente sem token, 80% ou mais das URs paradas, ou mais de 2 dias úteis
  vendendo sem UR. Limita a nota a 25 e tira 15 pontos da saúde geral (editável; zero = não mexe na saúde).
- Um quarto do limite crítico (20% das URs paradas) já aparece como Atenção.
- `Receivables.status` não serve para saber se a UR chegou; vale o último envio em `Transmission`.
- Leitura com mais de 4 dias não pesa na saúde.

## Rotas

- `POST /ingest/uso`, `POST /ingest/registradora` (`ingest:write`): contratos em `packages/contracts/src/uso.ts`.
- `GET /painel/registradora`, `GET /painel/tpv/carteira`: leitura, para todos.
- `GET|PUT /painel/regras`, `POST /painel/regras/simular`, `POST|DELETE /painel/regras/excecoes-uso[/:empresa]`: só admin.
  Salvar o score cria uma versão nova em `config_score` e recalcula todos.

Rotina que alimenta: `infra/grok-servidor/uso.py` ([como instalar](../infra/grok-servidor/LEIA-ME.md)).
Tabelas: migração `0020_uso_registradora`.
