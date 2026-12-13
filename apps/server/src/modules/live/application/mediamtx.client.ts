import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config.js';

/** `fetch` usado para falar com o MediaMTX. Substituível nos testes. */
export const MEDIAMTX_FETCH = Symbol('MEDIAMTX_FETCH');
export type FetchLike = typeof globalThis.fetch;

export interface PathConfig {
  /** `publisher` (o parceiro envia o sinal) ou o endereço HLS a captar. */
  source: string;
  sourceOnDemand?: boolean;
}

export interface PathState {
  name: string;
  ready: boolean;
  bytesReceived: number;
  framesInError: number;
  readers: number;
  video: { codec: string; width: number | null; height: number | null } | null;
}

export class MediaMtxError extends Error {}

const USER = 'openstream';

/**
 * Cliente da API de controle e do HLS do MediaMTX (ADR 0020). O MediaMTX fica na rede interna; as
 * chamadas usam o segredo compartilhado, conferido pelo gancho de autorização da própria API.
 */
@Injectable()
export class MediaMtx {
  private readonly logger = new Logger(MediaMtx.name);
  private readonly api: string;
  private readonly hlsBase: string;
  private readonly authorization: string;
  private readonly secret: Buffer;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(MEDIAMTX_FETCH) private readonly fetchImpl: FetchLike,
  ) {
    this.api = config.MEDIAMTX_API_URL.replace(/\/$/, '');
    this.hlsBase = config.MEDIAMTX_HLS_URL.replace(/\/$/, '');
    this.secret = Buffer.from(config.MEDIAMTX_SECRET);
    this.authorization = `Basic ${Buffer.from(`${USER}:${config.MEDIAMTX_SECRET}`).toString('base64')}`;
  }

  /** Credencial interna (leitura do HLS e API de controle) confere com o segredo? */
  isInternalCredential(user: string, password: string): boolean {
    const given = Buffer.from(password);
    return (
      user === USER && given.length === this.secret.length && timingSafeEqual(given, this.secret)
    );
  }

  async listPathConfigs(): Promise<Map<string, PathConfig>> {
    const body = (await this.call('GET', '/v3/config/paths/list?itemsPerPage=10000')) as {
      items: { name: string; source: string; sourceOnDemand: boolean }[];
    };
    return new Map(
      body.items.map((p) => [p.name, { source: p.source, sourceOnDemand: p.sourceOnDemand }]),
    );
  }

  async listPaths(): Promise<Map<string, PathState>> {
    const body = (await this.call('GET', '/v3/paths/list?itemsPerPage=10000')) as {
      items: {
        name: string;
        ready: boolean;
        bytesReceived?: number;
        inboundBytes?: number;
        inboundFramesInError?: number;
        readers?: unknown[];
        tracks2?: { codec: string; codecProps?: { width?: number; height?: number } }[];
      }[];
    };
    return new Map(
      body.items.map((p) => {
        const video = p.tracks2?.find((t) =>
          /^(H264|H265|AV1|VP9|VP8|MPEG-4 Video)$/.test(t.codec),
        );
        return [
          p.name,
          {
            name: p.name,
            ready: p.ready,
            bytesReceived: p.inboundBytes ?? p.bytesReceived ?? 0,
            framesInError: p.inboundFramesInError ?? 0,
            readers: p.readers?.length ?? 0,
            video: video
              ? {
                  codec: video.codec,
                  width: video.codecProps?.width ?? null,
                  height: video.codecProps?.height ?? null,
                }
              : null,
          },
        ];
      }),
    );
  }

  async addPath(name: string, config: PathConfig): Promise<void> {
    await this.call('POST', `/v3/config/paths/add/${encodeURIComponent(name)}`, config);
  }

  async replacePath(name: string, config: PathConfig): Promise<void> {
    await this.call('POST', `/v3/config/paths/replace/${encodeURIComponent(name)}`, config);
  }

  /** Remove o caminho, derrubando quem envia e quem lê. Caminho inexistente não é erro. */
  async deletePath(name: string): Promise<void> {
    await this.call(
      'DELETE',
      `/v3/config/paths/delete/${encodeURIComponent(name)}`,
      undefined,
      [404],
    );
  }

  /**
   * Abre uma sessão de leitura do HLS. O MediaMTX confere um cookie antes de criar a sessão
   * (redirecionamento com `cookieCheck`) e devolve o identificador no cookie `hlsSession`.
   */
  async openHlsSession(path: string): Promise<string | null> {
    const res = await this.fetchImpl(`${this.hlsBase}/${path}/index.m3u8?cookieCheck=1`, {
      headers: { authorization: this.authorization, cookie: 'cookieCheck=1' },
      redirect: 'manual',
    });
    await res.arrayBuffer().catch(() => undefined);
    if (res.status !== 200) return null;
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('hlsSession='));
    return cookie ? cookie.slice('hlsSession='.length).split(';')[0]! : null;
  }

  /** Um arquivo do HLS (playlist ou segmento) na sessão de leitura. */
  async hlsFile(path: string, file: string, session: string): Promise<Response> {
    // A playlist principal sempre passa pela checagem de cookie do MediaMTX; as demais não.
    const master = file === 'index.m3u8';
    const query = `${master ? 'cookieCheck=1&' : ''}session=${encodeURIComponent(session)}`;
    return this.fetchImpl(`${this.hlsBase}/${path}/${file}?${query}`, {
      headers: {
        authorization: this.authorization,
        cookie: `${master ? 'cookieCheck=1; ' : ''}hlsSession=${session}`,
      },
      redirect: 'manual',
    });
  }

  private async call(method: string, path: string, body?: unknown, okStatuses: number[] = []) {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.api}${path}`, {
        method,
        headers: {
          authorization: this.authorization,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(5_000),
      });
    } catch (error) {
      throw new MediaMtxError(`MediaMTX indisponível: ${(error as Error).message}`);
    }
    if (!res.ok && !okStatuses.includes(res.status)) {
      const text = await res.text().catch(() => '');
      this.logger.warn(`MediaMTX ${method} ${path}: ${res.status} ${text}`);
      throw new MediaMtxError(`MediaMTX respondeu ${res.status}`);
    }
    const text = await res.text();
    return text ? (JSON.parse(text) as unknown) : null;
  }
}
