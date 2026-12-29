#!/usr/bin/env bash
# Encerramento do modo Suporte (cron a cada 15 min; o intervalo de verdade fica em Suporte > Regras > Encerramento).
# Separada da `demandas`: não atrasa a leitura das mensagens novas.
#   1) encerrar.py coletar: pega no painel tudo que está parado (Sem resposta e demandas do WhatsApp), relê no Chatwoot
#      (só GET) e encerra sem IA o óbvio: o suporte respondeu, o cliente só agradeceu, a conversa foi apagada
#   2) o que sobrou vai ao Grok em lotes de 10 (entrada/encerrar.json -> saida/encerrar.json), só se mudou algo desde a
#      última análise
#   3) encerrar.py enviar: confere as provas e manda ao painel, que conclui ou só sugere conforme as regras
# Opções: --agora (ignora intervalo, horário e pausa) · --sem-ia (só o óbvio) · --simular (não muda nada, mostra a lista)
set -Eeuo pipefail
AQUI="$(dirname "${BASH_SOURCE[0]}")"
# shellcheck source=/dev/null
source "$AQUI/lib.sh"
iniciar encerrar
SEM_IA=0
export DEMANDAS_SIMULAR=0 DEMANDAS_FORCAR=0
for a in "$@"; do
  case "$a" in
    --sem-ia) SEM_IA=1 ;;
    --agora) DEMANDAS_FORCAR=1 ;;
    --simular) DEMANDAS_SIMULAR=1 DEMANDAS_FORCAR=1 ;;
  esac
done

# mesmos nomes aceitos pela rotina demandas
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
precisa DEMANDAS_PAINEL_TOKEN PAINEL_TOKEN PAINEL_API_TOKEN PAINEL_TOKEN_GROK
DEMANDAS_PAINEL_URL="${PAINEL_URL:-http://127.0.0.1:8080}"
DEMANDAS_PAINEL_URL="${DEMANDAS_PAINEL_URL%/}/$(p="${PAINEL_API_PREFIXO:-/api/v1}"; printf '%s' "${p#/}")"
ENCERRAR_ESTADO="$GS_RAIZ/estado/encerrar.json"
mkdir -p "$(dirname "$ENCERRAR_ESTADO")"
exec 9>"$ENCERRAR_ESTADO.lock"
flock -n 9 || { log "encerrar: a rodada anterior ainda está rodando"; exit 0; }
if [[ $DEMANDAS_SIMULAR -eq 1 ]]; then
  ENCERRAR_ESTADO="$ENCERRAR_ESTADO.simulacao"
  rm -f "$ENCERRAR_ESTADO"
fi
export DEMANDAS_CW_CONTA DEMANDAS_PAINEL_URL ENCERRAR_ESTADO

PY="$AQUI/encerrar.py"
MASCARA="$AQUI/mascarar.py"
entrada="$GS_AGENTE/entrada/encerrar.json"
saida="$GS_AGENTE/saida/encerrar.json"
erros="$(mktemp)"
bruto="$(mktemp)"
trap 'rm -f "$bruto" "$erros"' EXIT
registrar() { python3 "$PY" log "$1" "$2" || true; }
mostrar_erros() { if [[ $DEMANDAS_SIMULAR -eq 1 ]]; then cat "$erros"; fi; }

coleta="$(python3 "$PY" coletar 2>"$erros")" || {
  registrar erro "Falha ao reler as conversas paradas: $(tail -c 500 "$erros")"
  abortar "$E_COLETA" "coleta falhou: $(tail -c 500 "$erros")"
}
mostrar_erros
GS_RESUMO="$coleta"
[[ "$coleta" == "não rodou:"* ]] && exit 0
log "$coleta"

problema=""
if [[ $SEM_IA -eq 0 ]]; then
  while true; do
    n="$(python3 "$PY" proximo "$bruto" 2>"$erros")" || { problema="não consegui montar o lote: $(tail -c 300 "$erros")"; break; }
    [[ "$n" -gt 0 ]] || break
    # aqui tem conversa de cliente: se a máscara falhar ou não estiver instalada, nada vai para o Grok
    if ! python3 "$MASCARA" <"$bruto" >"$entrada" 2>"$erros" || ! jq -e '.conversas' "$entrada" >/dev/null 2>&1; then
      rm -f "$entrada"
      problema="a máscara de dados falhou; nada foi mandado para o Grok: $(tail -c 300 "$erros")"
      break
    fi
    rm -f "$saida"
    if ! rodar_grok "$GS_RAIZ/prompts/encerrar.md" "${GROK_MAX_TURNOS_ENCERRAR:-8}" "${GROK_TIMEOUT_ENCERRAR_S:-420}" \
      >"$GS_LOGS/grok-encerrar-ultimo.json" 2>>"$GS_LOGS/grok-encerrar.err" || ! jq -e '.conversas' "$saida" >/dev/null 2>&1; then
      python3 "$PY" falhou || true
      problema="o Grok não devolveu resposta válida para $n conversa(s); tento de novo na próxima rodada"
      break
    fi
    python3 "$PY" enviar "$saida" 2>"$erros" || { problema="falha ao mandar ao painel: $(tail -c 300 "$erros")"; break; }
    mostrar_erros
  done
fi

resumo="$(python3 "$PY" fim 2>"$erros")" || {
  registrar erro "Falha ao fechar a rodada: $(tail -c 300 "$erros")"
  exit 1
}
log "$resumo"
registrar info "$resumo"
GS_RESUMO="$resumo"
if [[ -n "$problema" ]]; then
  registrar aviso "Encerramento parou no meio: $problema"
  log "encerrar: $problema"
  exit 1
fi
