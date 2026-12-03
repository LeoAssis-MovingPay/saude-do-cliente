# Uma imagem por serviço, todas a partir do mesmo build.
#   docker compose build   (usa os alvos abaixo)

FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

# ---------- build de tudo ----------
FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build
# pacotes enxutos de produção (só dist + dependências de runtime)
RUN pnpm --filter @saude/api deploy --prod --legacy /out/api \
 && pnpm --filter @saude/worker deploy --prod --legacy /out/worker \
 && pnpm --filter @saude/db deploy --prod --legacy /out/db

# ---------- verificação (lint + tipos + testes) ----------
# O servidor roda "docker build --target verifica ." antes de cada atualização: se falhar, não sobe.
FROM build AS verifica
RUN pnpm lint && pnpm typecheck && pnpm test

# ---------- migrações + carga inicial (roda e termina) ----------
FROM node:22-alpine AS migrate
WORKDIR /app
COPY --from=build /out/db .
ENV NODE_ENV=production
CMD ["sh", "-c", "node dist/cli/migrar.js && node dist/cli/seed.js"]

# ---------- API ----------
FROM node:22-alpine AS api
WORKDIR /app
COPY --from=build /out/api .
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "dist/main.js"]

# ---------- worker ----------
FROM node:22-alpine AS worker
WORKDIR /app
COPY --from=build /out/worker .
ENV NODE_ENV=production
CMD ["node", "dist/main.js"]

# ---------- painel (nginx servindo o build do React e repassando /api) ----------
FROM nginx:1.27-alpine AS web
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY infra/nginx.conf.template /etc/nginx/templates/default.conf.template
EXPOSE 80
