#!/usr/bin/env bash
# Backup do Open Stream em produção (ADR 0031). Rode nesta pasta, com a instância no ar:
#   ./backup.sh
# Pelo cron, todo dia às 3h15 (veja docs/deployment.md):
#   15 3 * * * cd /srv/openstream/infra/production && ./backup.sh >> backups/backup.log 2>&1
#
# 1. Cópia do PostgreSQL (pg_dump, formato custom) em backups/postgres, conferida com pg_restore --list.
# 2. Cópias locais com mais de BACKUP_KEEP_DAYS dias (padrão 14) são apagadas.
# 3. Com BACKUP_S3_BUCKET no .env: as cópias do banco e todo o bucket de mídia vão para o bucket de
#    backup (outro provedor). Arquivos apagados ou trocados na mídia vão para removidos/<data>/.
set -euo pipefail
cd "$(dirname "$0")"
# Criada antes de qualquer contêiner montá-la (o Docker a criaria como root).
mkdir -p backups/postgres

# Lê uma variável do .env sem executá-lo (valores podem ter espaços e caracteres especiais).
env_get() {
  local line
  # Variável do ambiente (cron, CI) tem precedência sobre o .env, como no docker compose.
  if [[ -n "${!1:-}" ]]; then
    printf '%s' "${!1}"
    return
  fi
  line=$(grep -E "^$1=" .env 2>/dev/null | tail -n 1) || true
  line=${line#*=}
  line=${line%\"}
  line=${line#\"}
  printf '%s' "${line:-${2:-}}"
}

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }

keep_days=$(env_get BACKUP_KEEP_DAYS 14)
backup_bucket=$(env_get BACKUP_S3_BUCKET)
media_bucket=$(env_get S3_BUCKET openstream)
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dir=backups/postgres
file="$dir/openstream-$stamp.dump"


chmod 700 backups "$dir"

log "PostgreSQL: gerando $file"
docker compose exec -T postgres pg_dump -U openstream -d openstream --format=custom --compress=6 \
  >"$file.parcial"
# Um arquivo truncado ou corrompido não passa pela leitura do índice.
docker compose exec -T postgres pg_restore --list <"$file.parcial" >/dev/null
mv "$file.parcial" "$file"
chmod 600 "$file"
log "PostgreSQL: ok ($(du -h "$file" | cut -f1))"

find "$dir" -name 'openstream-*.dump' -mtime +"$keep_days" -print -delete | sed 's/^/apagado: /'

if [[ -z "$backup_bucket" ]]; then
  log "BACKUP_S3_BUCKET vazio: cópia só neste servidor. Configure um bucket em outro provedor."
  exit 0
fi

rclone() { docker compose --profile backup run --rm --no-deps rclone "$@"; }

log "Enviando as cópias do banco para backup:$backup_bucket/postgres"
rclone copy /backups/postgres "backup:$backup_bucket/postgres" --include 'openstream-*.dump'
rclone delete "backup:$backup_bucket/postgres" --min-age "${keep_days}d"

log "Mídia: origem:$media_bucket → backup:$backup_bucket/midia"
rclone sync "origem:$media_bucket" "backup:$backup_bucket/midia" \
  --backup-dir "backup:$backup_bucket/removidos/$stamp" --fast-list --transfers 8 --stats-one-line
log "Backup concluído"
