# Sync agendado

O painel passa a ler Chatwoot e Jira sozinho, sem LLM. As leituras acontecem às 14h e às 18h (America/Sao_Paulo). O Grok continua podendo mandar lotes pelas rotas de ingestão. As duas entradas usam a mesma lógica, que fica em `packages/ingestao`.

## Estado: fase 0
- Já funciona: o ciclo, o lock, o registro das execuções e a rota de status.
- Ainda vazio: os passos das fontes. O Chatwoot entra na fase 1 e o Jira na fase 2.
- Nada liga sozinho: `SYNC_ATIVO` fica desligado até o OK do Igor.

## Como funciona
- **Ciclo:** o agendamento `sync-ciclo` (`SYNC_CRON`) cria um job `ciclo` na fila `sync`, que tem concorrência 1. Esse job abre um job filho `fonte` por fonte e um job pai `fim`.
- **Fonte:**
  - Lock por fonte no Postgres (`pg_try_advisory_lock`). Se outra execução da mesma fonte estiver rodando, esta registra `pulado` e sai.
  - Cada fonte é registrada em `sync_execucoes` com status `rodando` → `ok` | `erro`.
  - Se uma fonte falhar, só ela é tentada de novo: 3 tentativas, com espera crescente a partir de 1 minuto.
  - Lê a partir do cursor da fonte (`sync_cursores.cursor.ate`) menos `SYNC_SOBREPOSICAO_MIN`.
  - Em simulação, só conta. Fora dela, grava, avança o cursor e enfileira as métricas e a saúde dos afetados.
- **Fim:** registra o ciclo (fonte `_ciclo`):
  - `ok` quando todas as fontes deram ok;
  - `erro` quando nenhuma deu;
  - `parcial` quando só algumas deram.
- **Vigia** (a cada 10 min): fecha como `erro` qualquer execução que esteja `rodando` há mais de `SYNC_TIMEOUT_MIN`.
- Na subida, o worker grava os telefones de `SUPORTE_TELEFONES` em `equipe_interna`.

## Variáveis (vazio = padrão)
| Variável | Padrão | O que faz |
|---|---|---|
| `SYNC_ATIVO` | `false` | Liga o agendamento. Desligado, o agendamento é removido. |
| `SYNC_SIMULAR` | `true` | Lê e conta, sem gravar nada. |
| `SYNC_FONTES` | `chatwoot,jira` | Quais fontes cada ciclo roda. |
| `SYNC_CRON` | `0 14,18 * * *` | Horários, no fuso `FUSO`. |
| `SYNC_SOBREPOSICAO_MIN` | `30` | Quanto cada leitura volta antes do cursor. |
| `SYNC_TIMEOUT_MIN` | `25` | Depois disso, uma execução `rodando` é considerada travada. |
| `SUPORTE_TELEFONES` | `+5514997341697` | Telefones do suporte, separados por vírgula. |

## Rotas (escopo `painel:read`)
- `GET /api/v1/sync/status`: se está ativo ou em simulação, a próxima execução e, por fonte, a última execução e o cursor. Traz também as pendências abertas por tipo e os jobs na fila. Não traz dados de cliente.
- `GET /api/v1/sync/execucoes?limite=50`: as últimas execuções.
- `POST /sync/executar` (rodar agora) fica para a fase 1.

## Outras mudanças da fase 0
- **Migração `0007_sync`:** cria `sync_cursores`, `sync_conversas`, `sync_execucoes`, `equipe_interna` e `empresas_apelidos`, e adiciona `atendimentos.motivo_origem`. O tipo de pendência `ticket` já veio na `0006_jira`.
- **Motivo não é sobrescrito:** a origem com mais prioridade ganha (manual > bot > palavra_chave). Entre origens iguais, o motivo novo só vale se a confiança dele não for menor.
- **Contagem em dobro corrigida:**
  - Toda troca de vínculo (cadastro, grupo, mudança de empresa) devolve o par antigo e o novo. O recálculo zera a linha antiga.
  - O `reprocessar-metricas` também revisita os pares que já existem em `metricas_diarias`.
