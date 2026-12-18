import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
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

describe('Wikidata', () => {
  it('agrupa as situações de direitos por título (resposta real gravada)', () => {
    const result = parseWikidataBindings(fixture('wikidata-movies.json'));
    expect(result.get('10331')).toEqual({
      qid: 'Q623051',
      copyrightStatus: [{ id: 'Q19652', label: 'domínio público' }],
    });
    expect(result.get('598')).toEqual({ qid: 'Q220741', copyrightStatus: [] });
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
