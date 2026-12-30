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

## Subindo com Docker (recomendado)

Só precisa do Docker Desktop. Passo a passo completo em [`docs/subir-com-docker.md`](docs/subir-com-docker.md).

```bash
cp .env.example .env
docker compose build
docker compose run --rm --no-deps api node dist/scripts/token-novo.js grok ingest:write,sugestoes:write,saude:read,acoes:write,cadastro:write,painel:read
# cole o token no .env (API_TOKENS)
docker compose up -d
# primeiro admin do painel (mostra uma senha provisória; troca no 1º acesso)
docker compose run --rm api node dist/scripts/criar-conta.js --email voce@movingpay.com.br --nome "Seu Nome" --admin
```

Login: contas criadas por um admin, com e-mail de qualquer domínio e papel **Visualização** (só vê) ou **Admin** (altera dados e
gerencia as contas em *Contas do painel*). Esqueceu a senha: um admin gera outra em *Contas do painel*, ou
`criar-conta.js --email ... --redefinir`.

Painel em http://localhost:8080 · API em http://localhost:3000/api/v1

## Rodando localmente para desenvolver

Pré-requisitos: Node 22+, pnpm 10 (`corepack enable`), Docker.

```bash
pnpm install
cp .env.example .env               # ajuste se precisar
pnpm infra:up                      # Postgres e Redis
pnpm build                         # compila os pacotes compartilhados
pnpm db:migrate
pnpm db:seed -- --demo             # motivos + dados de exemplo

# token para o Grok e para o painel (guarde o TOKEN; o JSON vai em API_TOKENS no .env)
pnpm --filter @saude/api token:novo -- dev ingest:write,sugestoes:write,saude:read,acoes:write,cadastro:write,painel:read,painel:write

pnpm --filter @saude/api dev       # http://localhost:3000/api/v1
pnpm --filter @saude/worker dev
pnpm --filter @saude/web dev       # http://localhost:5173 (token em apps/web/.env.local)
```

O `.env` da raiz é lido automaticamente pela API, pelo worker e pelos comandos do banco. Para a web, copie `apps/web/.env.example` para `apps/web/.env.local`.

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
| `POST /ingest/jira` | `ingest:write` | Tickets SUP e DSMM com vínculos; `simular` para testar ([regras e contrato](docs/jira.md)) |
| `POST /sugestoes` | `sugestoes:write` | Sugestões avulsas |
| `GET /saude/lookup` | `saude:read` | Saúde + ação sugerida por telefone, contato ou grupo. Sem dados para medir: `faixa: "sem_dados"`, `score: null`, `acao_sugerida: null` |
| `POST /saude/lote` | `saude:read` | Até 100 telefones |
| `GET /saude/mudancas?desde=` | `saude:read` | Quem mudou de faixa |
| `POST /painel/relatorio-semanal` | `sugestoes:write` | Grok grava o resumo da semana (`{ semana: "AAAA-MM-DD", resumo }`), mostrado na tela inicial |
| `GET /painel/inicio?dias=7&periodo=12sem` | `painel:read` | Tudo da tela inicial numa chamada |
| `GET /painel/tickets`, `GET /painel/tickets/:chave` | `painel:read` | Tela Tickets: lista com vínculos e empresas afetadas, detalhe com a árvore |
| `POST /acoes` | `acoes:write` | Grok registra o que fez no Chatwoot |
| `GET /motivos` | `saude:read` | Lista oficial de motivos |
| `POST /cadastro/entrada` | `cadastro:write` | Rota única de entrada de empresas, grupos e usuários; o que não entra vira pendência ([docs](docs/entrada-de-clientes.md)) |
| `GET /cadastro/pendencias`, `POST /cadastro/pendencias/resolver`, `POST /cadastro/pendencias/varrer` | `painel:read` / `painel:write` | Tela Entrada de clientes |
| `POST /cadastro/usuarios/lote`, `POST /cadastro/chatwoot/contatos`, `POST /cadastro/chatwoot/grupos` | `cadastro:write` | Rotas antigas do Grok, mantidas até a migração para `/cadastro/entrada` |
| `GET/POST/PUT/DELETE /cadastro/empresas\|usuarios` (DELETE exige `{"confirmacao": "<nome>"}`), `PUT /cadastro/grupos/:jid`, `POST /cadastro/importar/*` | `painel:read` / `painel:write` | Tela de cadastro e importação de planilhas |
| `GET /painel/...`, `GET /sugestoes` | `painel:read` | Telas |
| `POST /sugestoes/:id/aprovar\|rejeitar`, `POST /painel/atritos`… | `painel:write` | Ações do time |
| `POST /lancamentos/atritos\|interacoes\|notas\|elogios`, `GET /lancamentos/recentes` | `painel:write` / `painel:read` | Tela Lançar manualmente: atrito (gravidade baixa a altíssima), interação fora do WhatsApp/Jira (conta como atendimento), nota e elogio/feedback (elogio soma pontos no usuário e na empresa) |
| `POST /ingest/tpv` | `ingest:write` | TPV mensal por empresa (Grok/sync); consulta e alerta de queda; não mexe na saúde nem na prioridade, que é pelo uso ([docs](docs/tpv.md)) |
| `POST /ingest/uso` | `ingest:write` | Transações e URs por empresa e mês ([docs](docs/uso-e-registradora.md)) |
| `POST /ingest/registradora` | `ingest:write` | Parcelas e URs por dia, credencial e motivos ([docs](docs/uso-e-registradora.md)) |
| `POST /ingest/conexoes` | `ingest:write` | Se o MySQL e o MongoDB respondem, contado pelo grok-servidor ([docs](docs/logs.md)) |
| `GET/POST /ingest/rotinas` | `ingest:write` | Atualizações pedidas na tela Logs e o andamento delas ([docs](docs/logs.md)) |
| `POST /painel/rotinas/rodar` | `painel:write` | Pede a atualização de `tpv`, `registradora` ou `tudo` |
| `GET/PUT /painel/regras` | `painel:write` | Todas as regras da Saúde, com simulação e exceções ([docs](docs/uso-e-registradora.md)) |
| `GET /painel/tpv`, `PUT /painel/tpv/niveis\|config`, `POST/DELETE /painel/tpv/excecoes` | `painel:read` / `painel:write` | Tela Níveis de TPV |
| `POST /auth/login`, `POST /auth/sair`, `GET/PUT /auth/eu`, `PUT /auth/eu/senha` | público / sessão | Login do painel (cookie httpOnly) e a própria conta |
| `POST /auth/esqueci`, `GET /auth/link/:token`, `POST /auth/definir-senha`, `GET /auth/config` | público | Convite e redefinição de senha por e-mail (SMTP do WorkMail; links de uso único) |
| `GET/POST /contas`, `PUT /contas/:id`, `POST /contas/:id/senha`, `POST /contas/:id/encerrar-sessoes` | `contas:admin` (papel Admin) | Gerência das contas do painel |
| `GET /painel/integracoes` | `painel:read` | Luzes da tela Logs: MySQL, MongoDB, WhatsApp, Jira, TPV e sync agendado (verde, amarelo, vermelho, cinza) |
| `POST /painel/empresas/ocultar`, `DELETE /lancamentos/:tipo/:id` | `painel:write` | Ocultar/mostrar empresas; desfazer lançamento manual |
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
- Um telefone aponta para uma única empresa: a mesma pessoa em dois clientes entra sem telefone no segundo (aparece nos avisos da importação).
