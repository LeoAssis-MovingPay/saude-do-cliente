# Modo Suporte

O painel tem dois modos, trocados no topo do menu:

- **Saúde**: como está cada cliente (o que já existia).
- **Suporte**: o que o time precisa fazer agora. Mesma base de empresas e contas, outra lente.

## Telas

| Tela | Rota | Para quê |
| --- | --- | --- |
| Meu dia | `/suporte/meu-dia` | Primeira tela: números do dia, avisos, as minhas demandas com o próximo passo, o que os outros mudaram nelas, pendências sem dono, o que triar primeiro, clientes que pedem cuidado, como está o time e quem escreveu nos últimos 7 dias sem resposta. |
| Fila | `/suporte` | Quadro com tudo que está aberto: Sem dono → Em andamento → Aguardando cliente → Aguardando dev → Bloqueada (interno) → Concluída (7 dias). Arraste o card para mudar; arrastar uma demanda sem dono para "Em andamento" faz de você o dono. |
| Triagem | `/suporte/triagem` | O que chegou de fora (Slack, Grok) e ainda não é trabalho. Liga à empresa, escolhe dono e aceita, ou descarta. |
| Detalhe | `/suporte/demandas/:id` | Linha do tempo (criação, mudanças, comentários, bloqueios), campos, saúde da empresa e impedimentos ligados. Botão "Estou bloqueado". |
| Sem resposta | `/suporte/sem-resposta` | Conversas do WhatsApp em que o cliente falou por último, da maior espera para a menor. "Não precisa" tira até o cliente escrever de novo. Embaixo, o que a rotina encerrou em 7 dias, com o motivo e "Voltar para a lista". |
| Em massa | `/suporte/massa` | O mesmo assunto em muitos clientes. Virar dono, abrir uma DSMM para todos, arquivar ou descartar. Abas Abertos, Arquivados e Descartados. |
| Regras | `/suporte/regras` | Quem é do time, o que vira demanda, orientações para o Grok, horário e intervalo da rotina, encerramento, limites do problema em massa e "Rodar agora". Todos veem; só admin muda. |
| Logs | `/suporte/logs` | Só as rotinas deste modo: leitura do WhatsApp (`grok.demandas`), encerramento (`grok.encerrar`) e status das DSMMs (`suporte.dsmm`), com a luz de cada uma. |
| Impedimentos | `/suporte/impedimentos` | Problemas da própria MovingPay que travam o suporte: abertos, resolvidos, tempo parado em 30 dias e o que volta sempre (90 dias). |

**Bloqueada (interno)** não é um status: é a demanda ligada a um impedimento que ainda não foi resolvido.
Quando o impedimento é resolvido, a demanda volta sozinha para a coluna dela e ganha um aviso na linha do tempo.

A idade do card fica verde até 1 dia, amarela até 3 e vermelha depois (SLA informal, só visual por enquanto).

## Regras

- **Contexto pronto:** o Grok lê até 30 dias da conversa e manda a história, o próximo passo, problema, evidências e os
  trechos. Demanda criada por "Virar demanda" entra na fila do contexto sozinha; nas outras do WhatsApp, use "Atualizar
  contexto". Vale mesmo com "Criar demandas com o Grok" desligado. Depois de 3 falhas, a tela avisa.
- **Mesmo assunto, mesma conversa:** o cliente cobrando de novo soma na demanda aberta, não cria outra. Se ela estava em
  "Aguardando cliente", volta para "Em andamento".
- **Problema em massa:** padrão de mais de 10 demandas do mesmo assunto no dia; com 3 empresas diferentes já avisa
  "possível". Os limites ficam na tela Regras.
  - **Virar dono:** quem assume o problema leva também as demandas sem dono dele.
  - **Arquivar:** acabou, mas o painel continua contando. Passou do limite de novo, o mesmo problema reabre com a marca
    "Voltou" e gera aviso. Abaixo do limite, o card mostra quantas chegaram desde então. Pode concluir as demandas junto.
  - **Descartar:** não era o mesmo problema. O assunto para de contar até alguém usar "Voltar a vigiar" ou "Reabrir".
