import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeTitle } from '../domain/normalize.js';

/**
 * `fetch` que responde com arquivos de fixtures em vez de chamar as APIs externas.
 * Usado pelos testes de integração e pelo comando `catalog:seed-fixtures` (fora de produção).
 * O código de mapeamento e importação é exatamente o mesmo do uso real.
 */
export function createFixtureFetch(dir: string): typeof fetch {
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const file = (name: string, fallback?: unknown) => {
    const path = join(dir, name);
    if (existsSync(path)) return json(JSON.parse(readFileSync(path, 'utf8')));
    return fallback === undefined ? json({ status_message: 'not found' }, 404) : json(fallback);
  };
  const emptyPage = { page: 1, total_pages: 0, results: [] };

  const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as unknown;

  // AniList (GraphQL): a operação vem no corpo. Cada obra é um arquivo `anilist-media-{id}.json`;
  // a busca é um mapa do texto normalizado para os resultados em `anilist-search.json`.
  const anilist = (body: string) => {
    const { query, variables } = JSON.parse(body) as {
      query: string;
      variables: { ids?: number[] | null; malIds?: number[] | null; search?: string };
    };
    if (query.includes('AnimeSearch')) {
      const searches = existsSync(join(dir, 'anilist-search.json'))
        ? (read('anilist-search.json') as Record<string, unknown[]>)
        : {};
      return json({
        data: { Page: { media: searches[normalizeTitle(variables.search ?? '')] ?? [] } },
      });
    }
    const all = readdirSync(dir)
      .filter((f) => /^anilist-media-\d+\.json$/.test(f))
      .map((f) => read(f) as { id: number; idMal: number | null });
    const media = all.filter(
      (m) =>
        (variables.ids ?? []).includes(m.id) ||
        (m.idMal !== null && (variables.malIds ?? []).includes(m.idMal)),
    );
    return json({ data: { Page: { media } } });
  };

  return async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (init?.method === 'POST' && typeof init.body === 'string' && init.body.includes('query')) {
      return anilist(init.body);
    }
    const path = url.pathname.replace(/^\/3(?=\/)/, '');
    const page = url.searchParams.get('page') ?? '1';
    let m: RegExpMatchArray | null;

    if (path.endsWith('/advancedsearch.php')) {
      return page === '1'
        ? file('internet-archive-search.json')
        : json({ response: { numFound: 0, docs: [] } });
    }
    if (path.endsWith('/sparql')) {
      const query = url.searchParams.get('query') ?? '';
      if (query.includes('P4947')) return file('wikidata-movies.json');
      if (query.includes('P4983')) return file('wikidata-series.json');
      return json({ results: { bindings: [] } });
    }
    if ((m = path.match(/^\/(movie|tv)\/(\d+)\/watch\/providers$/))) {
      // Arquivo próprio (`-watch-providers`, para simular mudança) ou o da ficha do título.
      const own = `tmdb-${m[1]}-${m[2]}-watch-providers.json`;
      if (existsSync(join(dir, own))) return file(own);
      const main = join(dir, `tmdb-${m[1]}-${m[2]}.json`);
      if (!existsSync(main)) return json({ status_message: 'not found' }, 404);
      return json(
        (JSON.parse(readFileSync(main, 'utf8')) as { 'watch/providers'?: unknown })[
          'watch/providers'
        ] ?? { results: {} },
      );
    }
    if ((m = path.match(/^\/(movie|tv)\/(\d+)\/season\/(\d+)$/))) {
      return file(`tmdb-tv-${m[2]}-season-${m[3]}.json`);
    }
    if ((m = path.match(/^\/(movie|tv)\/(popular|top_rated|changes)$/))) {
      return file(`tmdb-${m[1]}-${m[2]}-${page}.json`, emptyPage);
    }
    if ((m = path.match(/^\/(movie|tv)\/(\d+)$/))) return file(`tmdb-${m[1]}-${m[2]}.json`);
    if ((m = path.match(/^\/collection\/(\d+)$/))) {
      // Um arquivo por idioma (`-en-US`), com o idioma principal como reserva.
      const language = url.searchParams.get('language');
      const localized = `tmdb-collection-${m[1]}-${language}.json`;
      return existsSync(join(dir, localized))
        ? file(localized)
        : file(`tmdb-collection-${m[1]}.json`);
    }
    if ((m = path.match(/^\/genre\/(movie|tv)\/list$/))) return file(`tmdb-genre-${m[1]}.json`);
    if ((m = path.match(/^\/watch\/providers\/(movie|tv)$/))) {
      return file(`tmdb-providers-${m[1]}.json`);
    }
    if ((m = path.match(/^\/search\/(movie|tv)$/))) {
      const slug = normalizeTitle(url.searchParams.get('query') ?? '').replace(/\s+/g, '-');
      return file(`tmdb-search-${m[1]}-${slug}.json`, emptyPage);
    }
    return json({ status_message: `fixture ausente para ${path}` }, 404);
  };
}
