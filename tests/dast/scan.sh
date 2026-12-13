#!/usr/bin/env bash
# Scan DAST com o OWASP ZAP (ADR 0028) contra o site, o painel e a API já em execução:
#   pnpm build && (suba api, web e admin como no README) && pnpm dast
# Site e painel: scan passivo (baseline) com spider. API: scan ativo guiado pelo OpenAPI.
# Falha com qualquer alerta FAIL; avisos ficam no relatório. Regras ajustadas em zap-rules.tsv.
# Só para ambientes de teste: o scan ativo envia milhares de requisições maliciosas à API.
set -euo pipefail
cd "$(dirname "$0")"

zap_image=${ZAP_IMAGE:-ghcr.io/zaproxy/zaproxy:stable}
web=${WEB_URL:-http://localhost:3000}
admin=${ADMIN_URL:-http://localhost:3001}
api=${API_URL:-http://localhost:4000}
out=${DAST_OUT:-$PWD/report}

mkdir -p "$out"
cp zap-rules.tsv ../../packages/api-client/openapi.json "$out/"
# O ZAP roda com o usuário zap (uid 1000) e grava os relatórios nesta pasta.
chmod 777 "$out"

zap() { docker run --rm --network host -v "$out:/zap/wrk:rw" "$zap_image" "$@"; }

status=0
zap zap-baseline.py -t "$web" -c zap-rules.tsv -I -m 2 -r web.html -J web.json || status=1
zap zap-baseline.py -t "$admin/entrar" -c zap-rules.tsv -I -m 1 -r admin.html -J admin.json || status=1
zap zap-api-scan.py -t openapi.json -f openapi -O "$api" -c zap-rules.tsv -I -r api.html -J api.json \
  || status=1

echo "Relatórios em $out"
exit "$status"
