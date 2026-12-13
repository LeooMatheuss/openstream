# ADR 0029 — Observabilidade com OpenTelemetry

- Estado: aceito (2026-12-13)

## Contexto

API e worker só escreviam logs JSON na saída padrão. Em produção é preciso seguir uma requisição da API
ao banco, ao Valkey e aos serviços externos, ver métricas de latência e buscar logs sem acesso ao servidor.

## Decisão

- **OpenTelemetry SDK para Node**, carregado antes da aplicação (`node --import ./dist/telemetry.js`),
  com instrumentação de HTTP, Express, PostgreSQL, ioredis, undici e pino. Rastros, métricas e logs
  saem por **OTLP/HTTP**; os logs do pino levam o `trace_id`. Sem `OTEL_EXPORTER_OTLP_ENDPOINT`, nada é
  carregado (desenvolvimento e testes ficam iguais).
- **Nada sensível sai**: `/health` e `/v1/stream/*` (token no caminho) não são rastreados; segredo do
  gancho do MediaMTX e tokens de reprodução são mascarados também nos logs (`redactUrl`); consultas SQL
  vão sem valores.
- Pilha de referência **`grafana/otel-lgtm`** (Grafana, Loki, Tempo e Prometheus num contêiner), no dev
  (`--profile observability`) e como perfil opcional em produção, com o Grafana só em `127.0.0.1`.
  Qualquer backend OTLP serve no lugar dela.

## Alternativas

- **Prometheus com `/metrics` e Promtail para logs**: dois caminhos e sem rastros.
- **Serviço SaaS de APM proprietário**: dependência externa e dados de uso fora da instância.
- **Loki + Tempo + Prometheus em contêineres separados**: mais configuração; o otel-lgtm basta para uma
  instância e pode ser trocado por um coletor dedicado quando crescer.

## Consequências

Nove pacotes `@opentelemetry/*` no servidor, carregados só quando a telemetria está ligada. A instância
decide para onde vão os dados; nenhum dado pessoal identificável é enviado além do que já está nos logs.
