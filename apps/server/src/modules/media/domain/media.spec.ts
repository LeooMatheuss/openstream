import { describe, expect, it } from 'vitest';
import { pickArchiveVideo } from './archive-files.js';
import {
  packagingArgs,
  parseProbe,
  progressSeconds,
  selectRenditions,
  PACKAGE_FILE,
} from './packaging.js';
import { toWebVtt } from './subtitles.js';

describe('selectRenditions', () => {
  it('gera todas as qualidades até a do original', () => {
    expect(selectRenditions(1920, 1080).map((r) => r.height)).toEqual([360, 540, 720, 1080]);
    expect(selectRenditions(1280, 720).map((r) => r.height)).toEqual([360, 540, 720]);
  });

  it('mantém a proporção com dimensões pares', () => {
    const [low] = selectRenditions(1440, 1080);
    expect(low).toMatchObject({ height: 360, width: 480 });
    for (const r of selectRenditions(853, 480)) {
      expect(r.width % 2).toBe(0);
      expect(r.height % 2).toBe(0);
    }
  });

  it('não aumenta originais pequenos', () => {
    expect(selectRenditions(320, 240)).toEqual([
      { width: 320, height: 240, videoBitrate: 600_000 },
    ]);
  });
});

describe('parseProbe', () => {
  const probe = {
    format: { duration: '125.5' },
    streams: [
      { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720 },
      { codec_type: 'audio', codec_name: 'aac' },
    ],
  };

  it('lê duração, resolução e áudio', () => {
    expect(parseProbe(probe)).toEqual({
      durationSeconds: 125.5,
      width: 1280,
      height: 720,
      hasAudio: true,
      audioTracks: [
        {
          position: 0,
          sourceIndex: 0,
          language: 'und',
          label: null,
          channels: null,
          isDefault: true,
        },
      ],
      videoCodec: 'h264',
    });
  });

  it('ignora capas embutidas e recusa arquivos sem vídeo', () => {
    expect(() =>
      parseProbe({
        format: { duration: '10' },
        streams: [
          { codec_type: 'video', width: 600, height: 600, disposition: { attached_pic: 1 } },
        ],
      }),
    ).toThrow('não contém uma faixa de vídeo');
  });

  it('recusa vídeos longos demais', () => {
    expect(() => parseProbe({ ...probe, format: { duration: String(7 * 3600) } })).toThrow(
      '6 horas',
    );
  });
});

describe('packagingArgs', () => {
  it('gera DASH e HLS na mesma passada, com quadros-chave alinhados', () => {
    const args = packagingArgs({
      input: '/tmp/in.mp4',
      outputDir: '/tmp/out',
      renditions: selectRenditions(1280, 720),
      audioTracks: [
        { position: 0, sourceIndex: 0, language: 'pt', label: null, channels: 2, isDefault: true },
        { position: 1, sourceIndex: 1, language: 'ja', label: null, channels: 2, isDefault: false },
      ],
      preset: 'veryfast',
    });
    const joined = args.join(' ');
    expect(joined).toContain('split=3[s0][s1][s2]');
    expect(joined).toContain('-hls_playlist 1');
    expect(joined).toContain('-force_key_frames expr:gte(t,n_forced*4)');
    expect(joined).toContain('-map 0:a:0 -map 0:a:1');
    // Um conjunto de adaptação por faixa de áudio, depois das 3 qualidades de vídeo.
    expect(joined).toContain('id=0,streams=v id=1,streams=3 id=2,streams=4');
    expect(args.at(-1)).toBe('/tmp/out/manifest.mpd');
  });

  it('sem áudio, não mapeia faixa de áudio', () => {
    const args = packagingArgs({
      input: 'in',
      outputDir: 'out',
      renditions: selectRenditions(640, 360),
      audioTracks: [],
      preset: 'veryfast',
    });
    expect(args).not.toContain('0:a:0');
    expect(args).toContain('id=0,streams=v');
  });
});

describe('progressSeconds', () => {
  it('lê out_time_us', () => {
    expect(progressSeconds('out_time_us=2500000')).toBe(2.5);
    expect(progressSeconds('frame=10')).toBeNull();
  });
});

describe('PACKAGE_FILE', () => {
  it.each([
    'manifest.mpd',
    'master.m3u8',
    'media_0.m3u8',
    'init-0.m4s',
    'seg-1-00001.m4s',
    'text-pt-BR.vtt',
    'poster.jpg',
  ])('aceita %s', (name) => expect(PACKAGE_FILE.test(name)).toBe(true));
  it.each(['../x.mpd', 'a/b.m4s', '.env', 'x.mp4', 'manifest.mpd?x'])('recusa %s', (name) =>
    expect(PACKAGE_FILE.test(name)).toBe(false),
  );
});

describe('pickArchiveVideo', () => {
  const files = [
    { name: 'filme.ogv', format: 'Ogg Video', size: '100' },
    { name: 'filme_512kb.mp4', format: 'MPEG4', size: '200' },
    { name: 'filme.mp4', format: 'h.264', size: '900' },
    { name: 'filme_hd.mp4', format: 'h.264 HD', size: '5000' },
  ];

  it('prefere H.264 HD que caiba no limite', () => {
    expect(pickArchiveVideo(files, 10_000)?.name).toBe('filme_hd.mp4');
    expect(pickArchiveVideo(files, 1000)?.name).toBe('filme.mp4');
  });

  it('ignora arquivos em subpastas e sem vídeo', () => {
    expect(pickArchiveVideo([{ name: 'a/b.mp4', format: 'h.264', size: '1' }], 10)).toBeNull();
    expect(pickArchiveVideo([{ name: 'a.txt', format: 'Text', size: '1' }], 10)).toBeNull();
  });
});

describe('toWebVtt', () => {
  it('converte SRT', () => {
    const srt =
      '1\r\n00:00:01,000 --> 00:00:02,500\r\nOlá\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nTchau\r\n';
    expect(toWebVtt(Buffer.from(srt))).toBe(
      'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nOlá\n\n2\n00:00:03.000 --> 00:00:04.000\nTchau\n',
    );
  });

  it('mantém WebVTT e lê Latin-1', () => {
    expect(toWebVtt(Buffer.from('WEBVTT\n\n00:01.000 --> 00:02.000\noi'))).toBe(
      'WEBVTT\n\n00:01.000 --> 00:02.000\noi\n',
    );
    const latin = Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nação\n', 'latin1');
    expect(toWebVtt(latin)).toContain('ação');
  });

  it('recusa texto que não é legenda', () => {
    expect(() => toWebVtt(Buffer.from('qualquer coisa'))).toThrow('não reconhecido');
  });
});
