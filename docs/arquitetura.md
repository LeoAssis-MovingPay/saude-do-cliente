# Arquitetura

Painel de Saúde dos Clientes: recebe eventos de WhatsApp (via Grok, a partir do Chatwoot/Evolution) e do Jira,
calcula a saúde de cada empresa e usuário e devolve ações sugeridas para o Grok aplicar no Chatwoot.

## Visão geral

```
           Grok ──► API (NestJS/Fastify) ──► Postgres (particionado)
                         │        ▲                 ▲
                         ▼        │                 │
                       Redis (BullMQ) ──► Worker ───┘
                                          (rollups diários, score, partições)
           Web (React) ──► API
```

| Peça | Responsabilidade | Onde |
| --- | --- | --- |
| `packages/contracts` | Schemas zod de tudo que entra e sai da API. Fonte única de tipos para API, worker, web e para o documento do Grok. | contratos |
| `packages/score-engine` | Regras do score, faixa, prioridade e cálculo de 1ª resposta. Funções puras, sem banco, 100% testáveis. | domínio |
| `packages/db` | Conexão Kysely, tipos das tabelas, migrações SQL e manutenção de partições. | dados |
| `apps/api` | HTTP: ingestão idempotente, leitura de saúde, sugestões, ações, dados para a web. Escreve rápido e enfileira o resto. | borda |
| `apps/worker` | Trabalho pesado fora do request: recalcula métricas diárias, recalcula score, cria partições futuras. | processamento |
| `apps/web` | Painel do time de suporte. | interface |

## Por que assim

**Monólito modular, não microsserviços.** Um time pequeno, um banco, deploy simples. Cada módulo (`ingestao`,
`saude`, `sugestoes`…) tem controller, service e repositório próprios e só conversa com outro módulo pelo service
dele. Se um dia um módulo precisar escalar sozinho, ele já está isolado.

**Regras de score plugáveis.** Cada sinal (tickets críticos, volume, atritos…) é um arquivo em
`packages/score-engine/src/regras/` que implementa `RegraSaude`. Pesos e limites ficam em `ConfigScore`
(padrão no código, versão ativa no banco). Nova regra = novo arquivo + registrar em `regras/index.ts` + teste.
Todo snapshot guarda a `versao_regras` usada, então mudar peso nunca reescreve o histórico.

**Grandes volumes.**

- Eventos brutos (`mensagens`, `atendimentos`) ficam em tabelas **particionadas por mês**. Consultas por período
  só leem as partições do período; apagar dado antigo (LGPD) é `DROP` de partição, não `DELETE`.
- A ingestão usa **insert em lote com `ON CONFLICT DO NOTHING`** (via `unnest`): milhares de linhas por chamada,
  idempotente pela chave do WhatsApp/Jira.
- O score **não lê eventos brutos.** O worker consolida `metricas_diarias` (uma linha por usuário por dia) e o score
  lê só essas linhas: 30 dias × N usuários, independente de quantas mensagens houve.
- O que é pesado vai para fila (BullMQ). A API responde rápido; o worker escala horizontalmente.
- Leitura de saúde (`/saude/lookup`) lê `saude_atual`, uma linha por entidade, com índice por telefone e contato.

**Contratos primeiro.** O payload que o Grok envia é validado pelo mesmo schema que gera os tipos do TypeScript.
Mudou o contrato? Muda em `packages/contracts` e o compilador aponta tudo que precisa acompanhar.

## Fluxo de dados

1. Grok envia `POST /api/v1/ingest/whatsapp` (ou `/jira`).
2. API valida, resolve telefone → usuário → empresa, grava mensagens/atendimentos/tickets em lote e devolve o resumo
   (aceitos, duplicados, telefones sem vínculo).
3. API enfileira `metricas.recalcular` com os pares (usuário, dia) afetados.
4. Worker recalcula `metricas_diarias` desses pares e enfileira `saude.recalcular` dos usuários e empresas afetados.
5. Worker monta os sinais, roda o `score-engine`, grava `saude_snapshots` e atualiza `saude_atual`.
6. Grok chama `GET /api/v1/saude/lookup` e recebe score, faixa e `acao_sugerida`.
7. Grok aplica no Chatwoot e registra em `POST /api/v1/acoes`.

Além disso, todo dia às 08:00 o worker recalcula o score de todos (os atritos perdem peso com o tempo mesmo sem
evento novo) e garante as partições dos próximos meses.

## Convenções

- Código e nomes de domínio em português (empresa, usuário, atrito), como o time fala. Termos técnicos em inglês.
- Datas sempre `timestamptz`; regras de "dia" usam `America/Sao_Paulo`.
- Telefones sempre E.164.
- Nada de lógica de negócio em controller: controller valida e chama service.
- Toda regra nova de score vem com teste no `score-engine`.
- Migrações só para frente, uma por mudança, numeradas (`0002_...`).

## Decisões registradas

Ver `docs/adr/`.