- **Encerramento:** rotina separada (`encerrar`, padrão a cada 2 h) que relê tudo que está parado, sem limite de 48 h.
  - Sem resposta: sai quem já foi respondido, só agradeceu ou não pede nada, foi apagado no Chatwoot ou está parado há 30
    dias ou mais (ajustável). Cliente escreveu de novo, volta. Quem alguém pôs de volta só sai com mensagem nova.
  - Demandas: só com prova em mensagem posterior ao pedido. Padrão: conclui as sem dono e só sugere ("Parece resolvida")
    nas que têm dono. Demanda com DSMM fica de fora. O motivo e os trechos ficam na demanda. "Ainda não" vale até
    chegar mensagem nova.
  - Só enxerga o WhatsApp: o que foi resolvido no Jira ou por telefone, sem ninguém avisar na conversa, continua aberto.
- **Dono no card:** a Fila mostra foto e nome do dono; as minhas aparecem em azul.
- **Link das conversas:** sai com o endereço do Chatwoot definido em Regras. O navegador guarda o login por endereço; com o
  IP do servidor, o Chatwoot pede login mesmo para quem já entrou pelo nome.
- **Regras da tela** são o schema `RegrasSuporte` (`packages/contracts/src/regras-suporte.ts`). A rotina pergunta ao painel
  a cada 5 min se deve rodar e recebe as regras junto. Mudança de regra ou equipe fica em Suporte > Logs (`suporte.regras`).
- **DSMM:** abrir pelo painel é opcionalmente ligado a um SUP. Vai com o modelo das DSMMs (Contexto, Problema, Como replicar,
  Evidências, Observações) e o campo Cliente, quando o customers_id existe na lista do Jira. Nada é criado sem revisão.
- **Aguardando dev é automático:** ligar uma DSMM põe a demanda ali. Quando a DSMM fecha, a demanda volta para o dono e gera
  aviso com os clientes que precisam de retorno. "Production Validation" também avisa, para o suporte testar.
- **Ordem na fila:** prioridade, depois saúde do cliente (risco primeiro), depois idade.

O status da DSMM é lido no Jira a cada 5 min (`DSMM_CRON`), só das ligadas a demanda aberta. Exige `JIRA_EMAIL` e
`JIRA_API_TOKEN`; sem eles, chega pelos lotes do Grok.

A rotina que lê o WhatsApp está em [`infra/grok-servidor`](../infra/grok-servidor/LEIA-ME.md).

## Quem pode o quê

- Ler: `painel:read` (todo login do painel).
- Escrever: `suporte:write`. Vem com **os dois papéis** (Visualização e Admin): no Suporte cada analista cria e move
  as próprias demandas. As telas da Saúde continuam só leitura para a conta de Visualização.
- Tokens de serviço (Grok, bot do Slack): adicione `suporte:write` aos escopos do token em `API_TOKENS`.
  **O que entra por token cai na Triagem**; o que uma pessoa cria no painel já vai para a Fila.

## API (`/api/v1/suporte`)

| Método | Caminho | Escopo |
| --- | --- | --- |
| GET | `/resumo` (contadores do menu) | painel:read |
| GET | `/equipe` (contas ativas, para escolher dono) | painel:read |
| GET | `/demandas?status=a,b&dono=eu\|sem\|<conta>&q=` | painel:read |
| GET | `/demandas/:id` | painel:read |
| POST | `/demandas` | suporte:write |
| PATCH | `/demandas/:id` | suporte:write |
| POST | `/demandas/:id/comentarios` `{ texto }` | suporte:write |
| POST | `/demandas/:id/contexto/pedir` · `/demandas/:id/contexto` (a rotina devolve) | suporte:write |
| GET · POST | `/demandas/:id/dsmm` (rascunho e parecidas · cria no Jira) | painel:read · suporte:write |
| GET | `/sem-resposta` · `/massa` · `/avisos` | painel:read |
| POST | `/sem-resposta/:ref/dispensar` · `/sem-resposta/:ref/demanda` | suporte:write |
| POST | `/sem-resposta/:ref/reabrir` · `/demandas/:id/manter` ("Ainda não") | suporte:write |
| GET · POST | `/revisao` (só a rotina `encerrar` usa) | suporte:write |
| PATCH | `/massa/:id` (`status: aberto\|arquivado\|descartado`, `observacao`, `concluir_demandas`, `dono_id`, `dsmm_chave`) | suporte:write |
| GET · POST | `/massa/:id/dsmm` (rascunho juntando os clientes · cria uma só no Jira) | painel:read · suporte:write |
| GET | `/meu-dia` | painel:read |
| POST | `/avisos/ler` `{ ids }` | painel:read |
| GET · PUT | `/regras` | painel:read · painel:write |
| POST | `/regras/equipe` · `/regras/equipe/tirar` · `/regras/equipe/descartar` | painel:write |
| POST | `/regras/rodar` · `/regras/encerrar` | suporte:write |
| GET | `/rotinas` (luzes) | painel:read |
| GET · POST | `/rotina` · `/conversas` (só a rotina do grok-servidor usa) | suporte:write |
| GET | `/impedimentos?status=abertos\|resolvidos\|todos` | painel:read |
| GET | `/impedimentos/indicadores` · `/impedimentos/recorrencia` | painel:read |
| POST | `/impedimentos` | suporte:write |
| PATCH | `/impedimentos/:id` (`status: aberto\|escalado\|resolvido`, `resolucao`) | suporte:write |
| POST | `/impedimentos/:id/demandas` `{ demanda_id }` · DELETE `/impedimentos/:id/demandas/:demandaId` | suporte:write |

