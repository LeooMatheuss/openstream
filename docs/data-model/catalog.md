# Modelo de dados — Fase 2 (Catálogo)

Migration: `apps/server/src/platform/database/migrations/0002_catalog.ts` (reversível; mantém só a extensão
`pg_trgm`). Decisões em [ADR 0009](../adr/0009-modelo-de-catalogo-e-ids-externos.md) e
[ADR 0010](../adr/0010-fila-de-tarefas-no-postgresql.md).

```
titles 1─N title_localizations         (título e sinopse por idioma)
   │   1─N title_external_ids          (tmdb · imdb · wikidata · internet_archive)
   │   N─N genres (title_genres)
   │   1─N seasons 1─N episodes
   │   N─N people (title_credits: cast/crew)
   │   1─N title_offers N─1 watch_providers
   └── N─1 maturity_ratings

match_candidates (revisão de itens do Internet Archive)   sync_runs   jobs
sessions.active_profile_id → profiles
```

## Tabelas

| Tabela                | Destaques                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `titles`              | `kind` movie/series; `status` published/hidden (oculto exige `hidden_reason`); `normalized_title` com índice trigram; imagens como referências |
| `title_localizations` | Chave `title_id` + `locale` (pt-BR e en-US como reserva)                                                                                       |
| `title_external_ids`  | Chave `source` + `external_id`: um id externo pertence a um único título; `metadata` jsonb (ex.: licença declarada no acervo)                  |
| `title_offers`        | Onde assistir por região e tipo (`flatrate`, `free`, `ads`, `rent`, `buy`); link obrigatoriamente `https`; origem `tmdb` ou `internet_archive` |
| `people`              | `tmdb_id` único; créditos com personagem (elenco) ou função (equipe)                                                                           |
| `watch_providers`     | Id textual (`tmdb-8`, `internet-archive`)                                                                                                      |
| `match_candidates`    | Item do acervo, sugestão com pontuação e situação (`pending`, `accepted`, `created`, `rejected`); decisão de quem revisou                      |
| `sync_runs`           | Cada sincronização: tipo, início/fim, situação, estatísticas, erro e quem disparou                                                             |
| `jobs`                | Fila: tipo, payload, `status`, tentativas, `run_at`, `locked_until`, `dedupe_key` único                                                        |

Datas sem hora (`release_date`, `air_date`) são lidas como texto `AAAA-MM-DD`, sem conversão de fuso.

## Fase 11: catálogo ampliado

Migration: `0010_catalog_enrichment.ts` (reversível). Decisões em
[ADR 0035](../adr/0035-anime-franquias-e-relacoes.md) e [ADR 0036](../adr/0036-trailers-incorporados.md).

```
titles ── is_anime · format · keywords[] · N─1 collections 1─N collection_localizations
   │   N─N companies (title_companies: production / animation_studio)
   │   1─N title_countries (production / origin) · 1─N title_languages
   │   N─N tags (title_tags: admin / anilist) · tags 1─N tag_localizations
   │   1─N title_videos (trailer / teaser, YouTube / Vimeo)
   │   N─N titles (title_relations: "B é r de A")
   └── N─N franchises (franchise_titles: ordem de lançamento, cronológica e recomendada)
```

| Tabela             | Destaques                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `titles`           | `is_anime`; `format` conferido com o `kind` (séries: tv, tv_short, ova, ona, special; filmes: movie, short, ova, ona, special) |
| `collections`      | `tmdb_id` único; nome e sinopse por idioma em `collection_localizations`                                                       |
| `companies`        | `tmdb_id` único; país de origem; papel na obra em `title_companies`                                                            |
| `tags`             | `slug` único; tipo `theme`, `demographic` ou `editorial`; origem (`admin`/`anilist`) em `title_tags`                           |
| `title_videos`     | Só oficiais, chave validada; ordem de exibição                                                                                 |
| `title_relations`  | Só direções canônicas (`sequel`, `spin_off`, `side_story`, `summary`, `alternative_version`); um par tem uma relação só        |
| `franchise_titles` | Cada ordem única por franquia e ≥ 1; a recomendada pode ficar vazia                                                            |

## Fase 12: animes com o AniList

Migration: `0011_anime_sources.ts` (reversível: a volta apaga as sugestões e os ids externos do AniList,
MyAnimeList e Kitsu). Decisões em [ADR 0037](../adr/0037-anilist-fonte-de-animes.md).

```
titles ── anime_season · anime_season_year · alternative_titles[] · anilist_checked_at
   │      attributes_curated · tags_curated
   │   1─N anime_media (obras do AniList; uma principal; temporada do TMDB) 1─N anime_media_relations
   │   1─N title_voice_credits N─1 people (anilist_id)
   │   N─N titles (title_relation_dismissals: relação removida no painel)
   └── title_external_ids ganha anilist · mal · kitsu; companies ganha anilist_id
```

| Tabela                      | Destaques                                                                                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `titles`                    | Temporada e ano juntos ou nenhum; até 50 nomes alternativos; `*_curated` dizem que o painel decidiu e o AniList não muda mais                        |
| `anime_media`               | Chave = id do AniList (uma obra em um título só); uma principal por título; formato, datas, nomes; `link_method` admin/wikidata/search/sequel e nota |
| `anime_media_relations`     | Relações do AniList entre obras (só anime, só os tipos usados no catálogo); base das relações entre títulos e das obras que faltam                   |
| `title_voice_credits`       | Personagem, papel (main/supporting/background) e idioma (`ja`, `pt`); único por título, pessoa, idioma e personagem                                  |
| `title_relation_dismissals` | Par em ordem (`title_a < title_b`); recolocar a relação pelo painel apaga o registro                                                                 |
| `match_candidates`          | Aceita a fonte `anilist`; `external_id` = `<id do AniList>@<título>`                                                                                 |

## Fase 13: disponibilidade e navegação

Migration: `0012_availability.ts` (reversível: a volta apaga o histórico e as ofertas indisponíveis).
Decisões em [ADR 0038](../adr/0038-disponibilidade-e-navegacao.md).

```
watch_providers ── enabled · priority_curated
titles ── offers_checked_at
title_offers ── status (available | unavailable) · checked_at · status_changed_at
title_offer_history (title_id, provider_id, region, type, change added|removed, at)
```

- "Não confirmada" é derivada: `available` com `checked_at` há mais de 14 dias.
- O histórico e as ofertas indisponíveis com mais de 2 anos são apagados pelo job
  `catalog.offers.check`.
- O índice `titles` do Meilisearch ganha `releaseDate` (`AAAAMMDD`), `originCountries` e
  `originalLanguage`; depois de atualizar, rode a reindexação.
