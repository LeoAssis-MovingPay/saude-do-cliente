#!/usr/bin/env bash
# Demandas do WhatsApp para o modo Suporte do painel (cron a cada 5 min). Custo de IA ZERO quando não há pedido parado:
#   0) pergunta ao painel se é hora: intervalo, horário, pausa e "Rodar agora" ficam na tela Suporte > Regras
#   1) demandas.py coletar: lê o Chatwoot (só GET), manda ao painel quem está sem resposta e separa as conversas
#      em que o cliente pediu algo e nada andou no tempo definido em Regras (sem resposta, ou só com promessa)
#      e as demandas que esperam contexto ("Virar demanda", "Atualizar contexto")
#   2) nada separado: registra e sai (o grok não é chamado)
#   3) o Grok lê agente/entrada/demandas.json (mascarado) e escreve agente/saida/demandas.json
#   4) demandas.py enviar: valida e manda POST /suporte/demandas. Tudo cai na TRIAGEM; uma pessoa aceita ou descarta.
# Opções: --agora (ignora intervalo, horário e pausa) · --sem-ia (só atualiza "Sem resposta")
#         --simular (não grava nada no painel, mostra o que mandaria)
set -Eeuo pipefail
# shellcheck source=/dev/null
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
iniciar demandas
SEM_IA=0
export DEMANDAS_SIMULAR=0 DEMANDAS_FORCAR=0
for a in "$@"; do
  case "$a" in
    --sem-ia) SEM_IA=1 ;;
    --agora) DEMANDAS_FORCAR=1 ;;
    --simular) DEMANDAS_SIMULAR=1 DEMANDAS_FORCAR=1 ;;
  esac
done

# usa o primeiro nome preenchido: o .env do grok-servidor pode chamar a mesma coisa de outro jeito
primeira() {
  local n
  for n in "$@"; do
    if [[ -n "${!n:-}" ]]; then
      printf '%s' "${!n}"
      return 0
    fi
  done
  return 1
}
precisa() {
  local destino="$1" valor
  shift
  valor="$(primeira "$@")" || abortar "$E_COLETA" "falta no .env: $1"
  export "$destino=$valor"
}
precisa DEMANDAS_CW_URL CHATWOOT_URL CHATWOOT_BASE_URL
precisa DEMANDAS_CW_TOKEN CHATWOOT_TOKEN CHATWOOT_API_TOKEN CHATWOOT_ACCESS_TOKEN CHATWOOT_API_ACCESS_TOKEN
DEMANDAS_CW_CONTA="$(primeira CHATWOOT_ACCOUNT_ID CHATWOOT_CONTA CHATWOOT_ACCOUNT || echo 1)"
DEMANDAS_CW_INBOX="$(primeira CHATWOOT_INBOX_ID CHATWOOT_INBOX || echo '')"
precisa DEMANDAS_PAINEL_TOKEN PAINEL_TOKEN PAINEL_API_TOKEN PAINEL_TOKEN_GROK
DEMANDAS_PAINEL_URL="${PAINEL_URL:-http://127.0.0.1:8080}"
DEMANDAS_PAINEL_URL="${DEMANDAS_PAINEL_URL%/}/$(p="${PAINEL_API_PREFIXO:-/api/v1}"; printf '%s' "${p#/}")"
DEMANDAS_ESTADO="$GS_RAIZ/estado/demandas.json"
export DEMANDAS_CW_CONTA DEMANDAS_CW_INBOX DEMANDAS_PAINEL_URL DEMANDAS_ESTADO
export DEMANDAS_JANELA_H="${DEMANDAS_JANELA_H:-48}"
mkdir -p "$(dirname "$DEMANDAS_ESTADO")"
exec 9>"$DEMANDAS_ESTADO.lock"
flock -n 9 || { log "demandas: a rodada anterior ainda está rodando"; exit 0; }

PY="$(dirname "${BASH_SOURCE[0]}")/demandas.py"
erros="$(mktemp)"
# vai para Suporte > Logs do painel; se o painel não responder, a rotina segue
registrar() { python3 "$PY" log "$1" "$2" || true; }
entrada="$GS_AGENTE/entrada/demandas.json"
saida="$GS_AGENTE/saida/demandas.json"
bruto="$(mktemp)"
trap 'rm -f "$bruto" "$erros"' EXIT

coleta="$(python3 "$PY" coletar "$bruto" 2>"$erros")" || {
  registrar erro "Falha ao ler as conversas: $(tail -c 500 "$erros")"
  abortar "$E_COLETA" "coleta falhou: $(tail -c 500 "$erros")"
}
if jq -e '.pular' "$bruto" >/dev/null; then
  GS_RESUMO="$coleta"
  exit 0
fi
log "$coleta"
n="$(jq '(.conversas | length) + (.contextos | length)' "$bruto")"
GS_RESUMO="$coleta"
GS_RESUMO_JSON="\"analisar\":$n"
if [[ $n -eq 0 || $SEM_IA -eq 1 ]]; then
  exit 0
fi

# aqui tem conversa de cliente: se a máscara falhar, não segue.
# A máscara vem junto com esta rotina (mascarar.py ao lado deste script): o grok-servidor não tem uma própria.
MASCARA="$(dirname "${BASH_SOURCE[0]}")/mascarar.py"
if [[ ! -f "$MASCARA" ]]; then
  registrar erro "A máscara de dados não está instalada ($MASCARA); nada foi mandado para o Grok"
  abortar "$E_COLETA" "falta $MASCARA"
fi
if ! python3 "$MASCARA" <"$bruto" >"$entrada" 2>"$erros" || ! jq -e '.conversas' "$entrada" >/dev/null; then
  rm -f "$entrada"
  registrar erro "A máscara de dados falhou; nada foi mandado para o Grok: $(tail -c 300 "$erros")"
  abortar "$E_COLETA" "mascarar.py falhou: $(tail -c 300 "$erros")"
fi

rm -f "$saida"
if ! rodar_grok "$GS_RAIZ/prompts/demandas.md" "${GROK_MAX_TURNOS_DEMANDAS:-8}" "${GROK_TIMEOUT_DEMANDAS_S:-420}" \
  >"$GS_LOGS/grok-demandas-ultimo.json" 2>>"$GS_LOGS/grok-demandas.err" || ! jq -e '.demandas // .contextos' "$saida" >/dev/null 2>&1; then
  python3 "$PY" falhou
  registrar aviso "O Grok não devolveu resposta válida para $n item(ns); tento de novo na próxima rodada"
  exit 1
fi

envio="$(python3 "$PY" enviar "$saida" 2>"$erros")" || {
  registrar erro "Falha ao criar as demandas: $(tail -c 500 "$erros"). Tento de novo na próxima rodada"
  exit 1
}
log "$envio"
[[ $DEMANDAS_SIMULAR -eq 1 ]] && cat "$erros"
registrar info "$n item(ns) analisado(s): $envio"
GS_RESUMO="$envio"
