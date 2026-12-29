# Rotina `demandas` do grok-servidor

Lê o WhatsApp (Chatwoot) e alimenta o modo Suporte: **Sem resposta** (sem IA) e **Triagem** (com o Grok).
Segue o padrão das outras rotinas: script coleta → Grok só lê `entrada/` e escreve `saida/` → script valida e envia.
O Grok só é chamado quando existe pedido de cliente parado.

**Intervalo, horário, espera, equipe e critérios ficam na tela Suporte > Regras.** O cron bate a cada 5 min e o script
pergunta ao painel se é hora de rodar.

| Arquivo | Destino |
| --- | --- |
| `run-demandas.sh`, `demandas.py`, `mascarar.py` | `/opt/grok-servidor/scripts/` |
| `demandas.md` | `/opt/grok-servidor/prompts/` |

## Instalar (depois que a branch estiver na main e o servidor atualizar)

1. **Dar permissão ao token.** No `.env` do painel, acrescente `"suporte:write"` aos `escopos` do token `grok-servidor` em
   `API_TOKENS` (ele já precisa ter `ingest:write`, para os logs) e aplique com `bash infra/servidor/atualizar.sh --forcar`.
2. **Copiar os arquivos** (como root):

   ```bash
   cd /home/administrador/docker/saude-do-cliente/infra/grok-servidor
   install -m 755 -o root -g grokbot run-demandas.sh demandas.py mascarar.py /opt/grok-servidor/scripts/
   install -m 640 -o root -g grokbot demandas.md /opt/grok-servidor/prompts/
   install -d -m 750 -o grokbot -g grokbot /opt/grok-servidor/estado
   ```
3. **Liberar o arquivo no `agente/AGENTS.md`:** `saida/demandas.json (só na rotina demandas)`.
4. **Testar**, do mais seguro para o completo:

   ```bash
   sudo -u grokbot /opt/grok-servidor/scripts/run-demandas.sh --simular   # não grava nada no painel
   sudo -u grokbot /opt/grok-servidor/scripts/run-demandas.sh --agora --sem-ia    # só a tela "Sem resposta"
   sudo -u grokbot /opt/grok-servidor/scripts/run-demandas.sh --agora     # tudo, sem esperar o intervalo
   ```
5. **Agendar** no `/opt/grok-servidor/crontab.txt` e reinstalar o crontab do `grokbot`:

   ```
   */5 * * * *  /opt/grok-servidor/scripts/run-demandas.sh >/dev/null 2>&1
   ```

## Variáveis do `.env` do grok-servidor

O script aceita mais de um nome para o que já existe. Se faltar, ele diz qual.

| O quê | Nomes aceitos |
| --- | --- |
| Chatwoot | `CHATWOOT_URL` ou `CHATWOOT_BASE_URL` |
| Token do Chatwoot | `CHATWOOT_TOKEN`, `CHATWOOT_API_TOKEN`, `CHATWOOT_ACCESS_TOKEN` ou `CHATWOOT_API_ACCESS_TOKEN` |
| Conta (padrão 1) e inbox (vazio = todas) | `CHATWOOT_ACCOUNT_ID` · `CHATWOOT_INBOX_ID` |
| Painel | `PAINEL_URL`, `PAINEL_API_PREFIXO` e `PAINEL_TOKEN` (ou `PAINEL_API_TOKEN`, `PAINEL_TOKEN_GROK`) |
| Ajustes opcionais | `DEMANDAS_JANELA_H=48` · `GROK_MAX_TURNOS_DEMANDAS=8` · `GROK_TIMEOUT_DEMANDAS_S=420` |

## Garantias

- No Chatwoot só faz leitura (GET).
- Tudo que ele cria cai na Triagem; nada vai para a Fila ou para o Jira sozinho.
- Autor, trechos e link vêm da leitura do Chatwoot, não do texto do Grok.
- Cartão, CPF, senha, CVV e tokens são mascarados duas vezes: no `demandas.py`, ao ler cada mensagem, e no
  `mascarar.py`, que passa por todos os textos do JSON antes de ele ir para o Grok. Se a máscara falhar ou não
  estiver instalada, a rodada para e nada vai para o Grok (erro em Suporte > Logs).
- Repetir não duplica. Se o Grok falhar, tenta 3 vezes e depois espera mensagem nova.
- Quem está em Regras > Quem é do time (ou em `SUPORTE_TELEFONES`) conta como suporte, mesmo respondendo pelo grupo.

O que a rotina fez e os erros dela aparecem em **Suporte > Logs** (origem `grok.demandas`), separados dos logs da Saúde.

Testes: `python3 -m unittest infra/grok-servidor/test_demandas.py`

---

# Rotina `encerrar` do grok-servidor

Relê o que está parado em **Sem resposta** e nas demandas do WhatsApp e encerra o que já acabou. Separada da `demandas`:
outro script, estado e log (`grok.encerrar`). O óbvio sai sem IA; o resto vai ao Grok em lotes de 10, até 60 conversas por
rodada, e só volta a ele quando chega mensagem nova. Intervalo e o que fazer com demandas: Suporte > Regras > Encerramento.

