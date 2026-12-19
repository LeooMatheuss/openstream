# Plano: plataforma sob demanda (filmes, séries e animes)

- Estado: **aprovado** em 2026-12-13, com as decisões D1–D6 abaixo. Nenhum código foi alterado por este plano.
- Base: a especificação "OpenFlix" de 2026-12-13, comparada com o Open Stream depois da Fase 9.

## 1. Resumo

A especificação nova descreve, em grande parte, o que o Open Stream já é: monólito modular NestJS +
PostgreSQL, catálogo unificado com TMDB, deduplicação, Meilisearch, licenças com revisão em quatro olhos,
FFmpeg com CMAF HLS/DASH, Shaka Player, perfis com controle parental, recomendações, painel completo,
segurança (OWASP, CSP, DAST, LGPD) e implantação com Docker Compose. Esse trabalho é aproveitado, não
refeito.

O que muda de verdade:

1. **Escopo só sob demanda**: a TV ao vivo (Fase 5) sai do produto.
2. **Animes como domínio próprio**: franquias, relações, OVAs/ONAs, estúdios, seiyuus, ordem de
   visualização, com AniList e Kitsu.
3. **Catálogo mais rico**: trailers, coleções, empresas, países, idiomas, roteiro, banners.
4. **Disponibilidade regional completa**: estados explícitos, data da verificação e histórico.
5. **Player avançado**: várias faixas de áudio, preferências por perfil, próximo episódio, pular abertura e
   recapitulação.
6. **Navegação por tipo** (Filmes, Séries, Animes, Documentários, Gêneros) e uma home com mais fileiras.
7. **Recomendações v2**, com mais sinais, diversidade e preparação para aprendizado de máquina.

## 2. Decisões (tomadas em 2026-12-13)

Todas seguiram a recomendação: remover o ao vivo, manter o nome Open Stream, só web, sem Jikan,
manter a pilha atual com métricas Prometheus e não afirmar cobertura total dos provedores.

| #   | Questão                                                                                                                                  | Recomendação                                                                                                                                                                                                                                                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **TV ao vivo**: a especificação proíbe; o projeto já tem canais, MediaMTX, guia XMLTV, favoritos e o Canal Demonstração.                 | **Remover por completo** (código, tabelas por migration reversível, telas, MediaMTX do Compose), com ADR que substitui os ADRs 0020 e 0021. Desligar por configuração manteria código morto e contrariaria "foco absoluto".                                                                                                     |
| D2  | **Nome "OpenFlix"**                                                                                                                      | **Manter "Open Stream"**. "-flix" remete à marca Netflix e já motivou disputas de marca; o nome atual não tem esse risco e já está no repositório, nos e-mails e na documentação.                                                                                                                                               |
| D3  | **Apps Android e Android TV (fase 11 da especificação)**: em 2026-12-13 você tirou apps nativos, login por código na TV e SDK do escopo. | **Seguir só com a web**; a API já atende apps (Bearer, OpenAPI). Se quiser voltar, a preparação seria: login por código (device flow), contratos versionados e cliente gerado.                                                                                                                                                  |
| D4  | **Jikan** (API não oficial que lê as páginas públicas do MyAnimeList)                                                                    | **Não usar**: AniList (oficial, GraphQL) e Kitsu (oficial, REST) cobrem os dados, inclusive o id do MyAnimeList, sem depender de raspagem.                                                                                                                                                                                      |
| D5  | **Pilha**: a especificação cita Nginx, MinIO, Redis e Prometheus.                                                                        | Manter **Caddy** (HTTPS automático, ADR 0027), **SeaweedFS** (ADR 0014: o MinIO comunitário deixou de distribuir binários e imagens em 2025), **Valkey** (fork compatível do Redis, licença BSD, ADR 0005) e **OpenTelemetry + Grafana**; acrescentar o endpoint `/metrics` no formato Prometheus e painéis prontos do Grafana. |
| D6  | **Cobertura dos provedores** (Netflix, Prime Video, Disney+, Max etc.)                                                                   | Os provedores não oferecem APIs públicas de catálogo. A fonte legítima é o TMDB "watch providers" (dados da JustWatch, com atribuição e uso não comercial). A interface diz a origem e a data da verificação e **nunca afirma cobertura total**.                                                                                |

