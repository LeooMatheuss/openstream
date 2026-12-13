import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { LoggerModule } from 'nestjs-pino';
import type { AppConfig } from './config/config.js';

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
const SENSITIVE_QUERY = /^(secret|token|password|key|signature)$/i;

/**
 * Tira credenciais de uma URL antes de ir para o log: valores de parâmetros sensíveis (o segredo
 * do gancho do MediaMTX) e o token de reprodução que vai no caminho de /v1/stream/.
 */
export function redactUrl(url: string | undefined): string | undefined {
  if (!url) return url;
  const [path, query] = url.split('?', 2) as [string, string | undefined];
  const safePath = path.replace(/^\/v1\/stream\/[^/]+/, '/v1/stream/[redacted]');
  if (query === undefined) return safePath;
  const params = query
    .split('&')
    .map((pair) => {
      const [name] = pair.split('=', 1);
      return name && SENSITIVE_QUERY.test(decodeURIComponent(name)) ? `${name}=[redacted]` : pair;
    })
    .join('&');
  return `${safePath}?${params}`;
}

export function loggerModule(config: AppConfig) {
  return LoggerModule.forRoot({
    pinoHttp: {
      level: config.LOG_LEVEL,
      // Aceita o id de um proxy confiável (formato restrito) ou gera um novo.
      genReqId: (req: IncomingMessage) => {
        const incoming = req.headers['x-request-id'];
        return typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
          '*.password',
          '*.token',
          '*.refreshToken',
          'req.query.secret',
          'req.params.token',
        ],
        censor: '[redacted]',
      },
      serializers: {
        req: (req: { url?: string }) => ({ ...req, url: redactUrl(req.url) }),
      },
      // Saúde e segmentos de vídeo (token no caminho, um pedido a cada 2 s por espectador) ficam fora.
      autoLogging: {
        ignore: (req) =>
          (req.url?.startsWith('/health') || req.url?.startsWith('/v1/stream/')) ?? false,
      },
      transport:
        config.NODE_ENV === 'development'
          ? { target: 'pino-pretty', options: { singleLine: true } }
          : undefined,
    },
  });
}
