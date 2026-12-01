# Entrada de clientes

Rota única por onde chegam empresas, grupos e usuários novos ou alterados, venham do Grok (Chatwoot),
de planilha ou de outro sistema. O que não consegue entrar sozinho vira **pendência** e aparece na tela
**Entrada de clientes** (menu Entrada de dados), onde se resolve um por um ou em lote.

As rotas antigas (`/cadastro/usuarios/lote`, `/cadastro/chatwoot/contatos`, `/cadastro/chatwoot/grupos`)
continuam funcionando até o Grok migrar.

## `POST /api/v1/cadastro/entrada` (escopo `cadastro:write`)

```json
{
  "origem": "chatwoot",
  "simular": true,
  "registros": [
    { "tipo": "empresa", "ref": "customer:135", "nome": "Alfa Pay", "cnpj": null, "situacao": 1 },
    { "tipo": "grupo", "ref": "jid:120363111@g.us", "nome": "Alfa | Suporte",
      "chatwoot_conversation_id": 99812, "empresa_ref": "customer:135" },
    { "tipo": "usuario", "ref": "tel:+5511999990001", "nome": "Marcos", "telefone": "+5511999990001",
      "email": null, "area": "Financeiro", "chatwoot_contact_id": 4411,
      "empresa_ref": "customer:135", "empresa_pista": null, "grupos": ["120363111@g.us"],
      "situacao": 1, "interno": false }
  ]
}
```

- Até **500 registros** por chamada. `simular` é `true` por padrão: responde o que aconteceria, inclusive as pendências, sem gravar.
- Ordem de processamento: empresas, depois grupos, depois usuários. Um lote pode trazer a empresa nova e as pessoas dela.
- Reenviar o mesmo registro é seguro: quem já existe sai como `sem_mudanca` e a pendência não duplica.

### Refs

| Tipo | Ref | Observação |
|---|---|---|
| empresa | `customer:<customers_id>` | chave do sistema da MovingPay |
| grupo | `jid:<...@g.us>` | |
| usuário | `tel:+55...` (preferida), `planilha:<id>`, `chatwoot:<contact_id>` | `chatwoot:` só para contatos `@lid`, sem telefone |

### Como cada usuário acha a empresa

1. Se o telefone (ou o contato do Chatwoot) já está cadastrado, fica na empresa onde está.
   Se o envio disser outra empresa, **não mexe** no cadastro e abre `telefone_em_outra_empresa`.
2. `empresa_ref`.
3. Os `grupos` dele, se todos forem da mesma empresa.
4. Nada disso: abre `empresa_nao_encontrada` com o registro guardado. `empresa_pista` vira só sugestão na tela.

Telefones passam pela mesma normalização do resto do painel (E.164, 9º dígito, zeros à esquerda;
número com 55 que não tenha 12 ou 13 dígitos é inválido). `situacao` 0/"0"/"inativo" desativa; ausente não mexe.
`interno: true` marca gente da MovingPay: aparece no painel mas não pesa na saúde da empresa.

### Resposta

```json
{
  "simulado": false,
  "origem": "chatwoot",
  "aceitos": [{ "ref": "tel:+5511999990001", "tipo": "usuario", "acao": "criado", "id": "usr_..." }],
  "pendencias": [{ "ref": "tel:+5511988880002", "tipo": "usuario", "motivo": "empresa_nao_encontrada",
                   "detalhe": "veio sem empresa_ref e sem grupo com empresa",
                   "registro_entrou": false, "pendencia_id": "pen_..." }],
  "erros": [{ "indice": 7, "ref": "x:1", "erro": "ref: ref de usuário: tel:+55..., planilha:<id> ou chatwoot:<id>" }],
  "totais": { "criados": 1, "atualizados": 0, "sem_mudanca": 0, "pendencias": 1, "erros": 1 }
}
```

`erros` são registros com formato errado (nem viram pendência). Em simulação, `id` de registro novo e `pendencia_id` vêm `null`.

## Motivos de pendência

| Motivo | Quando | Registro entra? | Como resolver na tela |
|---|---|---|---|
| `empresa_nao_encontrada` | usuário ou grupo sem empresa | grupo sim (sem empresa), usuário não | escolher a empresa (sozinho ou em lote) |
| `telefone_em_outra_empresa` | telefone já é de usuário de outra empresa | não mexe no existente | mover para a nova ou manter |
| `telefone_invalido` | número que não dá para entender | sim, sem telefone | editar o usuário |
| `sem_nome` | sem nome ou nome igual ao número | sim, com nome provisório | editar o usuário |
| `telefone_duplicado` | mesmo celular com e sem o 9º dígito (varredura do banco) | já estão no banco | mesclar (mesmo nome) ou editar |

Uma pendência é única por `ref` + `motivo`. Quando o próprio envio resolve o problema (o usuário volta com
`empresa_ref`, por exemplo), ela fecha sozinha. Ignorada continua ignorada se o registro voltar.

## Rotas da tela

- `GET /api/v1/cadastro/pendencias?status=aberta&motivo=&tipo=&busca=&pagina=1&limite=50` (`painel:read`)
- `POST /api/v1/cadastro/pendencias/resolver` (`painel:write`):
  `{ "ids": ["pen_..."], "acao": "definir_empresa" | "manter" | "mesclar" | "resolvida" | "ignorar" | "reabrir", "empresa_id": "emp_..." }`
- `POST /api/v1/cadastro/pendencias/varrer` (`painel:write`): procura no banco grupos sem empresa e
  telefones duplicados, e fecha o que já foi corrigido por fora. A tela roda ao abrir.