Só instale depois que o painel estiver com a migração `0023`.

## Instalar (como root)

```bash
cd /home/administrador/docker/saude-do-cliente/infra/grok-servidor
install -m 755 -o root -g grokbot run-encerrar.sh encerrar.py demandas.py mascarar.py /opt/grok-servidor/scripts/
install -m 640 -o root -g grokbot encerrar.md /opt/grok-servidor/prompts/
```

Libere no `agente/AGENTS.md`: `saida/encerrar.json (só na rotina encerrar)`. Usa o mesmo `.env` da `demandas`.

## Testar e agendar

```bash
sudo -u grokbot /opt/grok-servidor/scripts/run-encerrar.sh --simular          # mostra o que sairia; não muda nada
sudo -u grokbot /opt/grok-servidor/scripts/run-encerrar.sh --agora --sem-ia   # só o óbvio
sudo -u grokbot /opt/grok-servidor/scripts/run-encerrar.sh --agora            # tudo
```

No `/opt/grok-servidor/crontab.txt` (o script pergunta ao painel se é hora):

```
*/15 * * * *  /opt/grok-servidor/scripts/run-encerrar.sh >/dev/null 2>&1
```

Opcionais no `.env`: `GROK_MAX_TURNOS_ENCERRAR=8`, `GROK_TIMEOUT_ENCERRAR_S=420`.

---

# Rotina `uso` do grok-servidor

Lê transações e parcelas (MySQL, réplica) e URs (MongoDB `registradora`) e manda ao painel só contagens por cliente e
dia. Não usa IA e não grava nada nos bancos. Roda uma vez por dia, antes do recálculo das 08:00.

Da registradora também vão, só em contagem: URs por bandeira e motivo em cada dia, e quantas lojas cada motivo atinge. O
documento da loja é usado para contar dentro do MongoDB e não sai de lá. A página de URs da empresa dá a consulta pronta
para ver quais são. Na primeira rodada depois desta versão, a rotina relê 21 dias de envios.

## O que precisa existir

| O quê | Para quê |
| --- | --- |
| Usuário do MongoDB com leitura só em `registradora.Receivables` e `registradora.Transmission` | URs, envios e credencial |
| Usuário do MySQL só de leitura (réplica), de preferência conta de serviço | `transactions`, `payables` e `merchants` |
| O servidor alcançar os dois bancos (rede/liberação de IP) | |
| Token do painel com `ingest:write` | já existe no `grok-servidor` |

No `.env` do grok-servidor: `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASS` (e `MYSQL_DB`, padrão `ebdb`) e
`MONGO_URI`. Valor com caractere especial vai entre aspas simples.

## Instalar (como root)

```bash
apt-get install -y python3-venv
python3 -m venv /opt/grok-servidor/venv-uso
/opt/grok-servidor/venv-uso/bin/pip install mysql-connector-python pymongo
cd /home/administrador/docker/saude-do-cliente/infra/grok-servidor
install -m 755 -o root -g grokbot run-uso.sh uso.py /opt/grok-servidor/scripts/
install -d -m 750 -o grokbot -g grokbot /opt/grok-servidor/estado
```

## Testar, do mais seguro para o completo

```bash
sudo -u grokbot /opt/grok-servidor/scripts/run-uso.sh --testar    # abre os bancos e lê um dia; não grava nada
sudo -u grokbot /opt/grok-servidor/scripts/run-uso.sh --simular   # lê tudo e mostra; não manda ao painel
sudo -u grokbot /opt/grok-servidor/scripts/run-uso.sh             # lê e manda
```

A primeira rodada lê 4 meses de transações e 21 dias de parcelas, um dia por consulta, e pode passar de meia hora. O que
o `--simular` lê já fica guardado para a rodada de verdade. Se parar, a próxima continua de onde estava.

## Agendar

No `/opt/grok-servidor/crontab.txt`, e reinstalar o crontab do `grokbot`:

```
40 7 * * 1-6  /opt/grok-servidor/scripts/run-uso.sh >/dev/null 2>&1
*/15 * * * *  /opt/grok-servidor/scripts/run-uso.sh --conexoes >/dev/null 2>&1
*/5 * * * *   /opt/grok-servidor/scripts/run-uso.sh --pedidos >/dev/null 2>&1
```

A terceira roda o que alguém pediu nos botões de **Logs > Atualizar dados**; sem pedido, sai na hora.

A rotina também soma o TPV dos meses fechados (`transactions.amount`, aprovadas). Se vier mais de 5% diferente do que o painel
já tem, ele recusa e avisa em Logs. Para aceitar a troca: `run-uso.sh --aceitar-tpv`.

A segunda linha só confere se o MySQL e o MongoDB respondem e alimenta os cartões da tela **Logs**.

Se um banco falhar, a rotina manda o que o outro trouxe e avisa em **Saúde > Logs** (origem `grok.uso`).
Testes: `python3 -m unittest infra/grok-servidor/test_uso.py`
