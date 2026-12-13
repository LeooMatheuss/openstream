import { describe, expect, it } from 'vitest';
import {
  channelIdFromPath,
  classifyHealth,
  hashStreamKey,
  mtxPath,
  newStreamKey,
} from './channel-rules.js';
import { parseXmltv, parseXmltvTime, XmltvError } from './xmltv.js';

describe('XMLTV', () => {
  const guide = `<?xml version="1.0" encoding="UTF-8"?>
<tv generator-info-name="teste">
  <channel id="canal.br"><display-name lang="pt">Canal &amp; Cia</display-name></channel>
  <programme start="20261212190000 -0300" stop="20261212200000 -0300" channel="canal.br">
    <title lang="pt">Jornal &#233; agora</title><desc lang="pt">Notícias &lt;ao vivo&gt;</desc>
    <category lang="pt">Notícias</category><rating system="ClassInd"><value>L</value></rating>
  </programme>
  <programme start="20261212180000 -0300" stop="20261212190000 -0300" channel="canal.br">
    <title>Antes</title>
  </programme>
  <programme start="20261212200000 -0300" stop="20261212190000 -0300" channel="canal.br"><title>Fim antes do início</title></programme>
  <programme start="20261212200000 -0300" stop="20261212210000 -0300" channel="outro"><title>Outro canal</title></programme>
</tv>`;

  it('lê canais e programas, ordena, converte o fuso e decodifica entidades padrão', () => {
    const { channels, programs } = parseXmltv(guide);
    expect(channels).toEqual([{ id: 'canal.br', name: 'Canal & Cia' }]);
    const list = programs.get('canal.br')!;
    expect(list.map((p) => p.title)).toEqual(['Antes', 'Jornal é agora']);
    expect(list[1]).toMatchObject({
      startsAt: new Date('2026-12-12T22:00:00Z'),
      endsAt: new Date('2026-12-12T23:00:00Z'),
      description: 'Notícias <ao vivo>',
      category: 'Notícias',
      rating: 'L',
    });
    expect(programs.get('outro')).toHaveLength(1);
  });

  it('recusa DTD com entidades e arquivos que não são XMLTV', () => {
    expect(() =>
      parseXmltv('<!DOCTYPE tv [<!ENTITY x SYSTEM "file:///etc/passwd">]><tv>&x;</tv>'),
    ).toThrow(XmltvError);
    expect(() => parseXmltv('<rss></rss>')).toThrow(XmltvError);
  });

  it('interpreta horários com e sem fuso', () => {
    expect(parseXmltvTime('20260101120000 +0100')).toEqual(new Date('2026-01-01T11:00:00Z'));
    expect(parseXmltvTime('20260101120000')).toEqual(new Date('2026-01-01T12:00:00Z'));
    expect(parseXmltvTime('ontem')).toBeNull();
  });
});

describe('canais', () => {
  it('chave de envio: aleatória, e só o hash é comparável', () => {
    const a = newStreamKey();
    expect(a.key).toHaveLength(43);
    expect(hashStreamKey(a.key).equals(a.hash)).toBe(true);
    expect(newStreamKey().key).not.toBe(a.key);
  });

  it('caminho do MediaMTX ida e volta', () => {
    const id = '0193a000-0000-7000-8000-000000000001';
    expect(channelIdFromPath(mtxPath(id))).toBe(id);
    expect(channelIdFromPath('ch-../../x')).toBeNull();
  });

  it('classifica a saúde do sinal', () => {
    const s = (bytes: number, errors = 0, ready = true) => ({
      ready,
      bytesReceived: bytes,
      framesInError: errors,
    });
    expect(classifyHealth(undefined, undefined, 30).health).toBe('offline');
    expect(classifyHealth(undefined, s(100), 30)).toEqual({ health: 'online', bitrateKbps: null });
    expect(classifyHealth(s(0), s(30 * 250_000), 30)).toEqual({
      health: 'online',
      bitrateKbps: 2000,
    });
    expect(classifyHealth(s(0), s(30 * 4_000), 30).health).toBe('unstable');
    expect(classifyHealth(s(0, 1), s(30 * 250_000, 5), 30).health).toBe('unstable');
    expect(classifyHealth(s(500), s(500), 30).health).toBe('offline');
  });
});
