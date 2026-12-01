# ADR 0002 — O score lê métricas diárias, nunca eventos brutos

Data: 2026-12-01 · Status: aceita

## Contexto

O volume de mensagens cresce sem limite. Calcular o score varrendo mensagens dos últimos 30 dias e das 12 semanas de
base, para cada usuário, todo dia, fica caro rápido.

## Decisão

- O worker mantém `metricas_diarias`: uma linha por usuário por dia (mensagens, atendimentos, soma e contagem de
  tempos de 1ª resposta, motivos).
- Ingestão marca os pares (usuário, dia) afetados e o worker recalcula só esses.
- O score lê `metricas_diarias`, tickets abertos e atritos ativos.

## Consequências

- Custo do score proporcional a usuários × dias, não a mensagens.
- Uma correção de regra de métrica exige reprocessar `metricas_diarias` (job `metricas.reprocessar` por período).
