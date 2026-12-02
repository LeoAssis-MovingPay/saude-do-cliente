# Subir com Docker Desktop (Windows)

Primeira vez, do zero. Comandos no **PowerShell**, dentro da pasta do projeto.

## 0. Antes de começar

- Docker Desktop instalado e **aberto** (ícone da baleia "Engine running"). No Windows ele usa o WSL 2; se pedir para
  instalar/atualizar o WSL, aceite e reinicie.
- Portas livres: 5432 (Postgres), 3000 (API) e 8080 (painel). Se já tiver um Postgres local na 5432, pare-o ou troque
  a porta em `docker-compose.yml` (`"5433:5432"`).

## 1. Abrir a pasta

```powershell
cd $HOME\Projects\saude-clientes
```

## 2. Criar o .env

```powershell
Copy-Item .env.example .env
```

## 3. Construir as imagens (5 a 10 min na primeira vez)

```powershell
docker compose build
```

## 4. Gerar os tokens

Um para o Grok e um para o painel. Cada comando mostra o TOKEN (uma vez só) e a linha JSON para o `.env`.

```powershell
docker compose run --rm --no-deps api node dist/scripts/token-novo.js grok ingest:write,sugestoes:write,saude:read,acoes:write,cadastro:write,painel:read
docker compose run --rm --no-deps api node dist/scripts/token-novo.js painel painel:read,painel:write,saude:read
```

Guarde os dois TOKENs num lugar seguro (o do Grok vai para a configuração do Grok).

## 5. Preencher o .env

```powershell
notepad .env
```

- `API_TOKENS`: as duas linhas JSON, entre colchetes, separadas por vírgula, tudo entre aspas simples:
  `API_TOKENS='[{"nome":"grok",...},{"nome":"painel",...}]'`
- O painel não usa mais token: entra com conta e senha. Depois de subir, crie o primeiro admin:
  `docker compose run --rm api node dist/scripts/criar-conta.js --email voce@movingpay.com.br --nome "Seu Nome" --admin`
- `POSTGRES_PASSWORD`: troque por uma senha sua.
- `SEED_DEMO=1` se quiser dados de exemplo para testar (volte para 0 depois).

## 6. Subir

```powershell
docker compose up -d
docker compose ps
```

O `migrate` deve aparecer como `Exited (0)`: ele cria as tabelas e termina. Os outros ficam `running`.

## 7. Conferir

- Painel: http://localhost:8080
- API: http://localhost:3000/api/v1/saude-do-servico → `{"ok":true}`
- Logs: `docker compose logs -f api worker`

Teste como o Grok faria:

```powershell
$h = @{ Authorization = "Bearer COLE_O_TOKEN_DO_GROK" }
Invoke-RestMethod "http://localhost:3000/api/v1/motivos" -Headers $h
Invoke-RestMethod "http://localhost:3000/api/v1/saude/lookup?telefone=%2B5511999990001" -Headers $h
```

## Dia a dia

| Quero… | Comando |
| --- | --- |
| Parar (mantém os dados) | `docker compose down` |
| Subir de novo | `docker compose up -d` |
| Atualizar depois de mudar código | `docker compose up -d --build` |
| Aplicar mudança no `.env` | `docker compose up -d` (recria só o que mudou) |
| Ver logs | `docker compose logs -f api worker` |
| Apagar tudo, inclusive o banco | `docker compose down -v` |

## Problemas comuns

- **`env file ... .env not found`**: faltou o passo 2.
- **Painel só mostra a tela de login e ninguém tem conta**: crie o primeiro admin com `criar-conta.js` (acima).
- **`port is already allocated`**: algo já usa a porta; troque o lado esquerdo do mapeamento no `docker-compose.yml`.
- **`migrate` com `Exited (1)`**: `docker compose logs migrate` mostra o motivo (geralmente senha do banco mudada
  depois que o volume já existia; nesse caso `docker compose down -v` e suba de novo).

## O Grok precisa alcançar a API

`localhost:3000` só existe na sua máquina. Se o Grok roda em outro lugar, ele precisa do IP da sua máquina na rede
(`ipconfig`) ou, de preferência, da API num servidor da empresa. Para servidor, o mesmo `docker compose up -d`
funciona em qualquer Linux com Docker.

## Carga inicial do cadastro

Depois de atualizar o código (`docker compose up -d --build`), o banco ganha a migração `0002_cadastro` sozinho.

**Empresas (pela tela):** painel → Cadastro → Importar planilha → Empresas → escolha o CSV → Simular → Gravar.

**Ou pelo terminal**, com o CSV na pasta do projeto:

```powershell
docker compose run --rm -v ${PWD}:/dados api node dist/scripts/importar-csv.js empresas /dados/empresas.csv
docker compose run --rm -v ${PWD}:/dados api node dist/scripts/importar-csv.js empresas /dados/empresas.csv --gravar
```

O primeiro comando só simula; o segundo grava. Importar de novo atualiza pelo `customers_id`, sem duplicar.
O mesmo vale para `usuarios` (CSV com `nome;email;celular;customers_id;situacao`).

**Grok:** para ele cadastrar usuários e sincronizar contatos e grupos do Chatwoot, o token dele precisa do escopo
`cadastro:write`. Não precisa gerar outro token: no `.env`, acrescente `"cadastro:write"` na lista `escopos` da entrada
`"nome":"grok"` e rode `docker compose up -d`.
