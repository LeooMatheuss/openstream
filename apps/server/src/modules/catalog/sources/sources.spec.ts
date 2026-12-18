import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { AnilistClient, fuzzyToDate, mapAnilistMedia } from './anilist.client.js';
import { HttpJsonClient, retryAfterMs } from './http-client.js';
import { isOpenLicense, mapArchiveDoc, parseRuntime } from './internet-archive.client.js';
import {
  looksLikeAnime,
  parseTmdbExternalId,
  pickVideos,
  TmdbClient,
  type TmdbCollection,
  type TmdbMovie,
  type TmdbSeries,
} from './tmdb.client.js';
import { parseWikidataBindings } from './wikidata.client.js';

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), 'utf8'));

const tmdb = new TmdbClient({
  token: 'x',
  baseUrl: 'https://api.themoviedb.org/3',
  language: 'pt-BR',
  region: 'BR',
  userAgent: 'teste',
});

describe('TMDB', () => {
  it('mapeia um filme: traduções, classificação do Brasil, elenco, equipe e ofertas', () => {
    const movie = tmdb.mapMovie(fixture('tmdb-movie-10331.json') as TmdbMovie);
    expect(movie).toMatchObject({
      kind: 'movie',
      tmdbId: 'movie/10331',
      imdbId: 'tt0063350',
      originalTitle: 'Night of the Living Dead',
      releaseDate: '1968-10-01',
      runtimeMinutes: 96,
      maturityRatingId: 'BR-16',
      posterRef: 'tmdb:/notld-poster.jpg',
    });
    expect(movie.localizations.map((l) => [l.locale, l.title])).toEqual([
      ['pt-BR', 'A Noite dos Mortos-Vivos'],
      ['en-US', 'Night of the Living Dead'],
    ]);
    expect(movie.credits.filter((c) => c.kind === 'cast')).toHaveLength(2);
    // Só funções relevantes da equipe entram (o "Gaffer" fica de fora).
    expect(movie.credits.filter((c) => c.kind === 'crew').map((c) => c.job)).toEqual(['Director']);
    expect(movie.offers).toEqual([
      expect.objectContaining({
        type: 'ads',
        provider: expect.objectContaining({ id: 'tmdb-300', name: 'Pluto TV' }),
      }),
    ]);
  });

  it('mapeia uma série com temporadas, episódios e criadores', () => {
    const series = tmdb.mapSeries(fixture('tmdb-tv-1999990003.json') as TmdbSeries, [
      fixture('tmdb-tv-1999990003-season-1.json'),
      fixture('tmdb-tv-1999990003-season-2.json'),
    ]);
    expect(series).toMatchObject({
      kind: 'series',
      tmdbId: 'tv/1999990003',
      maturityRatingId: 'BR-12',
      seasonCount: 2,
      endDate: '2023-06-01',
    });
    expect(series.seasons.map((s) => s.episodes.length)).toEqual([2, 2]);
    expect(series.credits[0]).toMatchObject({
      job: 'Creator',
      person: { name: 'Criador Fictício' },
    });
  });

  it('mapeia coleção, produtoras, países, idiomas, palavras-chave e trailers', () => {
    const collection = tmdb.mapCollection(
      fixture('tmdb-collection-1999990101.json') as TmdbCollection,
      fixture('tmdb-collection-1999990101-en-US.json') as TmdbCollection,
    );
    const movie = tmdb.mapMovie(fixture('tmdb-movie-1999990001.json') as TmdbMovie, collection);
    expect(movie).toMatchObject({
      isAnime: false,
      format: 'movie',
      collection: {
        tmdbId: 1999990101,
        partIds: [1999990001, 1999990005],
        localizations: [
          { locale: 'pt-BR', name: 'Aventura no Jardim: a coleção' },
          { locale: 'en-US', name: 'Garden Adventure Collection' },
        ],
      },
      countries: [
        { country: 'BR', role: 'production' },
        { country: 'PT', role: 'production' },
        { country: 'BR', role: 'origin' },
      ],
      languages: ['pt', 'en'],
      keywords: ['formiga', 'jardim', 'amizade'],
    });
    expect(movie.companies.map((c) => [c.tmdbId, c.originCountry])).toEqual([
      [1999990201, 'BR'],
      [1999990202, 'PT'],
    ]);
    // Só oficiais, só trailer/teaser; português antes de inglês, trailer antes de teaser.
    expect(movie.videos.map((v) => [v.key, v.type, v.language])).toEqual([
      ['fictPT00001', 'trailer', 'pt'],
      ['fictEN00001', 'teaser', 'en'],
    ]);
  });

  it('sem os detalhes da coleção, usa o resumo que vem no filme', () => {
    const movie = tmdb.mapMovie(fixture('tmdb-movie-1999990005.json') as TmdbMovie);
    expect(movie.collection).toMatchObject({
      tmdbId: 1999990101,
      partIds: [],
      localizations: [{ locale: 'pt-BR', overview: null }],
    });
  });

  it('sugere anime por animação japonesa e curta pela duração', () => {
    expect(looksLikeAnime({ genres: [{ id: 16 }], original_language: 'ja' })).toBe(true);
    expect(looksLikeAnime({ genres: [{ id: 16 }], origin_country: ['JP'] })).toBe(true);
    expect(looksLikeAnime({ genres: [{ id: 16 }], original_language: 'pt' })).toBe(false);
    expect(looksLikeAnime({ genres: [{ id: 18 }], original_language: 'ja' })).toBe(false);
    const short = tmdb.mapMovie({
      ...(fixture('tmdb-movie-1999990005.json') as TmdbMovie),
      runtime: 12,
    });
    expect(short.format).toBe('short');
  });

  it('descarta vídeos de sites desconhecidos e chaves inválidas', () => {
    expect(
      pickVideos(
        [
          { key: 'abc', site: 'Dailymotion', type: 'Trailer' },
          { key: 'a/b', site: 'YouTube', type: 'Trailer' },
          { key: 'ok123', site: 'Vimeo', type: 'Teaser', iso_639_1: 'xx' },
        ],
        'pt-BR',
      ),
    ).toEqual([
      {
        site: 'vimeo',
        key: 'ok123',
        type: 'teaser',
        name: null,
        language: 'xx',
        publishedAt: null,
      },
    ]);
  });

  it('distingue filmes e séries no id externo', () => {
    expect(parseTmdbExternalId('movie/653')).toEqual({ kind: 'movie', id: 653 });
    expect(parseTmdbExternalId('tv/1')).toEqual({ kind: 'series', id: 1 });
    expect(parseTmdbExternalId('person/1')).toBeNull();
  });
});