## 3. O que já existe e o que falta

Legenda: ✅ pronto · 🟡 parcial · ⬜ falta · ❌ sai do escopo

| Área da especificação                                                                                           | Estado | Observação                                                                                    |
| --------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------- |
| Contas, verificação de e-mail, recuperação, sessões, dispositivos, RBAC                                         | ✅     | Fase 1                                                                                        |
| Perfis, avatar, controle parental com PIN                                                                       | ✅     |                                                                                               |
| Preferências de áudio e legenda por perfil                                                                      | ✅     | Fase P4 (ADR 0039)                                                                            |
| Filmes e séries (temporadas, episódios, elenco, gêneros, notas, classificação ClassInd)                         | ✅     | Tabela única `titles` com `kind` (ADR 0009)                                                   |
| Trailers, banners, roteiro, produtoras, países, idiomas, coleções e franquias                                   | ✅     | Fase P1 (ADRs 0035 e 0036)                                                                    |
| Animes, OVAs, ONAs, especiais, relações, ordem de visualização, estúdios, seiyuus                               | ✅     | Formato, relações e franquias na P1; estúdios, temporadas e vozes (AniList) na P2 (ADR 0037)  |
| Documentários e curtas como categoria de navegação                                                              | ✅     | Menu Documentários (gênero 99) na P3 (ADR 0038)                                               |
| TMDB, Wikidata, Internet Archive; deduplicação por IDs externos                                                 | ✅     | Fase 2                                                                                        |
| AniList, Kitsu                                                                                                  | ✅     | AniList na P2 (ADR 0037); do Kitsu, só o id: links sem região e parados desde 2018 (ADR 0038) |
| Onde assistir por região (assinatura, grátis, anúncios, aluguel, compra)                                        | ✅     | `title_offers`                                                                                |
| Estados "indisponível" e "não confirmada", data da verificação, histórico                                       | ✅     | Fase P3, com reverificação por prioridade (ADR 0038)                                          |
| Busca tolerante a erros, filtros                                                                                | ✅     | Provedor, país, idioma, ano, formato e temporada de anime na P3                               |
| Player HLS/DASH adaptativo, legendas, qualidade, velocidade, tela cheia, retomar                                | ✅     | Shaka                                                                                         |
| Várias faixas de áudio                                                                                          | ✅     | Até 8 faixas do arquivo enviado; P4 (ADR 0039)                                                |
| Próximo episódio, pular abertura e recapitulação                                                                | ✅     | Marcações no painel; P4 (ADR 0039)                                                            |
| Home: continuar, minha lista, recomendados, por gênero, grátis                                                  | ✅     |                                                                                               |
| Home: lançamentos, mais assistidos, animes da temporada, por provedor, ano, país                                | ✅     | Fase P3; "mais assistidos" só com 5 perfis ou mais                                            |
| Recomendações por conteúdo                                                                                      | ✅     | ADR 0018                                                                                      |
| Recomendações v2 (navegação, diversidade, novidades, sinais para ML)                                            | ✅     | Fase P5 (ADR 0040)                                                                            |
| Painel: usuários, catálogo, licenças, mídia, sincronização, integrações, auditoria, estatísticas, monitoramento | ✅     | Fase 6                                                                                        |
| Painel: animes, franquias, provedores, recomendações, marcações de abertura                                     | ✅     | Curadoria na P1, animes na P2, provedores na P3, marcações na P4, recomendações na P5         |
| OWASP, CSRF, SSRF, rate limit, Argon2id, auditoria, CSP, DAST, LGPD, retenção                                   | ✅     |                                                                                               |
| Docker Compose, backup, OpenTelemetry, k6                                                                       | ✅     | Fase 8                                                                                        |
| Prometheus e Grafana                                                                                            | 🟡     | Grafana via otel-lgtm; falta `/metrics` e painéis (Fase P6)                                   |
| README, instalação, API, contribuição, segurança, privacidade, política de conteúdo                             | ✅     | Revisão na Fase P6                                                                            |
| TV ao vivo, EPG, canais                                                                                         | ❌     | Removidos na Fase P0 ([ADR 0034](../adr/0034-plataforma-somente-sob-demanda.md))              |
| IPTV, DLNA, rede local, servidor doméstico                                                                      | ❌     | Nunca implementados                                                                           |

