# Jira no painel (SUP e DSMM)

O painel separa os dois mundos do Jira:

- **SUP (suporte)**: o primeiro contato do cliente. Tem que ser rápido.
- **DSMM (desenvolvimento)**: um bug pode demorar mais. Já um pedido (Melhoria, Feature) entregue conta pontos a favor do cliente.

As regras de classificação ficam em `packages/contracts/src/jira.ts` e os pesos em `packages/score-engine/src/config-padrao.ts`. A tela **Como o score funciona** lê os pesos direto desse arquivo, então nunca fica desatualizada.

## Classificação

| Projeto | Tipo no Jira | Natureza | Como entra no score |
|---|---|---|---|
| SUP | Support, Bug | suporte | Conta como aberto, parado, 1ª resposta e reaberturas |
| SUP | Nova função | pedido | Aberto não pesa; entregue dá bônus |
| DSMM | Bug, Erro / Correção | bug | Penaliza quando está aberto, depois da carência |
| DSMM | Melhoria, Feature | pedido | Aberto não pesa; entregue dá bônus |
| DSMM | Tarefa, Implantação, Subtarefa | interno | Não entra |

O projeto sai do prefixo da chave: `DSMM` e `DSM` são desenvolvimento; qualquer outro prefixo é suporte.

As prioridades do Jira são convertidas assim:

- Altíssima → crítica
- Alta → alta
- Médio → média
- Baixa → baixa

## Vínculos e empresas afetadas

- **`ticket_vinculos`** guarda os links do Jira. O painel lê esses links nos dois sentidos, ignorando a direção.
- **`ticket_empresas`** diz quais empresas cada ticket afeta:
  - **direto:** pelo `empresa_ref`, pelo usuário que abriu o ticket (conta Jira ou e-mail) ou pela organização do JSM;
  - **pelo vínculo:** um DSMM afeta a empresa de qualquer ticket ligado a ele, até 2 saltos (SUP → DSMM → DSMM). Vale mesmo que o SUP já esteja resolvido.
- Um SUP nunca passa a ser de outra empresa por causa de um vínculo.
- A tabela é recalculada a cada lote.
- SUP sem empresa vira pendência na **Entrada de clientes** (tipo ticket). Escolher a empresa lá corrige o ticket.

## Regras do score (versão 2026-12-02.v2)

| Regra | O que mede | Peso | Máximo |
|---|---|---|---|
| `tickets_abertos` | SUP Altíssima/Alta em andamento (fora "aguardando cliente" e fora quem espera DSMM aberto) | 7,5 / 3 | 20 |
| `sup_parado` | SUP em andamento há mais de 3 dias (mesmos filtros) | 2 cada | 8 |
| `primeira_resposta_jira` | média da 1ª resposta dos SUP nos últimos 30 dias acima da média da carteira (mínimo de 2 SUPs) | 1 ponto a cada 2h | 6 |
| `reaberturas` | SUP reabertos nos últimos 30 dias | 3 cada | 9 |
| `dsmm` | bug DSMM aberto que afeta a empresa. Carência: Altíssima 0 dias, Alta 15, Média/Baixa 30. DSMMs ligados entre si contam uma vez, pela maior prioridade | 8 / 5 / 3 / 2 | 16 |
| `entregas` | pedido entregue nos últimos 90 dias. SUP "Nova função" ligado a Feature/Melhoria conta uma vez só, pela entrega do DSMM | +3 cada | +6 |

- O bônus só compensa penalidades; o score continua com teto de 100.
- Ticket cancelado, duplicado ou "não será feito" não conta como entrega.
- Para o volume de interações, só os SUP entram, porque são o contato do cliente. Os DSMM não entram.

## `POST /api/v1/ingest/jira` (escopo `ingest:write`)

```json
{
  "lote_id": "jira-2026-12-02-0800",
  "simular": true,
  "tickets": [
    {
      "chave": "SUP-22217",
      "resumo": "Falha na conciliação",
      "tipo": "Support",
      "prioridade": "Altíssima",
      "status": "Em atendimento",
      "status_categoria": "indeterminate",
      "resolucao": null,
      "criado_em": "2026-11-27T15:42:40-03:00",
      "primeira_resposta_em": "2026-11-27T16:10:00-03:00",
      "resolvido_em": null,
      "reaberturas": 0,
      "solicitante": { "account_id": "qm:...", "email": "pessoa@cliente.com.br" },
      "organizacoes": [{ "id": 12, "nome": "Cliente X" }],
      "empresa_ref": "customer:135",
      "vinculos": [{ "chave": "DSMM-516", "tipo": "relates to", "direcao": "inward" }]
    }
  ]
}
```

Campos:

- `prioridade` aceita os nomes do Jira (Altíssima, Alta, Médio, Baixa) ou os do painel.
- `status` pode ser o nome do status no Jira; nesse caso `status_categoria` é obrigatório (new | indeterminate | done).
  - done → resolvido. Se a `resolucao` for cancelado, duplicado ou "não será feito", vira cancelado.
  - Status com "aguardando cliente" ou "pendente cliente" no nome → aguardando_cliente.
- `empresa_ref` (customer:<id>) tem prioridade sobre o solicitante.
- O formato antigo continua aceito: `status` do painel, `organizacao` e `dsmm_vinculados`.
- `simular: true` devolve o resumo sem gravar nada:
  - `sup` e `dsmm`: quantos tickets de cada;
  - `bugs` e `pedidos`: quantos de cada natureza;
  - `com_empresa`: quantos tickets ficaram com empresa;
  - `vinculos`: quantos links vieram;
  - `sup_sem_empresa`: as chaves dos SUP que ficaram sem empresa.
- Até 10.000 tickets por lote. O Grok manda de 100 em 100, que é o limite de página do conector.

O que mandar:

- Todos os SUP do período.
- Os DSMM ligados a algum SUP, mais os DSMM ligados a esses.
- Os DSMM com o cliente no título, com `empresa_ref`.
- Carga inicial: 120 dias.

## Tela

- **Tickets** (menu Monitoramento):
  - SUP e DSMM com filtros por área, natureza, situação, prioridade e empresa;
  - ordenação por recentes, antigos, prioridade ou mais empresas afetadas;
  - chips com os vínculos e link ↗ para o Jira;
  - em **Detalhes**, a árvore de vínculos em camadas (o ticket, os ligados a ele e os ligados a esses) e as empresas afetadas.
- **Empresa → aba Tickets (Jira)**: a mesma lista, filtrada pela empresa.
- A base dos links vem de `JIRA_URL` (padrão `https://movingpay.atlassian.net`).
