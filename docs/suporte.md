# Modo Suporte

O painel tem dois modos, trocados no topo do menu:

- **Saúde**: como está cada cliente (o que já existia).
- **Suporte**: o que o time precisa fazer agora. Mesma base de empresas e contas, outra lente.

## Telas (primeira versão)

| Tela | Rota | Para quê |
| --- | --- | --- |
| Fila | `/suporte` | Quadro com tudo que está aberto: Sem dono → Em andamento → Aguardando cliente → Aguardando dev → Bloqueada (interno) → Concluída (7 dias). Arraste o card para mudar; arrastar uma demanda sem dono para "Em andamento" faz de você o dono. |
| Triagem | `/suporte/triagem` | O que chegou de fora (Slack, Grok) e ainda não é trabalho. Liga à empresa, escolhe dono e aceita, ou descarta. |
| Detalhe | `/suporte/demandas/:id` | Linha do tempo (criação, mudanças, comentários, bloqueios), campos, saúde da empresa e impedimentos ligados. Botão "Estou bloqueado". |
| Impedimentos | `/suporte/impedimentos` | Problemas da própria MovingPay que travam o suporte: abertos, resolvidos, tempo parado em 30 dias e o que volta sempre (90 dias). |

**Bloqueada (interno)** não é um status: é a demanda ligada a um impedimento que ainda não foi resolvido.
Quando o impedimento é resolvido, a demanda volta sozinha para a coluna dela e ganha um aviso na linha do tempo.

A idade do card fica verde até 1 dia, amarela até 3 e vermelha depois (SLA informal, só visual por enquanto).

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

Migração `0015_suporte`: `demandas`, `demanda_eventos` (linha do tempo), `impedimentos` e `demanda_impedimentos`.

## Próximos passos (fora desta versão)

- Bot do Slack: reações 🎫 e 🚧 chamando os endpoints acima; resumo diário no canal do suporte.
- Grok: mandar pedidos sem resposta do WhatsApp para a Triagem.
- Regra de score "demanda envelhecendo" no `score-engine`.
- Meu dia, Carga do time, Passagem de turno, Aguardando dev, Incidentes, Base de respostas, Indicadores, Regras.
