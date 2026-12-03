# Subir no servidor (com atualização automática pelo GitHub)

Passo a passo para tirar o painel do DEV06 e colocar num servidor Linux da MovingPay. Depois disso, todo push na
`main` entra no ar sozinho em até 5 minutos, **só se passar nos testes**.

Siga na ordem. Comandos do servidor como `root` (ou com `sudo`). Comandos do DEV06 no PowerShell, na pasta do projeto.

---

## 1. Conferir o servidor

```bash
docker --version            # qualquer versão recente
docker compose version      # precisa ser 2.24 ou mais novo
git --version
curl -sI https://github.com | head -1    # o servidor precisa alcançar o GitHub
free -h && df -h /                       # 2 GB de RAM e ~10 GB livres bastam
```

Sem Docker: `curl -fsSL https://get.docker.com | sh` (Ubuntu/Debian).

Peça ao TI:

- um **IP fixo** para o servidor;
- liberar a porta **8080** do servidor **só para o nginx da empresa** (ninguém mais precisa dela).

## 2. Dar ao servidor acesso de leitura ao repositório (deploy key)

O repositório é privado, então o servidor precisa de uma chave própria, **só de leitura**:

```bash
ssh-keygen -t ed25519 -N "" -C "saude-servidor" -f /root/.ssh/saude_deploy
cat /root/.ssh/saude_deploy.pub
```

No GitHub: repositório `saude-do-cliente` → **Settings → Deploy keys → Add deploy key**. Cole a chave, título
`servidor`, **deixe "Allow write access" desmarcado**.

```bash
cat >> /root/.ssh/config <<'EOF'
Host github-saude
  HostName github.com
  User git
  IdentityFile /root/.ssh/saude_deploy
  IdentitiesOnly yes
EOF
ssh -T github-saude    # deve responder "successfully authenticated"
```

> Se a rede bloquear SSH (porta 22) para fora, use `Hostname ssh.github.com` e `Port 443` no bloco acima.

## 3. Clonar

```bash
git clone github-saude:LeoAssis-MovingPay/saude-do-cliente.git /opt/saude-clientes
cd /opt/saude-clientes
chmod +x infra/servidor/*.sh
```

## 4. Criar o `.env` do servidor

Copie o `.env` do DEV06 para o servidor (WinSCP, `scp`, o que for mais fácil) em `/opt/saude-clientes/.env` e
ajuste **só estas linhas**:

```ini
SEED_DEMO=0                                  # senão as empresas demo voltam a cada atualização
POSTGRES_PASSWORD=<senha nova e forte>       # o banco do servidor nasce agora, dá para trocar
PAINEL_URL=https://saude.movingpay.corp      # endereço que as pessoas usam (vai nos e-mails)
COOKIE_SEGURO=true                           # só se o saude.movingpay.corp for HTTPS; se for http, deixe false
SMTP_PASSWORD=<senha do WorkMail>
SYNC_ATIVO=false                             # continua desligado até o OK do Igor
```

Os tokens (`API_TOKENS`) ficam iguais: o Grok continua com o mesmo token.

```bash
chmod 600 .env
```

> `.env` nunca vai para o Git. O servidor nunca deve ser editado à mão fora dele; qualquer mudança de código vai
> pelo GitHub.

## 5. Primeiro build e testes no servidor

```bash
cd /opt/saude-clientes
docker build --target verifica .     # lint + tipos + testes (5 a 10 min na primeira vez)
C="docker compose -f docker-compose.yml -f infra/servidor/docker-compose.servidor.yml"
$C build
$C up -d postgres redis
```

Ainda **não** suba api/worker/web: primeiro o banco do DEV06 entra.

## 6. Levar o banco do DEV06 para o servidor

**6.1. No DEV06, congele o painel** (para não chegar nada novo durante a cópia):

```powershell
docker compose stop api worker web
```

**6.2. Gere o dump dentro do container e copie para fora** (não use `>` no PowerShell, ele estraga arquivo
binário):

```powershell
docker compose exec postgres pg_dump -U saude -Fc -f /tmp/saude.dump saude
docker compose cp postgres:/tmp/saude.dump .\saude.dump
```

**6.3. Mande o `saude.dump` para o servidor** em `/opt/saude-clientes/saude.dump` (WinSCP ou
`scp .\saude.dump root@IP_DO_SERVIDOR:/opt/saude-clientes/`).

**6.4. No servidor, restaure:**

```bash
cd /opt/saude-clientes
C="docker compose -f docker-compose.yml -f infra/servidor/docker-compose.servidor.yml"
$C cp saude.dump postgres:/tmp/saude.dump
$C exec postgres pg_restore -U saude -d saude --clean --if-exists --no-owner /tmp/saude.dump
$C exec postgres psql -U saude -d saude -c "select count(*) as empresas from empresas;"
rm saude.dump
```

