# CLAUDE.md

Guia para o Claude Code trabalhar neste repositório.

## Projeto

Painel de Saúde dos Clientes (suporte MovingPay). Monorepo pnpm + Turborepo, TypeScript em tudo.
Leia `docs/arquitetura.md` antes de mudanças estruturais.

## Comandos

- `pnpm install` · `pnpm build` · `pnpm typecheck` · `pnpm test` · `pnpm lint`
- `pnpm infra:up` (Postgres + Redis) · `pnpm db:migrate` · `pnpm db:seed -- --demo`
- Teste de integração: `DATABASE_URL_TESTE=... pnpm --filter @saude/worker test`

## Regras

- Domínio em português (empresa, usuário, atrito, sugestão); termos técnicos em inglês.
- Contratos em `packages/contracts` (zod). Mudou payload? Mude o schema primeiro.
- Regra de negócio do score só em `packages/score-engine` (funções puras, com teste). Nunca no controller.
- SQL só em `packages/db/src/repositorios`. Inserts grandes em lote (`unnest`), sempre idempotentes.
- O score nunca lê `mensagens`; lê `metricas_diarias` (ver ADR 0002).
- Migrações: nunca editar uma já aplicada em produção; crie `000N_*.ts` e registre em `migrador.ts`.
- Mudou peso do score? Suba `CONFIG_PADRAO.versao` e atualize a tela `apps/web/src/paginas/Sobre.tsx`.
- Datas: `timestamptz`; "dia" sempre no fuso `America/Sao_Paulo`.
- Antes de concluir: `pnpm typecheck && pnpm test && pnpm lint`.
