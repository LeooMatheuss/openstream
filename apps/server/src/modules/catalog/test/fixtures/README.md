# Fixtures do catálogo

- `internet-archive-search.json` e `wikidata-movies.json`: respostas **reais** gravadas das APIs
  públicas (dezembro de 2026), usadas para testar o mapeamento e a correspondência.
- `tmdb-*.json`: escritas à mão no formato documentado da API v3 do TMDB (a API exige chave).
  Os filmes 653 e 10331 têm dados básicos reais para testar a correspondência com o Internet Archive;
  os ids 1999990001–1999990007 (faixa reservada, sem colisão com o TMDB real; pessoas e palavras-chave com ids negativos) são **títulos fictícios** usados nos testes de ponta a ponta e removidos depois.
  A coleção 1999990101 (com tradução em `-en-US`) e as produtoras 1999990201–1999990202 também são
  fictícias. Os vídeos têm chaves inventadas: os testes nunca carregam o YouTube.
- `anilist-real-media-1.json`: resposta **real** gravada do AniList (Cowboy Bebop, dezembro de 2026), usada
  no teste do mapeamento.
- `anilist-media-*.json` e `anilist-search.json`: obras **fictícias** do AniList, no formato da resposta
  real, ligadas aos animes fictícios do TMDB `tv/1999990006` (série de 2 temporadas, com
  `-season-1`/`-season-2`) e `movie/1999990007`: 1999990601 (1ª temporada) → 1999990602 (2ª) →
  1999990701 (filme), mais o OVA 1999990603 que não está no catálogo. Estúdio 1999990801 e dubladores
  1999990901–1999990903 também fictícios. `anilist-search.json` é indexado pelo texto buscado (normalizado).
- `wikidata-series.json`: resposta fictícia do Wikidata para a série, com os ids do AniList, MyAnimeList e
  Kitsu.
