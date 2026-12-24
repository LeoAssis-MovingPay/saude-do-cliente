# Logs e atritos pelo Grok (Grok Bot build no servidor)

A tela **Logs** (`/logs`, link "Ver logs" no rodapé do menu) mostra o que roda em volta do painel e o que deu
erro. O painel já registra sozinho cada lote de WhatsApp, Jira e TPV que chega. O Grok manda o resto: o que rodou,
o que falhou, o que ficou para depois. Os logs ficam guardados por 90 dias.

**Cada modo tem a sua tela.** Origens `grok.demandas`, `grok.suporte` e `suporte` (e o que começar com elas mais um ponto)
aparecem só em **Suporte > Logs** (`/suporte/logs`); todo o resto fica nos logs da Saúde. A regra está em
`ORIGENS_SUPORTE` (`packages/contracts/src/logs.ts`). `GET /logs` e `/logs/resumo` aceitam `painel=saude|suporte`.

**Conexões.** No topo da tela há um cartão por fonte e por banco (MySQL e MongoDB). O painel não abre esses bancos: o
grok-servidor confere de 15 em 15 min (`run-uso.sh --conexoes`) e conta em `POST /ingest/conexoes`. Vermelho = sem conexão
ou verificação parada há mais de 26 h; amarelo = sem verificação há mais de 45 min ou sem dados novos há mais de 80 h.
Só vira log quando cai ou volta (origens `conexao.mysql` e `conexao.mongodb`). No menu fica só "Ver logs" com a situação geral.

**Atualizar dados.** Um botão para TPV, um para Registradora, um para recalcular a saúde e "Atualizar tudo" (relê do zero,
com aviso de demora). TPV e registradora quem lê é o servidor: o botão grava o pedido na tabela `rotinas`, o cron
`run-uso.sh --pedidos` busca em até 5 min (`GET /ingest/rotinas`) e conta o andamento (`POST /ingest/rotinas`).

Endereço da API: `http://saude.movingpay.corp/api/v1` (ou `http://30.0.10.201:8080/api/v1`). A porta 3000 não fica
aberta no servidor.

## Mandar log: `POST /api/v1/logs` (escopo `ingest:write`, o mesmo token do WhatsApp/Jira/TPV)

Uma linha:

```json
{ "nivel": "erro", "origem": "grok", "mensagem": "Falha ao ler o Jira: timeout depois de 30 s",
  "detalhes": { "etapa": "jira", "tentativas": 3 } }
```

Várias de uma vez (até 500):

```json
{ "itens": [
  { "nivel": "info",  "origem": "grok.whatsapp", "mensagem": "Lote do dia enviado: 1.240 mensagens" },
  { "nivel": "aviso", "origem": "grok.chatwoot", "mensagem": "3 conversas sem telefone, ignoradas",
    "detalhes": { "conversas": [101, 102, 103] }, "ocorrido_em": "2026-12-07T14:05:00-03:00" }
]}
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `nivel` | não (padrão `info`) | `info`, `aviso` ou `erro` |
| `origem` | sim | 2–40 caracteres: letras, números, `_ . : -`. Use um padrão fixo: `grok`, `grok.whatsapp`, `grok.jira`, `grok.tpv`, `servidor`… Vira filtro na tela |
| `mensagem` | sim | até 2.000 caracteres, frase que uma pessoa entende |
| `detalhes` | não | qualquer JSON (contagens, ids, erro técnico). **Nunca** senhas, tokens nem dados pessoais de cliente |
| `ocorrido_em` | não | ISO com fuso; sem ele, vale a hora da chegada |

Resposta: `{ "gravados": 2 }`. O painel guarda o nome do token em "Enviado por".

Sugestão de ritmo para o Grok: um `info` ao terminar cada rotina (com as contagens), um `aviso` quando pular ou
corrigir algo, e um `erro` sempre que uma rotina falhar, com a etapa e a mensagem técnica em `detalhes`.

Ler (tela ou scripts): `GET /api/v1/logs?nivel=erro&origem=grok&q=timeout&limite=100&antes=<id>` e
`GET /api/v1/logs/resumo` (origens dos últimos 7 dias e erros nas últimas 24 h). Ambos precisam de `painel:read`.

## Registrar atrito: `POST /api/v1/lancamentos/atritos` (escopo `painel:write`)

```json
{ "empresa_id": "emp_…", "usuario_id": null, "tipo": "atendimento", "gravidade": "alta",
  "titulo": "Cliente reclamou da demora no estorno", "descricao": "Contexto curto, sem dados sensíveis",
  "referencia": "chatwoot:conversa:12345", "ocorrido_em": "2026-12-07T10:30:00-03:00", "por": "Grok" }
```

- `gravidade`: `baixa`, `media`, `alta` ou `altissima`.
- `tipo` (use um destes): `operacional`, `atendimento`, `produto`, `comercial` ou `relacionamento`.
- `usuario_id`: o usuário da empresa que gerou o atrito, se souber. Sem ele, o atrito conta só na empresa.
- O atrito entra direto na saúde, sem passar por aprovação. Para algo que precisa de revisão humana, continue
  mandando como sugestão no lote do WhatsApp; ela aparece em "Sugestões do Grok".
- Um atrito errado se apaga na tela "Lançar manualmente" (lista de recentes) ou com
  `DELETE /api/v1/lancamentos/atrito/<id>`.

Vale registrar também um log `info` de origem `grok.atritos` para cada atrito lançado, com o `id` devolvido.
