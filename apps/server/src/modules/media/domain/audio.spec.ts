import { describe, expect, it } from 'vitest';
import {
  audioTracksFromProbe,
  normalizeLanguage,
  rewriteHlsAudio,
  rewriteMpdAudio,
} from './audio.js';
import { validateMarkers } from './markers.js';

describe('idioma das faixas de áudio', () => {
  it('converte ISO 639-2 e regiões para ISO 639-1', () => {
    expect(normalizeLanguage('por')).toBe('pt');
    expect(normalizeLanguage('jpn')).toBe('ja');
    expect(normalizeLanguage('pt-BR')).toBe('pt');
    expect(normalizeLanguage('EN')).toBe('en');
    expect(normalizeLanguage('tlh')).toBe('tlh');
  });

  it('sem etiqueta ou com valor genérico fica "und"', () => {
    expect(normalizeLanguage(undefined)).toBe('und');
    expect(normalizeLanguage('und')).toBe('und');
    expect(normalizeLanguage('mul')).toBe('und');
    expect(normalizeLanguage('Português')).toBe('und');
  });
});

describe('faixas do ffprobe', () => {
  it('lê idioma, título, canais e a principal; no máximo 8', () => {
    const streams = [
      { codec_type: 'video' },
      { codec_type: 'audio', channels: 2, tags: { language: 'jpn' }, disposition: { default: 0 } },
      {
        codec_type: 'audio',
        channels: 6,
        tags: { LANGUAGE: 'por', title: 'Dublado' },
        disposition: { default: 1 },
      },
      ...Array.from({ length: 8 }, () => ({ codec_type: 'audio' })),
    ];
    const tracks = audioTracksFromProbe(streams);
    expect(tracks).toHaveLength(8);
    expect(tracks.slice(0, 2)).toEqual([
      { position: 0, sourceIndex: 0, language: 'ja', label: null, channels: 2, isDefault: false },
      {
        position: 1,
        sourceIndex: 1,
        language: 'pt',
        label: 'Dublado',
        channels: 6,
        isDefault: true,
      },
    ]);
    expect(tracks.filter((t) => t.isDefault)).toHaveLength(1);
  });

  it('no MP4, usa handler_name como nome quando não é genérico', () => {
    const tracks = audioTracksFromProbe([
      { codec_type: 'audio', tags: { handler_name: 'SoundHandler' } },
      { codec_type: 'audio', tags: { handler_name: 'Core Media Audio' } },
      { codec_type: 'audio', tags: { handler_name: 'Comentários do diretor' } },
    ]);
    expect(tracks.map((t) => t.label)).toEqual([null, null, 'Comentários do diretor']);
  });

  it('sem faixa marcada como principal, a primeira é a principal', () => {
    const tracks = audioTracksFromProbe([{ codec_type: 'audio' }, { codec_type: 'audio' }]);
    expect(tracks.map((t) => t.isDefault)).toEqual([true, false]);
  });
});

/** Trecho do que o FFmpeg gera (dash + hls_playlist) com duas faixas de áudio. */
const MPD = `<Period id="0" start="PT0.0S">
		<AdaptationSet id="0" contentType="video" startWithSAP="1">
			<Representation id="0" mimeType="video/mp4"></Representation>
		</AdaptationSet>
		<AdaptationSet id="1" contentType="audio" startWithSAP="1" lang="pt">
			<Representation id="1" mimeType="audio/mp4"></Representation>
		</AdaptationSet>
		<AdaptationSet id="2" contentType="audio" startWithSAP="1" lang="ja">
			<Representation id="2" mimeType="audio/mp4"></Representation>
		</AdaptationSet>
	</Period>`;
const M3U8 = `#EXTM3U
#EXT-X-VERSION:7
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_A1",NAME="audio_1",DEFAULT=YES,CHANNELS="2",URI="media_1.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_A1",NAME="audio_2",DEFAULT=NO,CHANNELS="2",URI="media_2.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=129744,RESOLUTION=640x360,AUDIO="group_A1"
media_0.m3u8
`;

describe('manifestos com idioma e rótulo', () => {
  const tracks = [
    { language: 'und', label: null, isDefault: false },
    { language: 'ja', label: 'Original "JP"', isDefault: true },
  ];

  it('DASH: lang, Label e Role; idempotente', () => {
    const once = rewriteMpdAudio(MPD, tracks);
    expect(once).not.toContain('lang="pt"');
    expect(once).toContain('<Label>Original &quot;JP&quot;</Label>');
    expect(once.match(/value="main"/g)).toHaveLength(1);
    expect(once).toContain('contentType="audio" startWithSAP="1" lang="ja">');
    expect(rewriteMpdAudio(once, tracks)).toBe(once);
    // O conjunto de vídeo não muda.
    expect(once).toContain('<AdaptationSet id="0" contentType="video" startWithSAP="1">');
  });

  it('HLS: NAME, LANGUAGE, DEFAULT e AUTOSELECT; idempotente', () => {
    const once = rewriteHlsAudio(M3U8, tracks);
    const lines = once.split('\n').filter((l) => l.startsWith('#EXT-X-MEDIA'));
    expect(lines[0]).toBe(
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_A1",NAME="Áudio 1",DEFAULT=NO,AUTOSELECT=YES,CHANNELS="2",URI="media_1.m3u8"',
    );
    expect(lines[1]).toBe(
      `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_A1",NAME="Original 'JP'",LANGUAGE="ja",DEFAULT=YES,AUTOSELECT=YES,CHANNELS="2",URI="media_2.m3u8"`,
    );
    expect(rewriteHlsAudio(once, tracks)).toBe(once);
  });
});

describe('marcações', () => {
  it('aceita abertura, recapitulação e créditos em ordem', () => {
    expect(
      validateMarkers(
        [
          { kind: 'recap', startSeconds: 0, endSeconds: 30 },
          { kind: 'intro', startSeconds: 30, endSeconds: 120 },
          { kind: 'credits', startSeconds: 1300, endSeconds: 1380 },
        ],
        1380,
      ),
    ).toBeNull();
  });

  it('recusa repetição, sobreposição, fim além do vídeo e créditos antes da abertura', () => {
    expect(
      validateMarkers(
        [
          { kind: 'intro', startSeconds: 0, endSeconds: 10 },
          { kind: 'intro', startSeconds: 20, endSeconds: 30 },
        ],
        100,
      ),
    ).toMatch('uma vez');
    expect(
      validateMarkers(
        [
          { kind: 'recap', startSeconds: 0, endSeconds: 40 },
          { kind: 'intro', startSeconds: 30, endSeconds: 60 },
        ],
        100,
      ),
    ).toMatch('se sobrepõem');
    expect(validateMarkers([{ kind: 'credits', startSeconds: 90, endSeconds: 120 }], 100)).toMatch(
      'passa do fim',
    );
    expect(
      validateMarkers(
        [
          { kind: 'credits', startSeconds: 10, endSeconds: 20 },
          { kind: 'intro', startSeconds: 30, endSeconds: 40 },
        ],
        100,
      ),
    ).toMatch('depois da abertura');
    expect(validateMarkers([{ kind: 'intro', startSeconds: 5, endSeconds: 5.5 }], 100)).toMatch(
      '1 segundo',
    );
  });
});
