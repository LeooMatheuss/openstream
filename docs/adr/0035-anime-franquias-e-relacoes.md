# ADR 0035 — Anime, formatos, relações e franquias no catálogo

- Estado: aceito (2026-12-18)
- Complementa: [ADR 0009](0009-modelo-de-catalogo-e-ids-externos.md)
- Contexto do plano: [plataforma sob demanda](../architecture/plano-sob-demanda.md), Fase 11 (P1), decisões
  A1 e A3

## Contexto

A especificação sob demanda pede animes com OVAs, ONAs e especiais, relações entre obras (sequência,
prequela, derivado, história paralela) e franquias com mais de uma ordem para assistir. O plano propunha
novos valores para `titles.kind` (`anime_series`, `anime_movie`).

O `kind` decide a **estrutura** do título em todo o sistema: séries têm temporadas e episódios, filmes não.
Ele aparece em 37 pontos (licenças por episódio, mídia, reprodução, próximo episódio, telas). Um anime
em formato de série é estruturalmente uma série; um filme de anime é um filme.

O TMDB não informa relações entre obras nem franquias; só coleções de filmes ("sagas"). O AniList informa
relações de anime, mas entra só na Fase 12.

## Decisão

- **`kind` continua `movie` ou `series`** (estrutura). Dois atributos novos em `titles`:
  - `is_anime` (booleano);
  - `format`: `tv`, `tv_short`, `ova`, `ona`, `special` para séries e `movie`, `short`, `ova`, `ona`,
    `special` para filmes, conferido por `CHECK` junto com o `kind`.
- **A fonte sugere, o painel decide**: na criação, o importador marca anime quando o título é animação com
  idioma original japonês ou produzido no Japão, e o formato pela duração (até 40 minutos é curta). Depois
  disso, a sincronização não muda mais `is_anime` nem `format` (só preenche o formato se estiver vazio).
- **Relações** em `title_relations`: uma linha `(A, B, r)` diz "B é `r` de A". Só as direções canônicas
  são gravadas (`sequel`, `spin_off`, `side_story`, `summary`, `alternative_version`); as inversas
  (`prequel`, `parent_story`, `full_story`) são derivadas na leitura. Um índice único sobre o par
  `(LEAST, GREATEST)` impede duas relações entre os mesmos títulos. A coluna `source` (`admin` ou
  `anilist`) prepara a Fase 12.
- **Franquias** são curadoria do painel: `franchises` e `franchise_titles` com ordem de lançamento e
  cronológica obrigatórias e recomendada opcional, cada uma única por franquia e numerada de 1 a n. A lista
  é sempre regravada inteira, numa transação.
- **Coleções** vêm do TMDB (`collections`, com nome e sinopse por idioma) e ficam em `titles.collection_id`.
- **Empresas, países, idiomas, palavras-chave e tags**: `companies`/`title_companies` (papel `production`;
  `animation_studio` fica para o AniList), `title_countries` (produção ou origem), `title_languages`
  (idiomas falados; o original continua em `titles.original_language`), `titles.keywords` (palavras-chave
  do TMDB, só para a busca) e `tags`/`title_tags` (temas, demografia e editoriais, com nomes por idioma).
- Toda leitura para quem assiste respeita o perfil: relacionados, coleções e franquias só mostram títulos
  publicados e dentro da classificação; uma coleção ou franquia sem nenhum título visível responde 404.

## Alternativas

- **Novos valores de `kind`** (proposta original): exigiria tratar `anime_series` como `series` em todo
  ponto que hoje decide por temporadas, e "filme de anime" e "filme" virariam caminhos diferentes para a
  mesma estrutura.
- **Tabela separada para anime**: duplicaria títulos, listas, histórico e licenças (contra o ADR 0009).
- **Relações gravadas nas duas direções**: mais simples de ler, mas permite inconsistência (A sequência de B
  e B derivado de A ao mesmo tempo).
- **Palavras-chave do TMDB como tags visíveis**: são muitas e ruidosas; ficaram só na busca.

## Consequências

- Nada que já trata séries e filmes muda. Os filtros por anime e formato (Fase 13) usam os campos novos,
  já indexados na busca (`isAnime`, `format`).
- A Fase 12 grava relações e tags com `source = 'anilist'` e estúdios com `animation_studio`, sem mexer
  no que a curadoria fez (`source = 'admin'`).
- Mudanças de anime, formato, tags, relações e franquias ficam na auditoria (`catalog.*`).