describe('Internet Archive', () => {
  it('aceita só licenças abertas', () => {
    expect(isOpenLicense('http://creativecommons.org/publicdomain/mark/1.0/')).toBe(true);
    expect(isOpenLicense('https://creativecommons.org/licenses/by/4.0/')).toBe(true);
    expect(isOpenLicense('https://exemplo.org/licenca')).toBe(false);
  });

  it('converte duração', () => {
    expect(parseRuntime('1:17:26')).toBe(77);
    expect(parseRuntime('20:33')).toBe(21);
    expect(parseRuntime('77 min')).toBe(77);
    expect(parseRuntime('cerca de uma hora')).toBeNull();
  });

  it('mapeia a resposta real gravada, extraindo o ano do título quando falta', () => {
    const items = fixture('internet-archive-search.json').response.docs.map(mapArchiveDoc);
    expect(items).toHaveLength(6);
    expect(items[0]).toMatchObject({
      identifier: 'HisNewJobCharlesChaplin-1915',
      year: 1915,
      runtimeMinutes: 21,
    });
    expect(items[5]).toMatchObject({ identifier: 'NightOfTheLivingDead1968-Restored', year: 1968 });
  });
});

describe('TMDB: ofertas', () => {
  it('lê só a região da instância e exige link https', () => {
    const offers = tmdb.mapOffers({
      results: {
        BR: {
          link: 'https://www.themoviedb.org/movie/1/watch?locale=BR',
          flatrate: [
            { provider_id: 8, provider_name: 'Netflix', logo_path: '/n.jpg', display_priority: 1 },
          ],
          ads: [{ provider_id: 9, provider_name: 'Tubi', logo_path: null, display_priority: 9 }],
        },
        US: {
          link: 'https://www.themoviedb.org/movie/1/watch?locale=US',
          buy: [
            { provider_id: 2, provider_name: 'Apple TV', logo_path: null, display_priority: 3 },
          ],
        },
      },
    });
    expect(offers.map((o) => [o.provider.id, o.type])).toEqual([
      ['tmdb-8', 'flatrate'],
      ['tmdb-9', 'ads'],
    ]);
    expect(tmdb.mapOffers({ results: { BR: { link: 'http://inseguro', flatrate: [] } } })).toEqual(
      [],
    );
    expect(tmdb.mapOffers(undefined)).toEqual([]);
  });
});

describe('Wikidata', () => {
  it('agrupa as situações de direitos por título (resposta real gravada)', () => {
    const result = parseWikidataBindings(fixture('wikidata-movies.json'));
    const none = { anilistIds: [], malIds: [], kitsuIds: [] };
    expect(result.get('10331')).toEqual({
      qid: 'Q623051',
      copyrightStatus: [{ id: 'Q19652', label: 'domínio público' }],
      ...none,
    });
    expect(result.get('598')).toEqual({ qid: 'Q220741', copyrightStatus: [], ...none });
  });

  it('lê os ids de anime (AniList, MyAnimeList e Kitsu) sem repetir', () => {
    const binding = (anilist: string) => ({
      tmdb: { value: '1999990006' },
      item: { value: 'http://www.wikidata.org/entity/Q1' },
      anilist: { value: anilist },
      mal: { value: '11' },
      kitsu: { value: 'x' },
    });
    const result = parseWikidataBindings({ results: { bindings: [binding('5'), binding('6')] } });
    expect(result.get('1999990006')).toMatchObject({
      anilistIds: [5, 6],
      malIds: [11],
      kitsuIds: [],
    });
  });
});