## 4. Arquitetura

O desenho atual se mantém: monólito modular com worker separado, fila e outbox no PostgreSQL, Valkey para
cache e limites, Meilisearch para busca, S3 para mídia (ADRs 0001, 0004, 0010).

```mermaid
flowchart LR
  subgraph Clientes
    WEB[Site Next.js / PWA]
    ADM[Painel Next.js]
  end
  subgraph Servidor
    API[API NestJS<br/>REST + OpenAPI]
    WRK[Worker<br/>outbox, fila, manutenção]
  end
  PG[(PostgreSQL)]
  VK[(Valkey)]
  MS[(Meilisearch)]
  S3[(S3 / SeaweedFS)]
  FF[[FFmpeg]]
  subgraph Fontes externas
    TMDB[TMDB + JustWatch]
    AL[AniList]
    KT[Kitsu]
    WD[Wikidata]
    IA[Internet Archive]
  end
  WEB --> API
  ADM --> API
  API --> PG & VK & MS & S3
  WRK --> PG & MS & S3
  WRK --> FF
  WRK --> TMDB & AL & KT & WD & IA
  CDN[CDN / Caddy] --> WEB
  WEB -. segmentos com token .-> API
```

### Módulos

| Módulo                                    | Muda?     | O que entra                                                                                                               |
| ----------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------- |
| `identity`                                | pouco     | preferências de áudio e legenda no perfil                                                                                 |
| `catalog`                                 | **muito** | anime, franquias, relações, coleções, empresas, países, idiomas, vídeos (trailers), estado de disponibilidade e histórico |
| `catalog/sources`                         | **muito** | clientes AniList e Kitsu, correspondência entre fontes                                                                    |
| `licensing`                               | não       |                                                                                                                           |
| `media`                                   | médio     | várias faixas de áudio, marcações (abertura, recapitulação, créditos)                                                     |
| `playback`                                | médio     | próximo episódio, marcações no início da sessão                                                                           |
| `experience`                              | médio     | recomendações v2, sinais de navegação                                                                                     |
| `live`                                    | **sai**   | (D1)                                                                                                                      |
| `moderation`, `stats`, `reports`, `audit` | pouco     | estatísticas por tipo e provedor                                                                                          |

## 5. Modelo de dados

### Correspondência com as entidades pedidas

A especificação lista tabelas separadas por tipo (`movies`, `series`, `anime`). O projeto usa uma tabela
única `titles` com `kind` (ADR 0009). Assim, um título visto em várias fontes vira um registro só, a busca
tem um índice só, e listas, histórico e licenças apontam para um único tipo de chave. Proposta: manter
esse modelo e ampliar `kind` e os detalhes.

