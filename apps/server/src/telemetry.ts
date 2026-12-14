/**
 * OpenTelemetry da API e do worker (ADR 0029): rastreamento, métricas e logs via OTLP.
 * Carregado antes da aplicação: `node --import ./dist/telemetry.js dist/main.api.js`.
 * Desligado sem OTEL_EXPORTER_OTLP_ENDPOINT (desenvolvimento e testes não exportam nada).
 *
 * Nada sensível sai daqui: /health e /v1/stream/* (token de reprodução no caminho) não são
 * rastreados, segredos e tokens em parâmetros são mascarados e consultas SQL vão sem valores.
 */
import { register } from 'node:module';

const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();

if (endpoint && process.env.OTEL_SDK_DISABLED !== 'true') {
  // Módulos ESM só podem ser instrumentados com o gancho de carregamento.
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);

  process.env.OTEL_TRACES_EXPORTER ??= 'otlp';
  process.env.OTEL_METRICS_EXPORTER ??= 'otlp';
  process.env.OTEL_LOGS_EXPORTER ??= 'otlp';
  process.env.OTEL_EXPORTER_OTLP_PROTOCOL ??= 'http/protobuf';

  const [{ startNodeSdk }, http, express, pg, ioredis, pino, undici] = await Promise.all([
    import('@opentelemetry/sdk-node'),
    import('@opentelemetry/instrumentation-http'),
    import('@opentelemetry/instrumentation-express'),
    import('@opentelemetry/instrumentation-pg'),
    import('@opentelemetry/instrumentation-ioredis'),
    import('@opentelemetry/instrumentation-pino'),
    import('@opentelemetry/instrumentation-undici'),
  ]);

  const untraced = (url = '') => url.startsWith('/health') || url.startsWith('/v1/stream/');
  const sdk = startNodeSdk({
    logLevel: 'warn',
    resourceAttributes: {
      'service.name': process.env.OTEL_SERVICE_NAME ?? 'openstream',
      'service.namespace': 'openstream',
      'deployment.environment.name': process.env.NODE_ENV ?? 'development',
    },
    instrumentations: [
      new http.HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => untraced(req.url),
        redactedQueryParamsServer: ['secret', 'token', 'password', 'key'],
      }),
      new express.ExpressInstrumentation(),
      // Sem pedido HTTP de origem (laços do worker), consultas não viram rastros soltos.
      new pg.PgInstrumentation({ requireParentSpan: true }),
      new ioredis.IORedisInstrumentation({ requireParentSpan: true }),
      new undici.UndiciInstrumentation(),
      // Os logs do pino ganham trace_id e vão também para o coletor (Loki).
      new pino.PinoInstrumentation(),
    ],
  });

  const stop = () => sdk.shutdown().catch(() => undefined);
  process.once('beforeExit', stop);
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

export {};
