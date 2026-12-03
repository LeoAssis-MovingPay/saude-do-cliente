#!/usr/bin/env bash
# Backup do banco do painel (pg_dump formato custom). Guarda 14 dias.
#   sudo /opt/saude-clientes/infra/servidor/backup.sh
# Restaurar: ver docs/servidor.md, seção "Restaurar um backup".
set -Eeuo pipefail

DIR="${SAUDE_DIR:-/opt/saude-clientes}"
DESTINO="${SAUDE_BACKUPS:-/var/backups/saude-clientes}"
DIAS="${SAUDE_BACKUP_DIAS:-14}"
COMPOSE=(docker compose -f docker-compose.yml -f infra/servidor/docker-compose.servidor.yml)

cd "$DIR"
mkdir -p "$DESTINO"
chmod 700 "$DESTINO"

arquivo="$DESTINO/saude-$(date +%Y%m%d-%H%M%S).dump"
"${COMPOSE[@]}" exec -T postgres pg_dump -U saude -Fc saude >"$arquivo.parcial"
mv "$arquivo.parcial" "$arquivo"
echo "backup: $arquivo ($(du -h "$arquivo" | cut -f1))"

find "$DESTINO" -name 'saude-*.dump' -mtime +"$DIAS" -delete
find "$DESTINO" -name '*.parcial' -mmin +60 -delete