| Pedido                                                             | Hoje / proposta                                                                                                                    |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| users, profiles, roles, permissions, sessions, devices, audit_logs | ✅ mesmos nomes                                                                                                                    |
| movies, series, anime                                              | `titles.kind` continua `movie`/`series`; **novos** `is_anime` e `format` (TV, OVA, ONA, especial, filme, curta), ADR 0035          |
| seasons, episodes                                                  | ✅; mais `episode_type` (normal, especial, recapitulação) e arco                                                                   |
| anime_relations                                                    | **novo** `title_relations` (sequência, prequel, derivado, história paralela, resumo, versão alternativa)                           |
| franchises                                                         | **novo** `franchises` e `franchise_titles` (ordem de lançamento, cronológica e recomendada)                                        |
| collections                                                        | **novo** `collections` (coleções do TMDB)                                                                                          |
| genres, categories                                                 | ✅ `genres`; **novo** `tags` para demografia (shounen, seinen…), temas e categorias editoriais                                     |
| people, cast_members                                               | ✅ `people`, `title_credits`; mais idioma da dublagem (seiyuu e dublagem brasileira) e créditos por episódio                       |
| production_companies, countries, languages                         | **novas** `companies` (produtoras e estúdios) e `title_companies`; `title_countries` e `title_languages` (códigos ISO)             |
| content_providers, provider_content, streaming_availability        | ✅ `watch_providers` e `title_offers`; **novas** colunas `status`, `checked_at` e tabela `title_offer_history`                     |
| media_assets, media_files, media_streams, subtitles, audio_tracks  | ✅ `media_assets` (com renditions) e `text_tracks`; **novas** `audio_tracks` e `media_markers` (abertura, recapitulação, créditos) |
| watch_history, watch_progress, favorites, ratings                  | ✅ `playback_progress`, `profile_list_items`, `title_ratings`                                                                      |
| recommendations                                                    | **nova** `profile_recommendations` (pré-calculada pelo worker, com motivo)                                                         |
| content_licenses, license_documents                                | ✅ `licenses`, `license_documents`                                                                                                 |
| (novo) vídeos                                                      | `title_videos` (trailers e teasers do TMDB, só links oficiais do YouTube/Vimeo)                                                    |
| (novo) fontes de anime                                             | `title_external_ids` ganha `anilist`, `kitsu`, `mal` (só o id, para correspondência)                                               |

### Diagrama das entidades novas e das que mudam

```mermaid
erDiagram
  titles ||--o{ title_relations : "origem"
  titles ||--o{ title_relations : "destino"
  franchises ||--o{ franchise_titles : contem
  titles ||--o{ franchise_titles : participa
  collections ||--o{ titles : agrupa
  titles ||--o{ title_companies : ""
  companies ||--o{ title_companies : ""
  titles ||--o{ title_countries : ""
  titles ||--o{ title_languages : ""
  titles ||--o{ title_tags : ""
  tags ||--o{ title_tags : ""
  titles ||--o{ title_videos : trailers
  titles ||--o{ title_offers : "onde assistir"
  title_offers ||--o{ title_offer_history : mudancas
  watch_providers ||--o{ title_offers : ""
  media_assets ||--o{ audio_tracks : ""
  media_assets ||--o{ text_tracks : ""
  media_assets ||--o{ media_markers : "abertura, recap, créditos"
  profiles ||--o{ profile_recommendations : ""
  titles ||--o{ profile_recommendations : ""

  titles {
    uuid id PK
    text kind "movie, series"
    bool is_anime
    text format "tv, ova, ona, special, movie, short"
    text anime_season "inverno-2026"
    uuid collection_id FK
  }
  title_relations {
    uuid from_title_id FK
    uuid to_title_id FK
    text relation "sequel, prequel, spin_off..."
  }
  franchise_titles {
    uuid franchise_id FK
    uuid title_id FK
    int release_order
    int chronological_order
    int recommended_order
  }
  title_offers {
    uuid title_id FK
    text provider_id FK
    char region
    text type
    text status "available, unavailable, unconfirmed"
    timestamptz checked_at
  }
  title_offer_history {
    bigint id PK
    uuid title_id FK
    text provider_id
    char region
    text change "added, removed, type_changed"
    timestamptz at
  }
  media_markers {
    uuid asset_id FK
    text kind "intro, recap, credits"
    numeric start_s
    numeric end_s
    text source "admin, detected"
  }
  audio_tracks {
    uuid asset_id FK
    text language
    text label
    bool is_default
  }
```

Regras que continuam valendo: chaves UUIDv7, `CHECK` nos domínios, `ON DELETE` explícito, índices
parciais para consultas quentes, migrations reversíveis (ADR 0002), tipos mantidos à mão no `schema.ts`.

### Deduplicação entre fontes

1. Correspondência por IDs externos: TMDB ↔ IMDb ↔ Wikidata ↔ AniList/MAL. AniList expõe o id do MAL e o
   Wikidata liga TMDB, MAL e AniList.
