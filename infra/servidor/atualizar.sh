#!/usr/bin/env bash
# Atualiza o painel quando a main do GitHub muda. Roda pelo timer saude-atualizar (a cada 5 min).
#   sudo /opt/saude-clientes/infra/servidor/atualizar.sh            # só se tiver commit novo
#   sudo /opt/saude-clientes/infra/servidor/atualizar.sh --forcar   # reconstrói mesmo sem commit novo
#
# Ordem: busca a main -> testa o commit novo (lint, tipos, testes) num build à parte -> backup do banco
# -> sobe as imagens novas (as migrações rodam sozinhas) -> confere se o painel responde.
# Se os testes falham, nada muda no ar. Se o painel não responde depois de subir, volta ao commit
# anterior. (Migração de banco não é desfeita: por isso o backup antes.)
set -Eeuo pipefail

DIR="${SAUDE_DIR:-/opt/saude-clientes}"
RAMO="${SAUDE_RAMO:-main}"
ESTADO="${SAUDE_ESTADO:-/var/lib/saude-clientes}"
URL_TESTE="${SAUDE_URL_TESTE:-http://127.0.0.1:8080/api/v1/auth/config}"
COMPOSE=(docker compose -f docker-compose.yml -f infra/servidor/docker-compose.servidor.yml)

log() { echo "[$(date '+%F %T')] $*"; }

mkdir -p "$ESTADO"
exec 9>"$ESTADO/atualizar.lock"
flock -n 9 || { log "outra atualização em andamento, saindo"; exit 0; }

cd "$DIR"
git fetch --quiet origin "$RAMO"
atual="$(git rev-parse HEAD)"
novo="$(git rev-parse "origin/$RAMO")"

if [[ "${1:-}" != "--forcar" ]]; then
  [[ "$atual" == "$novo" ]] && exit 0
  if [[ -f "$ESTADO/falhou" && "$(cat "$ESTADO/falhou")" == "$novo" ]]; then
    exit 0 # este commit já falhou; espera o próximo push
  fi
fi

if ! git diff --quiet || ! git diff --cached --quiet; then
  log "ERRO: há alterações locais em $DIR (o servidor não deve ser editado à mão). Nada feito."
  exit 1
fi

log "atualizando ${atual:0:7} -> ${novo:0:7}"
git -c advice.detachedHead=false checkout --quiet --detach "$novo"

voltar() {
  log "voltando para ${atual:0:7}"
  git -c advice.detachedHead=false checkout --quiet --detach "$atual"
}

log "testando (lint, tipos, testes)..."
if ! docker build --quiet --target verifica -t saude-clientes-verifica . >/dev/null; then
  log "ERRO: o commit ${novo:0:7} não passou nos testes. Continua no ar a versão ${atual:0:7}."
  echo "$novo" >"$ESTADO/falhou"
  voltar
  exit 1
fi

log "backup do banco..."
bash "$DIR/infra/servidor/backup.sh" # com bash: funciona mesmo se o commit perder a permissão de execução

log "subindo imagens novas..."
if ! "${COMPOSE[@]}" up -d --build --remove-orphans; then
  log "ERRO ao subir ${novo:0:7}."
  echo "$novo" >"$ESTADO/falhou"
  voltar
  "${COMPOSE[@]}" up -d --build --remove-orphans || true
  exit 1
fi

for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "$URL_TESTE"; then
    log "ok: painel no ar com ${novo:0:7}"
    rm -f "$ESTADO/falhou"
    echo "$novo" >"$ESTADO/no-ar"
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 3
done

log "ERRO: o painel não respondeu em $URL_TESTE depois de subir ${novo:0:7}."
"${COMPOSE[@]}" logs --tail 40 api || true
echo "$novo" >"$ESTADO/falhou"
voltar
"${COMPOSE[@]}" up -d --build --remove-orphans || true
exit 1
