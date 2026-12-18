# Fixtures do catálogo

- `internet-archive-search.json` e `wikidata-movies.json`: respostas **reais** gravadas das APIs
  públicas (dezembro de 2026), usadas para testar o mapeamento e a correspondência.
- `tmdb-*.json`: escritas à mão no formato documentado da API v3 do TMDB (a API exige chave).
  Os filmes 653 e 10331 têm dados básicos reais para testar a correspondência com o Internet Archive;
  os ids 1999990001–1999990005 (faixa reservada, sem colisão com o TMDB real; pessoas e palavras-chave com ids negativos) são **títulos fictícios** usados nos testes de ponta a ponta e removidos depois.
  A coleção 1999990101 (com tradução em `-en-US`) e as produtoras 1999990201–1999990202 também são
  fictícias. Os vídeos têm chaves inventadas: os testes nunca carregam o YouTube.