2. Sem ID em comum: título normalizado + ano + tipo + duração, com nota de confiança. Correspondência
   segura liga sozinha; a duvidosa vai para a revisão do painel (o mecanismo atual, `match_candidates`).
3. Animes de várias temporadas: no AniList, cada temporada é uma "mídia"; no TMDB, é uma série com
   temporadas. A proposta é guardar a série do TMDB como título e as mídias do AniList como relações
   ligadas às temporadas, para não duplicar no catálogo.

### Cache, busca, backup e crescimento

- **Cache**: Valkey para detalhes de título e home por perfil (TTL curto, invalidados pela outbox na
  mudança); `Cache-Control` público nas imagens; segmentos imutáveis na CDN.
- **Busca**: Meilisearch com novos campos filtráveis (tipo, formato, provedor, país, idioma, ano, temporada
  de anime, tags).
- **Backup**: o atual (ADR 0031); retenção nova para `title_offer_history` (2 anos) em
  `data-retention.md`.
- **Crescimento**: com milhões de ofertas, particionar `title_offer_history` por mês (como `audit_logs`);
  réplica de leitura do PostgreSQL para o catálogo; Meilisearch com índice por idioma se necessário.

## 6. Integrações

| Fonte                        | Uso                                                                                             | Termos e limites                                                                    | Teste                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| TMDB (existente)             | filmes, séries, elenco, imagens, trailers, coleções, empresas, provedores por região            | gratuito, não comercial, atribuição; ~50 req/s                                      | fixtures gravadas + teste com chave real opcional |
| AniList (novo)               | animes: formatos, temporadas de lançamento, relações, estúdios, staff, seiyuus, tags, id do MAL | GraphQL público, 30 req/min (90 no valor publicado), uso não comercial sem cadastro | respostas gravadas da API real                    |
| Kitsu                        | só o id, via Wikidata (os links de streaming não têm região; ADR 0038)                          | JSON:API público                                                                    | respostas gravadas                                |
| Wikidata (existente)         | ponte entre IDs e situação de direitos                                                          | CC0                                                                                 | existente                                         |
| Internet Archive (existente) | obras abertas reproduzíveis                                                                     | licença por item                                                                    | existente                                         |

Nenhuma integração toca vídeo de terceiros: catálogo nunca vira reprodução. Reproduzir continua exigindo
licença aprovada e arquivo próprio (ADR 0015 e 0024).

## 7. Riscos

| Risco                                    | Efeito                                          | Mitigação                                                                                       |
| ---------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Termos do TMDB e AniList (não comercial) | operação comercial exige contrato               | ADR 0007; aviso no painel de integrações                                                        |
| Disponibilidade defasada                 | usuário encontra um título que saiu do provedor | `checked_at` visível; reverificação priorizada pelo acesso                                      |
| Duplicatas anime TMDB × AniList          | títulos repetidos                               | regra 3 da deduplicação + revisão manual                                                        |
| Marcações de abertura sem fonte pública  | "pular abertura" só onde marcado                | marcação pelo painel; detecção automática (áudio repetido entre episódios) como etapa posterior |
| Remoção do ao vivo                       | perda de função entregue                        | decisão D1 explícita; migration reversível; ADR                                                 |
| Várias faixas de áudio                   | conversão mais longa e mais armazenamento       | faixas só quando o original as tiver; AAC estéreo                                               |
| Volume de dados de disponibilidade       | tabela grande                                   | particionamento e retenção                                                                      |

## 8. Roadmap

As fases continuam a numeração atual. Cada fase é um PR de develop para main, com testes de unidade,
integração e E2E, ADRs, e só é dada como pronta com a cadeia inteira verificada.