describe('AniList', () => {
  const real = fixture('anilist-real-media-1.json').data.Page.media[0];

  it('converte uma obra (resposta real gravada: Cowboy Bebop)', () => {
    const media = mapAnilistMedia(real)!;
    expect(media).toMatchObject({
      id: 1,
      malId: 1,
      format: 'TV',
      season: 'spring',
      seasonYear: 1998,
      startDate: '1998-04-03',
      episodes: 26,
      titles: { romaji: 'Cowboy Bebop', native: 'カウボーイビバップ' },
      studios: [{ id: 14, name: 'Sunrise' }],
      demographics: [],
    });
    // Só animes: as adaptações em mangá ficam de fora.
    expect(media.related.map((r) => [r.relation, r.format, r.id])).toEqual([
      ['SIDE_STORY', 'MOVIE', 5],
      ['SIDE_STORY', 'SPECIAL', 17205],
      ['SUMMARY', 'SPECIAL', 4037],
    ]);
    // Temas e cenários relevantes, sem spoilers, elenco ou técnica; no máximo 8.
    expect(media.themes.map((t) => t.name)).toEqual([
      'Space',
      'Crime',
      'Travel',
      'Philosophy',
      'Found Family',
      'Noir',
      'Guns',
      'Cyberpunk',
    ]);
    const spike = media.characters.find((c) => c.name === 'Spike Spiegel')!;
    expect(spike.role).toBe('main');
    expect(spike.voices.map((v) => [v.language, v.person.name])).toEqual([
      ['ja', 'Kouichi Yamadera'],
      ['pt', 'Guilherme Briggs'],
    ]);
  });

  it('ignora o que não é anime e datas incompletas', () => {
    expect(mapAnilistMedia({ ...real, type: 'MANGA' })).toBeNull();
    expect(mapAnilistMedia({ ...real, format: 'MUSIC' })).toBeNull();
    expect(fuzzyToDate({ year: 2024, month: 4, day: null })).toBeNull();
    expect(fuzzyToDate({ year: 2024, month: 4, day: 5 })).toBe('2024-04-05');
  });

  it('separa a demografia dos temas', () => {
    const media = mapAnilistMedia({
      ...real,
      tags: [
        {
          name: 'Seinen',
          category: 'Demographic',
          rank: 90,
          isGeneralSpoiler: false,
          isMediaSpoiler: false,
          isAdult: false,
        },
        {
          name: 'Isekai',
          category: 'Theme-Fantasy',
          rank: 59,
          isGeneralSpoiler: false,
          isMediaSpoiler: false,
          isAdult: false,
        },
      ],
    })!;
    expect(media.demographics).toEqual(['Seinen']);
    expect(media.themes).toEqual([]);
  });

  it('traz erros do GraphQL como erro da fonte', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ data: null, errors: [{ message: 'Too Many Requests.', status: 429 }] }),
        {
          status: 200,
        },
      ),
    );
    const client = new AnilistClient('https://graphql.anilist.co', 'test', fetchMock);
    await expect(client.search('x')).rejects.toMatchObject({ status: 429, retryable: true });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toMatchObject({ variables: { search: 'x' } });
  });
});

describe('HttpJsonClient', () => {
  it('tenta de novo em 429 respeitando Retry-After', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('lento', { status: 429, headers: { 'retry-after': '0' } }),
      )
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const client = new HttpJsonClient({ service: 'X', userAgent: 'teste', fetch: fetchMock });
    await expect(client.get('https://exemplo.org')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('não repete erros 4xx e informa o status', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('não', { status: 404 }));
    const client = new HttpJsonClient({ service: 'X', userAgent: 'teste', fetch: fetchMock });
    await expect(client.get('https://exemplo.org')).rejects.toMatchObject({
      status: 404,
      retryable: false,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('desiste quando o servidor pede espera longa demais', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('', { status: 429, headers: { 'retry-after': '120' } }));
    const client = new HttpJsonClient({ service: 'X', userAgent: 'teste', fetch: fetchMock });
    await expect(client.get('https://exemplo.org')).rejects.toMatchObject({
      status: 429,
      retryable: true,
    });
  });

  it('interpreta Retry-After em segundos e como data', () => {
    expect(retryAfterMs('3')).toBe(3000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(retryAfterMs(null)).toBeNull();
  });
});
