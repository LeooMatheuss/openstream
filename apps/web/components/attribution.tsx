/** Créditos exigidos pelas fontes de dados (termos de uso do TMDB e da JustWatch). */
export function Attribution() {
  return (
    <footer className="mx-auto mt-16 max-w-6xl border-t border-border px-6 py-8 text-xs text-muted">
      <p>
        Metadados de filmes e séries:{' '}
        <a
          className="underline hover:text-fg"
          href="https://www.themoviedb.org/"
          target="_blank"
          rel="noreferrer"
        >
          TMDB
        </a>
        . Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB. Informações
        de onde assistir:{' '}
        <a
          className="underline hover:text-fg"
          href="https://www.justwatch.com/"
          target="_blank"
          rel="noreferrer"
        >
          JustWatch
        </a>
        . Dados abertos do{' '}
        <a
          className="underline hover:text-fg"
          href="https://www.wikidata.org/"
          target="_blank"
          rel="noreferrer"
        >
          Wikidata
        </a>{' '}
        e acervo do{' '}
        <a
          className="underline hover:text-fg"
          href="https://archive.org/"
          target="_blank"
          rel="noreferrer"
        >
          Internet Archive
        </a>
        .
      </p>
      <p className="mt-2">
        O Open Stream não hospeda os títulos acima: os links levam aos serviços que os oferecem.
      </p>
    </footer>
  );
}
