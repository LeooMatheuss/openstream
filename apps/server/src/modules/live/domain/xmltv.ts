import { XMLParser } from 'fast-xml-parser';

/** Programa extraído de um guia XMLTV, já validado e cortado aos limites do banco. */
export interface GuideProgram {
  startsAt: Date;
  endsAt: Date;
  title: string;
  subtitle: string | null;
  description: string | null;
  category: string | null;
  rating: string | null;
}

export interface GuideChannel {
  id: string;
  name: string | null;
}

export class XmltvError extends Error {}

const MAX_PROGRAMS = 20_000;
const MAX_PROGRAM_HOURS = 24;

/**
 * Lê um guia XMLTV (ADR 0021). Segurança: entidades não são processadas pelo leitor (sem DTD, sem
 * entidades externas ou expansão em cascata); só as cinco entidades padrão e referências numéricas
 * são decodificadas aqui, no texto já extraído.
 */
export function parseXmltv(xml: string): {
  channels: GuideChannel[];
  programs: Map<string, GuideProgram[]>;
} {
  if (/<!ENTITY/i.test(xml)) throw new XmltvError('O guia não pode declarar entidades (DTD).');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    processEntities: false,
    htmlEntities: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    isArray: (name) =>
      [
        'channel',
        'programme',
        'title',
        'sub-title',
        'desc',
        'category',
        'display-name',
        'rating',
      ].includes(name),
  });
  let doc: { tv?: Record<string, unknown> };
  try {
    doc = parser.parse(xml) as typeof doc;
  } catch {
    throw new XmltvError('O arquivo não é um XML válido.');
  }
  const tv = doc.tv;
  if (!tv || typeof tv !== 'object')
    throw new XmltvError('O arquivo não é um guia XMLTV (falta <tv>).');

  const channels: GuideChannel[] = asArray(tv.channel).flatMap((c) => {
    const id = attr(c, 'id');
    return id
      ? [{ id, name: text(asArray((c as Record<string, unknown>)['display-name'])[0]) }]
      : [];
  });

  const programs = new Map<string, GuideProgram[]>();
  let count = 0;
  for (const node of asArray(tv.programme)) {
    if (++count > MAX_PROGRAMS)
      throw new XmltvError(`O guia tem mais de ${MAX_PROGRAMS} programas.`);
    const p = node as Record<string, unknown>;
    const channel = attr(p, 'channel');
    const startsAt = parseXmltvTime(attr(p, 'start'));
    const endsAt = parseXmltvTime(attr(p, 'stop'));
    const title = cut(text(asArray(p.title)[0]), 300);
    if (!channel || !startsAt || !endsAt || !title) continue;
    const hours = (endsAt.getTime() - startsAt.getTime()) / 3_600_000;
    if (hours <= 0 || hours > MAX_PROGRAM_HOURS) continue;
    const rating = asArray(p.rating)[0] as Record<string, unknown> | undefined;
    const program: GuideProgram = {
      startsAt,
      endsAt,
      title,
      subtitle: cut(text(asArray(p['sub-title'])[0]), 300),
      description: cut(text(asArray(p.desc)[0]), 4000),
      category: cut(text(asArray(p.category)[0]), 100),
      rating: cut(text(rating?.value), 20),
    };
    const list = programs.get(channel) ?? [];
    list.push(program);
    programs.set(channel, list);
  }
  for (const list of programs.values())
    list.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return { channels, programs };
}

/** `20261212190000 -0300` (fuso opcional: sem ele, UTC). */
export function parseXmltvTime(value: string | null): Date | null {
  const m =
    value &&
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-])?(\d{2})?(\d{2})?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '00', sign, oh = '00', om = '00'] = m as unknown as string[];
  const utc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  if (Number.isNaN(utc)) return null;
  const offset = sign ? (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om)) : 0;
  return new Date(utc - offset * 60_000);
}

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function attr(node: unknown, name: string): string | null {
  if (!node || typeof node !== 'object') return null;
  const value = (node as Record<string, unknown>)[`@_${name}`];
  return typeof value === 'string' && value.trim() ? decode(value.trim()) : null;
}

function text(node: unknown): string | null {
  if (typeof node === 'string') return decode(node).trim() || null;
  if (
    node &&
    typeof node === 'object' &&
    typeof (node as Record<string, unknown>)['#text'] === 'string'
  ) {
    return decode((node as Record<string, string>)['#text']!).trim() || null;
  }
  return null;
}

function cut(value: string | null, max: number): string | null {
  return value === null ? null : value.slice(0, max);
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return NAMED[ref.toLowerCase()] ?? whole;
    const code =
      ref[1]?.toLowerCase() === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}
