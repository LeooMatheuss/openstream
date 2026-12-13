#!/usr/bin/env bash
# Restauração do Open Stream em produção (ADR 0031). Rode nesta pasta.
#
#   ./restore.sh verificar [arquivo.dump]
#       Teste de restauração: restaura a cópia (padrão: a mais recente) num banco temporário, confere
#       as tabelas e apaga o banco. Não mexe na instância. Rode todo mês pelo cron.
#   ./restore.sh banco arquivo.dump
#       Substitui o banco da instância pela cópia. A API e o worker param durante a restauração; o
#       banco atual é guardado como openstream_anterior_<data> (apague-o depois de conferir).
#   ./restore.sh midia
#       Copia de volta a mídia do bucket de backup (BACKUP_S3_BUCKET/midia) para o S3 da instância.
#       Não apaga nada no destino.
set -euo pipefail
cd "$(dirname "$0")"
# Criada antes de qualquer contêiner montá-la (o Docker a criaria como root).
mkdir -p backups/postgres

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
fail() {
  printf 'Erro: %s\n' "$*" >&2
  exit 1
}
psql_admin() { docker compose exec -T -e PGOPTIONS=--client-min-messages=warning postgres psql -U openstream -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

latest_dump() { ls -1t backups/postgres/openstream-*.dump 2>/dev/null | head -n 1; }

restore_into() {
  local database=$1 file=$2
  psql_admin -c "CREATE DATABASE $database"
  docker compose exec -T postgres pg_restore -U openstream -d "$database" --no-owner --exit-on-error <"$file"
}

verify() {
  local file=${1:-$(latest_dump)} database=openstream_verificacao
  [[ -n "$file" && -f "$file" ]] || fail "nenhuma cópia encontrada em backups/postgres"
  log "Verificando $file"
  psql_admin -c "DROP DATABASE IF EXISTS $database"
  trap 'psql_admin -c "DROP DATABASE IF EXISTS openstream_verificacao" || true' EXIT
  restore_into "$database" "$file"
  local check
  check=$(docker compose exec -T postgres psql -U openstream -d "$database" -v ON_ERROR_STOP=1 -qAt -c \
    "SELECT (SELECT count(*) FROM kysely_migration) || ' migrations, ' ||
            (SELECT count(*) FROM users) || ' contas, ' ||
            (SELECT count(*) FROM pg_tables WHERE schemaname = 'public') || ' tabelas'")
  log "Restauração verificada: $check"
}

restore_database() {
  local file=${1:-}
  [[ -n "$file" && -f "$file" ]] || fail "informe o arquivo: ./restore.sh banco backups/postgres/openstream-<data>.dump"
  if [[ "${CONFIRMAR:-}" != "sim" ]]; then
    printf 'O banco da instância será substituído por %s. Digite "restaurar" para continuar: ' "$file"
    read -r answer
    [[ "$answer" == "restaurar" ]] || fail "cancelado"
  fi
  local previous
  previous="openstream_anterior_$(date -u +%Y%m%d%H%M%S)"
  log "Parando a API e o worker"
  docker compose stop api worker
  log "Guardando o banco atual como $previous"
  psql_admin -c "ALTER DATABASE openstream RENAME TO $previous"
  if ! restore_into openstream "$file"; then
    log "Falhou: voltando ao banco anterior"
    psql_admin -c "DROP DATABASE IF EXISTS openstream"
    psql_admin -c "ALTER DATABASE $previous RENAME TO openstream"
    docker compose up -d api worker
    fail "restauração não concluída; a instância voltou ao banco anterior"
  fi
  # O migrate roda antes da API: uma cópia antiga recebe as migrations mais novas.
  log "Subindo a instância"
  docker compose up -d --wait api worker
  log "Reconstruindo o índice de busca"
  docker compose run --rm --no-deps api node dist/cli.js search:reindex
  log "Banco restaurado. Depois de conferir, apague o anterior:"
  log "  docker compose exec postgres dropdb -U openstream $previous"
}

restore_media() {
  local backup_bucket media_bucket
  backup_bucket=$(env_get BACKUP_S3_BUCKET)
  media_bucket=$(env_get S3_BUCKET openstream)
  [[ -n "$backup_bucket" ]] || fail "BACKUP_S3_BUCKET vazio no .env"
  log "Mídia: backup:$backup_bucket/midia → origem:$media_bucket"
  docker compose --profile backup run --rm --no-deps rclone copy \
    "backup:$backup_bucket/midia" "origem:$media_bucket" --fast-list --transfers 8 --stats-one-line
  log "Mídia restaurada"
}

case "${1:-}" in
  verificar) verify "${2:-}" ;;
  banco) restore_database "${2:-}" ;;
  midia) restore_media ;;
  *) fail "uso: ./restore.sh verificar [arquivo] | banco <arquivo> | midia" ;;
esac
