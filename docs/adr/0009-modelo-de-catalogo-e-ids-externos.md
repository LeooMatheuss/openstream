# ADR 0009 — Modelo de catálogo e identificadores externos

- Estado: aceito (2026-12-12)

## Contexto

O catálogo reúne dados de várias fontes (TMDB, Wikidata, Internet Archive) que descrevem a mesma obra com
identificadores diferentes, e precisa continuar coerente quando uma fonte muda ou some.

## Decisão

- Um título interno (`titles`, uuid v7) é a obra; as fontes se ligam a ele por `title_external_ids`
  (`source` + `external_id` como chave primária). O TMDB usa `movie/ID` ou `tv/ID`, porque os espaços de
  ids de filme e série se sobrepõem.
- Importar é idempotente: o mesmo id externo sempre atualiza o mesmo título. Localizações, gêneros, créditos,
  ofertas do TMDB e temporadas são substituídos a cada importação; a situação editorial (publicado/oculto)
  é preservada.
- Imagens são guardadas como **referências** (`tmdb:/caminho`, `ia:identificador`) e resolvidas em URL na
  leitura. Nada é copiado para o projeto.
- Deduplicação do Internet Archive: id externo primeiro; depois similaridade de título (`pg_trgm` + Dice em
  bigramas) com o ano. Liga automaticamente com pontuação ≥ 0,9, manda para revisão humana entre 0,5 e 0,9
  (ou quando dois candidatos diferentes empatam) e descarta abaixo disso.
- Classificação indicativa: a do Brasil vinda do TMDB, mapeada para `maturity_ratings`. Títulos sem
  classificação ficam fora de perfis com limite.

## Consequências

Adicionar uma fonte é adicionar um valor em `source` e um cliente. Revisões de match ficam em
`match_candidates`, auditadas. Os dados do Wikidata sobre direitos autorais são apenas **indício** para a
revisão de licenças da Fase 3 e nunca liberam reprodução sozinhos.
