import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { gunzipSync } from 'node:zlib';

/**
 * Busca de endereços informados por pessoas (guia XMLTV, fonte de canal), com proteção contra SSRF:
 * só http(s) nas portas padrão, o nome é resolvido e **todos** os IPs precisam ser públicos, e a
 * conexão usa o IP conferido (sem nova resolução entre a checagem e o uso). Redirecionamentos são
 * seguidos (até 3) passando pela mesma checagem. Corpo limitado em bytes e tempo.
 */
export class OutboundBlockedError extends Error {}

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  // IPv4 mapeado em IPv6 (::ffff:a.b.c.d): vale a regra do IPv4.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return isPublicAddress(mapped[1]!);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1]!, 16);
    const lo = parseInt(mappedHex[2]!, 16);
    return isPublicAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const family = isIP(address);
  if (family === 0) return false;
  return !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export interface SafeFetchOptions {
  /** Permite redes privadas (só testes locais; recusado em produção pela configuração). */
  allowPrivate?: boolean;
  maxBytes?: number;
  timeoutMs?: number;
  /** Descompacta gzip (arquivos .gz ou Content-Encoding: gzip). */
  gunzip?: boolean;
  userAgent?: string;
}

export interface SafeResponse {
  status: number;
  contentType: string | null;
  body: Buffer;
  url: string;
}

/** Confere o endereço sem buscar: esquema, porta e IPs públicos. Lança `OutboundBlockedError`. */
export async function assertPublicUrl(raw: string, allowPrivate = false): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new OutboundBlockedError('Endereço inválido.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new OutboundBlockedError('Use um endereço http ou https.');
  }
  if (url.username || url.password) {
    throw new OutboundBlockedError('O endereço não pode conter usuário ou senha.');
  }
  if (!allowPrivate && url.port && !['80', '443'].includes(url.port)) {
    throw new OutboundBlockedError('Use as portas padrão (80 ou 443).');
  }
  if (!allowPrivate) await resolvePublic(url.hostname);
  return url;
}

async function resolvePublic(hostname: string): Promise<LookupAddress[]> {
  const host = hostname.replace(/^\[|\]$/g, '');
  const addresses: LookupAddress[] = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await new Promise((resolve, reject) =>
        dnsLookup(host, { all: true, verbatim: true }, (error, result) =>
          error
            ? reject(new OutboundBlockedError('Não foi possível resolver o endereço.'))
            : resolve(result),
        ),
      );
  if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) {
    throw new OutboundBlockedError('O endereço aponta para uma rede interna ou reservada.');
  }
  return addresses;
}

export async function safeFetch(
  raw: string,
  options: SafeFetchOptions = {},
): Promise<SafeResponse> {
  const {
    allowPrivate = false,
    maxBytes = 20 * 1024 * 1024,
    timeoutMs = 20_000,
    gunzip = true,
    userAgent = 'OpenStream',
  } = options;
  let current = raw;
  for (let hop = 0; hop <= 3; hop++) {
    const url = await assertPublicUrl(current, allowPrivate);
    const result = await request(url, { allowPrivate, maxBytes, timeoutMs, userAgent });
    if (result.status >= 300 && result.status < 400 && result.location) {
      current = new URL(result.location, url).toString();
      continue;
    }
    let body = result.body;
    const gzipped = body.length > 2 && body[0] === 0x1f && body[1] === 0x8b;
    if (gunzip && gzipped) {
      body = gunzipSync(body, { maxOutputLength: maxBytes });
    }
    return { status: result.status, contentType: result.contentType, body, url: url.toString() };
  }
  throw new OutboundBlockedError('Redirecionamentos demais.');
}

function request(
  url: URL,
  opts: { allowPrivate: boolean; maxBytes: number; timeoutMs: number; userAgent: string },
): Promise<{ status: number; contentType: string | null; location: string | null; body: Buffer }> {
  // A conexão resolve o nome de novo pelo `lookup`: a checagem é refeita ali, no IP usado de fato.
  const lookup: LookupFunction = (hostname, options, callback) => {
    if (opts.allowPrivate) return dnsLookup(hostname, options, callback);
    resolvePublic(hostname).then(
      (addresses) => {
        if ((options as { all?: boolean }).all) callback(null, addresses);
        else callback(null, addresses[0]!.address, addresses[0]!.family);
      },
      (error: Error) => callback(error as NodeJS.ErrnoException, '', 0),
    );
  };
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(
      url,
      {
        method: 'GET',
        lookup,
        timeout: opts.timeoutMs,
        headers: { 'user-agent': opts.userAgent, accept: '*/*', 'accept-encoding': 'gzip' },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > opts.maxBytes) {
            req.destroy(new OutboundBlockedError('Arquivo grande demais.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            contentType: res.headers['content-type'] ?? null,
            location: res.headers.location ?? null,
            body: Buffer.concat(chunks),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new OutboundBlockedError('Tempo esgotado.')));
    req.on('error', reject);
    req.end();
  });
}