| Fase        | Nome                        | Entregas                                                                                                                                                                                                                                                                                                                                              | Depende de |
| ----------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **P0 (10)** | Escopo sob demanda          | Remoção do ao vivo (D1): módulo `live`, telas, MediaMTX, `demo:live`, canal da demonstração; ADR 0034 substitui 0020, 0021 e 0022 (SSRF, que só servia ao ao vivo); nome conforme D2. **Concluída.**                                                                                                                                                  | —          |
| **P1 (11)** | Catálogo ampliado           | **Concluída.** Anime e `format` (ADR 0035, sem novos valores de `kind`), relações, franquias com as três ordens, coleções, empresas, países, idiomas, tags, trailers, roteiro; importação desses dados do TMDB; páginas de franquia e coleção                                                                                                         | P0         |
| **P2 (12)** | Animes                      | **Concluída.** Cliente AniList, correspondência TMDB↔AniList↔MAL (Wikidata, busca com revisão, continuações), temporadas de lançamento, estúdios, vozes japonesas e brasileiras, demografia e temas; página Animes no painel com revisão e obras que faltam (ADR 0037). O cliente do Kitsu foi para a P3                                              | P1         |
| **P3 (13)** | Disponibilidade e navegação | **Concluída** (ADR 0038). Estados de disponibilidade, `checked_at`, histórico, reverificação (links do Kitsu descartados: sem região e parados desde 2018); filtros por provedor, país, idioma, ano, tipo; menus Filmes, Séries, Animes, Documentários, Gêneros; home com lançamentos, mais assistidos, animes da temporada, por provedor, ano e país | P1, P2     |
| **P4 (14)** | Player avançado             | **Concluída** (ADR 0039). Várias faixas de áudio no pipeline; preferências de áudio e legenda por perfil; próximo episódio com contagem; marcações de abertura, recapitulação e créditos (painel) e botões de pular                                                                                                                                   | —          |
| **P5 (15)** | Recomendações v2            | **Concluída** (ADR 0040). Sinais de navegação (consentidos, LGPD), avaliações, novidades, diversidade (sem repetir), `profile_recommendations` pré-calculadas com motivo, exportação de dados de treino anonimizados para ML futuro; ajustes no painel                                                                                                | P3         |
| **P6 (16)** | Operação e publicação       | `/metrics` Prometheus e painéis Grafana, revisão de README, guias, política de conteúdo e privacidade; revisão de segurança e DAST; demonstração com animes e séries abertos                                                                                                                                                                          | P0–P5      |

Fase da especificação → onde está: 1 e 2 → Fase 1 ✅ · 3 → Fase 2 ✅ + P1/P2 · 4 → Fase 2 ✅ + P2 ·
5 → Fase 2 ✅ + P3 · 6 → Fase 3 ✅ + P4 · 7 → Fase 4 ✅ + P3 · 8 → Fase 4 ✅ + P5 · 9 → Fase 6 ✅ ·
10 → Fase 8 ✅ + P6 · 11 → D3.

## 9. Próximo passo

As fases P0 ([ADR 0034](../adr/0034-plataforma-somente-sob-demanda.md)), P1
([ADR 0035](../adr/0035-anime-franquias-e-relacoes.md), [ADR 0036](../adr/0036-trailers-incorporados.md)) e P2
([ADR 0037](../adr/0037-anilist-fonte-de-animes.md)) estão concluídas. Na P1, o anime virou atributo (`is_anime` e
`format`) em vez de novos valores de `kind`, para não mudar o tratamento de séries e filmes. Na P2, as
temporadas do AniList ficaram ligadas às temporadas do título do TMDB, sem criar títulos só do AniList, e a
revisão das sugestões do AniList ficou na página **Animes** do painel, e não como um filtro de fonte na
revisão do acervo. A P3 ([ADR 0038](../adr/0038-disponibilidade-e-navegacao.md)) também está concluída: o
cliente do Kitsu não foi feito, porque os links de streaming dele não têm região e estão parados desde 2018. A P4 ([ADR 0039](../adr/0039-player-avancado.md)) também está concluída, com
marcações manuais no painel (sem detecção automática de abertura). A P5
([ADR 0040](../adr/0040-recomendacoes-v2.md)) também está concluída: sinais de navegação só com
consentimento do perfil, recomendações pré-calculadas pelo worker com motivo e exportação anonimizada
para treino. Próximo: detalhar a Fase P6 e apresentar o plano dela antes de implementar.
