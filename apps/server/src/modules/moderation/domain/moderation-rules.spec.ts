import { describe, expect, it } from 'vitest';
import { contentFromUrl, dueAt, isOpen } from './moderation-rules.js';

describe('contentFromUrl', () => {
  const id = '01a26cf5-8dc3-78ca-872a-a28becabdbd5';
  it.each([
    [`https://openstream.exemplo.org/titulo/${id}`, { titleId: id }],
    [`http://localhost:3000/assistir/${id}?temporada=1`, { titleId: id }],
    [`https://x.org/ao-vivo/${id}/`, { channelId: id }],
    [`https://x.org/ao-vivo/${id.toUpperCase()}`, { channelId: id }],
  ])('%s', (url, expected) => {
    expect(contentFromUrl(url)).toEqual(expected);
  });

  it.each([
    'não é url',
    `https://x.org/pessoa/${id}`,
    'https://x.org/titulo/123',
    `javascript:/titulo/${id}`,
  ])('recusa %s', (url) => {
    expect(contentFromUrl(url)).toBeNull();
  });
});

describe('prazos', () => {
  it('48 h para retirada, 7 dias para denúncia', () => {
    const from = new Date('2026-12-12T12:00:00Z');
    expect(dueAt('takedown', from).toISOString()).toBe('2026-12-14T12:00:00.000Z');
    expect(dueAt('report', from).toISOString()).toBe('2026-12-19T12:00:00.000Z');
  });

  it('só aberta e em análise contam como pendentes', () => {
    expect(isOpen('open')).toBe(true);
    expect(isOpen('in_review')).toBe(true);
    expect(isOpen('unconfirmed')).toBe(false);
    expect(isOpen('upheld')).toBe(false);
  });
});
