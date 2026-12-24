#!/usr/bin/env bash
# Uso do sistema e registradora para o painel de Saúde (cron de segunda a sábado, 07:40). Sem IA, só leitura.
# Opções: --testar (confere os acessos, um dia só) · --simular (lê tudo e mostra, sem mandar ao painel)
set -Eeuo pipefail
# shellcheck source=/dev/null
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
iniciar uso
MODO=rodar
case "${1:-}" in
  --testar) MODO=testar ;;
  --simular) MODO=simular ;;
esac

[[ -n "${PAINEL_TOKEN:-}" ]] || abortar "$E_COLETA" "falta no .env: PAINEL_TOKEN"
base="${PAINEL_URL:-http://127.0.0.1:8080}"
prefixo="${PAINEL_API_PREFIXO:-/api/v1}"
export USO_PAINEL_URL="${base%/}/${prefixo#/}" USO_PAINEL_TOKEN="$PAINEL_TOKEN"
export USO_ESTADO="$GS_RAIZ/estado/uso.json"
export MYSQL_HOST MYSQL_PORT MYSQL_USER MYSQL_PASS MONGO_URI
mkdir -p "$(dirname "$USO_ESTADO")"
exec 9>"$USO_ESTADO.lock"
flock -n 9 || { log "uso: a rodada anterior ainda está rodando"; exit 0; }

PY="$GS_RAIZ/venv-uso/bin/python"
[[ -x "$PY" ]] || abortar "$E_COLETA" "falta o ambiente Python em $GS_RAIZ/venv-uso (ver LEIA-ME)"
SCRIPT="$(dirname "${BASH_SOURCE[0]}")/uso.py"
if [[ "$MODO" == testar ]]; then
  "$PY" "$SCRIPT" testar
  exit $?
fi
resumo="$("$PY" "$SCRIPT" "$MODO")" || abortar "$E_COLETA" "a rotina de uso falhou; ver Logs do painel (origem grok.uso)"
log "$resumo"
GS_RESUMO="$resumo"