### Criar demanda pelo Slack (reação 🎫) ou pelo Grok

```http
POST /api/v1/suporte/demandas
Authorization: Bearer <token com suporte:write>

{
  "titulo": "Cliente X sem repasse desde segunda",
  "descricao": "texto da mensagem",
  "origem": "slack",
  "origem_ref": "C0123ABC/1733851234.123456",
  "origem_link": "https://movingpay.slack.com/archives/C0123ABC/p1733851234123456",
  "solicitante": "Fulano (Comercial)",
  "empresa_id": "emp_...",
  "prioridade": "alta"
}
```

`origem_ref` é o id da mensagem na origem (canal/ts no Slack, id da mensagem no WhatsApp). Mandar a mesma de novo
não duplica: a resposta volta com `"duplicada": true` e a demanda que já existe.

### Registrar impedimento (reação 🚧 no Slack)

```http
POST /api/v1/suporte/impedimentos

{ "titulo": "Sem acesso ao banco de produção", "tipo": "acesso", "recurso": "Warpgate / MySQL",
  "alcance": "time", "responsavel": "Infra", "origem": "slack", "origem_ref": "C0123ABC/1733851299.000100" }
```

## Banco

- `0015_suporte`: `demandas`, `demanda_eventos` (linha do tempo), `impedimentos` e `demanda_impedimentos`.
- `0016_suporte_contexto`: assunto, contexto e DSMM em `demandas`; `problemas_massa`, `conversas_espera`, `avisos`.
- `0017_suporte_rotinas`: última leitura das DSMMs no Jira.
- `0018_suporte_regras`: regras, participantes dos grupos e sugestões de equipe.
- `0019_contexto_pedido`: fila de contexto.
- `0023_encerramento`: motivo do encerramento, conversa reaberta e sugestão de concluir (`0020` a `0022` são da Saúde).
- `0024_urs_e_massa`: dono, arquivado e descartado em `problemas_massa` (o que era `resolvido` virou `arquivado`); do lado
  da Saúde, `registradora_detalhes` (URs por dia, motivo e bandeira) e a contagem de lojas.

## Próximos passos (fora desta versão)

- Bot do Slack: reações 🎫 e 🚧 chamando os endpoints acima; resumo diário.
- Regra de score "demanda envelhecendo" no `score-engine` (falta definir os pesos).

## Fila: concluídas (30/12/2026)
A coluna mostra só as das últimas 24 horas, em linhas curtas; "Ver as N dos últimos 7 dias" abre o resto. "Ocultar" recolhe
a coluna (fica guardado no navegador), e ainda dá para soltar um card nela. Coluna comprida rola por dentro.

## Problema em massa: vincular (30/12/2026)
Um arquivado pode ser vinculado a outro problema, aberto ou arquivado, menos descartado (`problemas_massa.vinculado_a`,
migração `0027`). É a mesma causa com outro assunto: demanda nova dele conta no principal, e os dois assuntos somam para
passar do limite. O vínculo tem um nível só; reabrir ou descartar desfaz.
