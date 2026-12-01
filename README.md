# Painel de Saúde dos Clientes

Calcula a saúde de cada empresa (subadquirente) e de cada usuário a partir do WhatsApp (via Grok, Chatwoot/Evolution)
e do Jira, e devolve ao Grok a ação a aplicar no Chatwoot (prioridade, atributos, labels, nota).

Arquitetura e decisões: [`docs/arquitetura.md`](docs/arquitetura.md) e [`docs/adr/`](docs/adr).
Contrato com o Grok: documento "Painel de Saúde dos Clientes — instruções para o Grok" (Claude Docs) e
`packages/contracts`.

## Estrutura

```
apps/
  api/        NestJS + Fastify: ingestão, leitura de saúde, sugestões, ações, dados do painel
  worker/     BullMQ: métricas diárias, recálculo de score, partições
  web/        React + Vite: o painel do time
packages/
  contracts/     schemas zod (fonte única dos tipos)
  score-engine/  regras do score, faixa, prioridade, 1ª resposta (funções puras)
  db/            Kysely, migrações SQL, repositórios
infra/        docker-compose (Postgres 16 + Redis 7)
docs/         arquitetura e ADRs
```

## Rodando localmente

Pré-requisitos: Node 22+, pnpm 10 (`corepack enable`), Docker.

```bash
pnpm install
cp .env.example .env               # ajuste se precisar
pnpm infra:up                      # Postgres e Redis
pnpm build                         # compila os pacotes compartilhados
pnpm db:migrate
pnpm db:seed -- --demo             # motivos + dados de exemplo

# token para o Grok e para o painel (guarde o TOKEN; o JSON vai em API_TOKENS no .env)
pnpm --filter @saude/api token:novo -- dev ingest:write,sugestoes:write,saude:read,acoes:write,painel:read,painel:write

pnpm --filter @saude/api dev       # http://localhost:3000/api/v1
pnpm --filter @saude/worker dev
VITE_API_TOKEN=<token> pnpm --filter @saude/web dev   # http://localhost:5173
```

As variáveis do `.env` precisam estar no ambiente de cada processo (ex.: `node --env-file=.env`, ou exporte no terminal).

## Testes

```bash
pnpm test                                   # unitários (contratos, score, mapeamento)
DATABASE_URL_TESTE=postgres://saude:saude@localhost:5432/saude_teste pnpm --filter @saude/worker test   # integração com Postgres
pnpm typecheck && pnpm lint
```

O teste do score reproduz o exemplo da tela "Como o score funciona": Alfa Pay = 38.

## Rotas principais (`/api/v1`)

| Rota | Escopo | Uso |
| --- | --- | --- |
| `POST /ingest/whatsapp` | `ingest:write` | Lote de conversas do Grok |
| `POST /ingest/jira` | `ingest:write` | Lote de tickets |
| `POST /sugestoes` | `sugestoes:write` | Sugestões avulsas |
| `GET /saude/lookup` | `saude:read` | Saúde + ação sugerida por telefone, contato ou grupo |
| `POST /saude/lote` | `saude:read` | Até 100 telefones |
| `GET /saude/mudancas?desde=` | `saude:read` | Quem mudou de faixa |
| `POST /acoes` | `acoes:write` | Grok registra o que fez no Chatwoot |
| `GET /motivos` | `saude:read` | Lista oficial de motivos |
| `GET /painel/...`, `GET /sugestoes` | `painel:read` | Telas |
| `POST /sugestoes/:id/aprovar\|rejeitar`, `POST /painel/atritos`… | `painel:write` | Ações do time |
| `GET /saude-do-servico` | público | Health check |

## Como evoluir

- **Nova regra de score:** arquivo em `packages/score-engine/src/regras/`, parâmetros em `ConfigScore` + `CONFIG_PADRAO`
  (suba a `versao`), registre em `regras/index.ts`, escreva o teste.
- **Nova coluna/tabela:** nova migração `packages/db/src/migracoes/000N_*.ts`, registre em `migrador.ts`, atualize
  `tipos.ts`.
- **Novo endpoint:** schema em `packages/contracts`, controller + service em `apps/api/src/modulos/<modulo>`, SQL em
  `packages/db/src/repositorios`.
- **Nova tela:** `apps/web/src/paginas`, rota em `main.tsx`, consulta em `api/consultas.ts`.

## Pendências conhecidas

- Login do time no painel: hoje é token de serviço; o ponto de troca para SSO (ex.: Keycloak) é `comum/auth.ts`.
- Reaberturas em 30 dias usam a contagem total de tickets atualizados no período (sem histórico de eventos do Jira).
- DSMM "em aberto" = DSMM ligado a ticket do cliente ainda aberto (sem consultar o status do DSMM no Jira).
- Mensagens recebidas antes de um vínculo aprovado continuam "sem vínculo" (reprocessamento manual por período).
- Telas de lançamento manual (atrito, nota, ajuste) já têm API; falta a interface.
