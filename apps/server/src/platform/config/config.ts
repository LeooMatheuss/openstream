import { existsSync } from 'node:fs';
import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

export const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  /** Porta do endpoint de saúde do worker (liveness para orquestradores e testes). */
  WORKER_HEALTH_PORT: z.coerce.number().int().positive().default(4100),
  API_PUBLIC_URL: z.url(),
  WEB_PUBLIC_URL: z.url(),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  /** Número de proxies reversos confiáveis à frente da API (afeta a leitura do IP do cliente). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  DATABASE_URL: z.string().min(1),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  VALKEY_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET deve ter ao menos 32 caracteres'),
  COOKIE_DOMAIN: z
    .string()
    .optional()
    .transform((value) => value || undefined),
  SMTP_URL: z.string().min(1),
  MAIL_FROM: z.string().min(3),
  SWAGGER_ENABLED: booleanString.default(false),
  /** Meilisearch (busca do catálogo). */
  SEARCH_URL: z.url(),
  SEARCH_API_KEY: z.string().min(16, 'SEARCH_API_KEY deve ter ao menos 16 caracteres'),
  /** Token de leitura da API do TMDB (v4). Sem ele, a sincronização com o TMDB fica desligada. */
  TMDB_API_TOKEN: z
    .string()
    .optional()
    .transform((value) => value || undefined),
  TMDB_API_URL: z.url().default('https://api.themoviedb.org/3'),
  TMDB_IMAGE_URL: z.url().default('https://image.tmdb.org/t/p'),
  WIKIDATA_SPARQL_URL: z.url().default('https://query.wikidata.org/sparql'),
  INTERNET_ARCHIVE_URL: z.url().default('https://archive.org'),
  /** AniList (animes, ADR 0037): GraphQL público, uso não comercial. `false` desliga a fonte. */
  ANILIST_ENABLED: booleanString.default(true),
  ANILIST_API_URL: z.url().default('https://graphql.anilist.co'),
  /** Identificação nas APIs externas (a política do Wikimedia exige um User-Agent descritivo). */
  CATALOG_USER_AGENT: z.string().min(3).default('OpenStream/0.2 (open source streaming platform)'),
  CATALOG_REGION: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .default('BR'),
  CATALOG_LANGUAGE: z
    .string()
    .regex(/^[a-z]{2}-[A-Z]{2}$/)
    .default('pt-BR'),
  /** Fuso usado para datas de vigência das licenças ("hoje" no território da instância). */
  APP_TIME_ZONE: z
    .string()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en-CA', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'APP_TIME_ZONE inválido')
    .default('America/Sao_Paulo'),
  /** Páginas (20 títulos cada) lidas de cada lista do TMDB por sincronização diária. */
  CATALOG_TMDB_LIST_PAGES: z.coerce.number().int().min(1).max(50).default(5),
  /** Itens do Internet Archive lidos por sincronização semanal. */
  CATALOG_IA_MAX_ITEMS: z.coerce.number().int().min(1).max(10_000).default(300),
  /** Títulos com "onde assistir" reverificado no TMDB por hora (ADR 0038). */
  CATALOG_OFFER_CHECKS_PER_RUN: z.coerce.number().int().min(1).max(5_000).default(300),
  /** Espera entre um sinal novo do perfil e o recálculo das recomendações (ADR 0040). */
  RECOMMENDATIONS_REFRESH_DELAY_SECONDS: z.coerce.number().int().min(0).max(3_600).default(60),
  /** Armazenamento de objetos S3 (vídeos originais, pacotes de streaming e documentos de licença). */
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(16, 'S3_SECRET_ACCESS_KEY deve ter ao menos 16 caracteres'),
  S3_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/)
    .default('openstream'),
  /** Endereço no estilo caminho (http://host/bucket), exigido por SeaweedFS e MinIO. */
  S3_FORCE_PATH_STYLE: booleanString.default(true),
  /** Segredo que assina os tokens de reprodução; diferente do JWT_SECRET. */
  PLAYBACK_SIGNING_SECRET: z
    .string()
    .min(32, 'PLAYBACK_SIGNING_SECRET deve ter ao menos 32 caracteres'),
  /** Validade de cada token de reprodução (renovado pelo player a cada batimento). */
  PLAYBACK_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  FFMPEG_PATH: z.string().min(1).default('ffmpeg'),
  FFPROBE_PATH: z.string().min(1).default('ffprobe'),
  /** Predefinição do x264: mais lenta = arquivos menores com a mesma qualidade. */
  MEDIA_X264_PRESET: z
    .enum(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow'])
    .default('veryfast'),
  /** Pasta temporária para o processamento (precisa caber o original e o pacote). */
  MEDIA_WORK_DIR: z.string().min(1).optional(),
  /** Tamanho máximo de um vídeo enviado ou importado. */
  MEDIA_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(20 * 1024 ** 3),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type AppConfig = z.infer<typeof configSchema>;

export const APP_CONFIG = Symbol('APP_CONFIG');

/** Carrega o arquivo .env (se existir) sem sobrescrever variáveis já definidas no ambiente. */
export function loadEnvFile(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}

export function parseConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Configuração inválida:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
