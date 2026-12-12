# ADR 0011 — Busca com Meilisearch

- Estado: aceito (2026-12-12)

## Decisão

Meilisearch (licença MIT, binário único) como índice de busca do catálogo, acessado por um cliente `fetch`
próprio, sem SDK. O PostgreSQL continua sendo a fonte da verdade:

- toda mudança em um título grava `search.index_title` na outbox ([ADR 0004](0004-outbox-transacional.md)); o
  worker atualiza ou remove o documento;
- `search:reindex` (CLI e painel) recria o índice a partir do banco;
- títulos ocultos são removidos do índice; o limite de idade do perfil é um filtro no próprio índice
  (`maturityAge`), nunca só na interface;
- tolerância a erros de digitação e prefixos é a do próprio Meilisearch; títulos originais e em outros
  idiomas (`otherTitles`) e nomes do elenco também são pesquisáveis.

## Alternativas

Busca só no PostgreSQL (`pg_trgm`/`tsvector`): suficiente para o painel, mas sem tolerância a erros e
relevância comparáveis em pt-BR. OpenSearch: pesado demais para quem instala o projeto em casa.

## Consequências

Mais um serviço na stack (Compose já o inclui). Se o Meilisearch estiver fora do ar, a busca responde
503 `SEARCH_UNAVAILABLE` e o restante do catálogo continua funcionando.
