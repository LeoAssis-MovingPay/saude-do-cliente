# ADR 0001 — Stack: TypeScript, NestJS, Postgres, BullMQ, React

Data: 2026-12-01 · Status: aceita

## Contexto

O painel vai mudar com frequência (novas regras, novas telas, novas fontes de dados) e vai receber um volume grande
de eventos de WhatsApp e Jira. O Grok, a API e a tela precisam falar o mesmo contrato.

## Decisão

- **TypeScript de ponta a ponta**, num monorepo pnpm + Turborepo.
- **NestJS com Fastify** na API: módulos, injeção de dependência e testes padronizados; Fastify pela vazão.
- **Postgres 16** com tabelas de eventos **particionadas por mês**.
- **Kysely** para acesso a dados: SQL tipado, controle total para inserts em lote e particionamento (ORMs com
  migração automática não lidam bem com partições).
- **zod** para contratos, compartilhado entre API, worker e web.
- **BullMQ + Redis** para filas e agendamentos.
- **React + Vite + TanStack Query** no frontend.
- **Vitest** para testes; **Biome** para lint e formatação.

## Consequências

- Um só idioma de programação para o time manter.
- Migrações escritas em SQL à mão (mais controle, um pouco mais de trabalho).
- Precisa de Redis além do Postgres.