O número de empresas tem que bater com o do DEV06. O `saude.dump` tem dados de cliente: apague as cópias do DEV06
e do servidor depois (o `*.dump` já está fora do Git).

## 7. Subir tudo e testar pelo IP

```bash
$C up -d
$C ps                                   # todos "Up"; migrate "Exited (0)"
curl -s http://127.0.0.1:8080/api/v1/auth/config
```

Abra `http://IP_DO_SERVIDOR:8080` de outra máquina e faça login com a sua conta (as contas vieram junto com o banco).

## 8. Apontar o nginx da empresa para o servidor

No nginx que serve `saude.movingpay.corp`, troque o upstream de `30.0.10.201:18080` para o servidor:

```nginx
upstream painel_saude {
  server IP_DO_SERVIDOR:8080;
  keepalive 8;
}
```

```bash
nginx -t && systemctl reload nginx
```

Teste `https://saude.movingpay.corp`, inclusive **Esqueci minha senha** (confere o SMTP e o `PAINEL_URL`).

**Avise o Grok** que a API agora é `https://saude.movingpay.corp/api/v1/...` (no servidor, a porta 3000 não fica
aberta; tudo passa pelo painel). O token é o mesmo.

## 9. Ligar a atualização automática e o backup

```bash
cp /opt/saude-clientes/infra/servidor/saude-*.service /opt/saude-clientes/infra/servidor/saude-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now saude-atualizar.timer saude-backup.timer
systemctl list-timers 'saude-*'
/opt/saude-clientes/infra/servidor/backup.sh       # primeiro backup na hora, para conferir
ls -lh /var/backups/saude-clientes/
```

Como funciona a cada 5 minutos (`infra/servidor/atualizar.sh`):

1. `git fetch` da `main`. Sem commit novo, não faz nada.
2. Testa o commit novo (lint, tipos, testes) **sem mexer no que está no ar**. Falhou → continua a versão atual e
   não tenta esse commit de novo até o próximo push.
3. Backup do banco.
4. Sobe as imagens novas; as migrações rodam sozinhas.
5. Confere se o painel responde. Não respondeu → volta para o commit anterior.

Backup: todo dia às 02:30 em `/var/backups/saude-clientes/`, guarda 14 dias (além de um antes de cada atualização).

## 10. Testar a atualização de ponta a ponta

Faça um commit pequeno na `main` (por exemplo, um texto na tela Sobre), dê push e acompanhe:

```bash
journalctl -u saude-atualizar -f
```

Em até 5 minutos deve aparecer `ok: painel no ar com <commit>`. Para não esperar:
`systemctl start saude-atualizar`.

## 11. Desligar o DEV06

Só depois de uns dias com o servidor funcionando:

```powershell
docker compose down          # SEM -v: o volume do banco fica como cópia de segurança
netsh interface portproxy delete v4tov4 listenport=18080 listenaddress=0.0.0.0
```

(O comando do portproxy depende de como ele foi criado; `netsh interface portproxy show all` mostra.)

Daqui em diante o DEV06 é só para desenvolver: rode lá com `SEED_DEMO=1` se quiser dados de exemplo, sem medo de
afetar o servidor.

---

## Dia a dia

| Quero… | Comando (no servidor, em `/opt/saude-clientes`) |
|---|---|
| Ver o que está no ar | `cat /var/lib/saude-clientes/no-ar` e `git log -1 --oneline` |
| Ver as últimas atualizações | `journalctl -u saude-atualizar --since today` |
| Atualizar agora | `systemctl start saude-atualizar` |
| Reconstruir sem commit novo (depois de mudar o `.env`) | `infra/servidor/atualizar.sh --forcar` |
| Logs da API | `$C logs -f --tail 100 api` |
| Pausar as atualizações | `systemctl stop saude-atualizar.timer` (volta com `start`) |
| Voltar uma versão | `git revert` do commit no GitHub e push (o servidor segue sozinho) |

(`$C` = `docker compose -f docker-compose.yml -f infra/servidor/docker-compose.servidor.yml`)

### Restaurar um backup

```bash
systemctl stop saude-atualizar.timer
$C stop api worker web
$C cp /var/backups/saude-clientes/saude-AAAAMMDD-HHMMSS.dump postgres:/tmp/r.dump
$C exec postgres pg_restore -U saude -d saude --clean --if-exists --no-owner /tmp/r.dump
$C up -d
systemctl start saude-atualizar.timer
```

### Se uma atualização falhar

O `journalctl -u saude-atualizar` mostra o motivo. Teste quebrado: corrija e dê push, o servidor tenta o commit
novo. Painel não subiu: ele já voltou sozinho para a versão anterior; veja `$C logs api`. Migração de banco não é
desfeita na volta; se a migração foi o problema, restaure o backup feito logo antes da atualização (o mais recente
em `/var/backups/saude-clientes/`).
