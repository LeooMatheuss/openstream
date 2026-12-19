# API

- Base: `http://localhost:4000/v1` (saúde em `/health/live` e `/health/ready`, sem prefixo).
- Documentação interativa: `http://localhost:4000/docs` com `SWAGGER_ENABLED=true`.
- Especificação versionada: [`packages/api-client/openapi.json`](../packages/api-client/openapi.json).
- Cliente TypeScript: `@openstream/api-client` (tipos gerados; renova a sessão automaticamente em 401).

## Autenticação

| Cliente         | Como                                                                                                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navegador       | `POST /v1/auth/login` define cookies `HttpOnly` (`os_at`, `os_rt`, `os_auth`, `os_did`). Requisições com `credentials: 'include'`. Escritas precisam vir de uma origem em `CORS_ORIGINS` |
| App nativo / TV | `POST /v1/auth/login` com `"delivery": "body"` retorna `accessToken` e `refreshToken`. Use `Authorization: Bearer <accessToken>` e `POST /v1/auth/refresh` com `{"refreshToken": "..."}` |

## Erros

Formato `application/problem+json` (RFC 9457) com `code` estável para os clientes:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "code": "WEAK_PASSWORD",
  "detail": "A senha deve ter ao menos 10 caracteres.",
  "errors": [{ "field": "password", "messages": ["A senha deve ter ao menos 10 caracteres."] }],
  "requestId": "…"
}
```

Códigos da reprodução e das licenças (Fase 3): `NOT_LICENSED` (403), `STREAM_LIMIT_REACHED` (409),
`EPISODE_REQUIRED`, `EPISODE_NOT_ALLOWED`, `EPISODE_NOT_FOUND`, `TITLE_NOT_FOUND`, `PLAYBACK_REVOKED` e
`PLAYBACK_ENDED` (410), `PLAYBACK_DENIED` (403 na entrega), `LICENSE_INVALID_STATE` (409), `LICENSE_INCOMPLETE`,
`SECOND_REVIEWER_REQUIRED` (403), `REVIEW_NOTE_REQUIRED`, `REVOKE_REASON_REQUIRED`, `INVALID_LICENSE_PERIOD`,
`CC_VARIANT_REQUIRED`, `DOCUMENT_EMPTY`, `DOCUMENT_TOO_LARGE`, `DOCUMENT_TYPE_NOT_ALLOWED`,
`MEDIA_TYPE_NOT_ALLOWED`, `MEDIA_TOO_LARGE`, `MEDIA_BUSY`, `MEDIA_ARCHIVED`, `UPLOAD_NOT_IN_PROGRESS`,
`UPLOAD_INCOMPLETE`, `PART_OUT_OF_RANGE`, `PART_SIZE_MISMATCH`, `PART_EMPTY`, `SUBTITLE_INVALID`,
`SUBTITLE_TOO_LARGE`, `ARCHIVE_ITEM_NOT_LINKED`, `INVALID_CONTENT_TYPE`, `PAYLOAD_TOO_LARGE` (413).
Título ou episódio sem vídeo pronto responde `NOT_FOUND`.

Códigos da administração (Fase 6): `INVALID_TERRITORIES`, `SUSPEND_REASON_REQUIRED`, `LICENSE_INVALID_STATE` (409, ex.: suspender o que não está aprovado), `CONTENT_URL_INVALID`, `CONTENT_NOT_FOUND`, `GOOD_FAITH_REQUIRED`, `MODERATION_CLOSED` (409), `MODERATION_ACTION_ACTIVE` (409), `ACTION_REASON_REQUIRED`, `NO_PLAYABLE_LICENSE` (409), `NO_ACTION` (409), `NOTE_REQUIRED`, `RESOLUTION_NOTE_REQUIRED`, `INVALID_PERIOD`.

Códigos do catálogo (Fase 2): `PROFILE_NOT_SELECTED` (409: escolha um perfil antes), `SEARCH_UNAVAILABLE` (503),
`HIDDEN_REASON_REQUIRED`, `TMDB_NOT_CONFIGURED`, `TMDB_IMPORT_FAILED`, `TMDB_IMPORT_REJECTED`,
`MATCH_ALREADY_RESOLVED`, `MATCH_TARGET_REQUIRED`.

Códigos da Fase 1: `VALIDATION_FAILED`, `WEAK_PASSWORD`, `INVALID_CREDENTIALS`, `EMAIL_NOT_VERIFIED`,
`ACCOUNT_BLOCKED`, `ACCOUNT_TEMPORARILY_LOCKED`, `RATE_LIMITED`, `INVALID_TOKEN`, `INVALID_CURRENT_PASSWORD`,
`REGISTRATION_DISABLED`, `PROFILE_LIMIT_REACHED`, `PROFILE_NAME_TAKEN`, `LAST_PROFILE`,
`KIDS_PROFILE_NEEDS_RATING`, `INVALID_MATURITY_RATING`, `INVALID_PIN`, `UNKNOWN_ROLE`, `LAST_ADMIN`,
`CANNOT_BLOCK_SELF`, `INVALID_SETTING_VALUE`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`.

## Limites de taxa (por IP)

| Rota                                                                | Limite                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------- |
| `auth/login`                                                        | 10 por minuto (+ bloqueio da conta após 5 falhas em 15 min) |
| `auth/register`, `auth/resend-verification`, `auth/forgot-password` | 5 por hora                                                  |
| `auth/reset-password`, `auth/verify-email`                          | 10 e 20 por hora                                            |
| `auth/refresh`                                                      | 60 por minuto                                               |
| Seleção de perfil com PIN                                           | 5 tentativas por perfil a cada 15 min                       |
| `search`                                                            | 120 por minuto                                              |
| `admin/catalog/tmdb/search`, `admin/catalog/import`                 | 60 e 30 por minuto                                          |
| `playback/sessions` (início) e batimento                            | 30 por minuto cada                                          |
| `admin/media/:id/parts/:n`                                          | 600 por minuto                                              |
| `reports` (denúncias)                                               | 20 por hora                                                 |
| `takedown-requests` e `takedown-requests/confirm`                   | 5 e 20 por hora                                             |

Ao exceder: `429` com cabeçalho `Retry-After`.

## Endpoints da Fase 1

`auth/*` (register, verify-email, resend-verification, login, refresh, logout, forgot-password, reset-password),
`me` (GET/PATCH, password, deletion, sessions), `me/profiles` (CRUD e select), `maturity-ratings`,
`admin/users` (lista, detalhe, block, unblock, roles, sessions), `admin/roles`, `admin/audit-logs`, `admin/settings`.
Detalhes de cada um no OpenAPI.

## Endpoints da Fase 2

Exigem um perfil escolhido na sessão ([ADR 0012](adr/0012-perfil-ativo-na-sessao.md)); a classificação
indicativa do perfil é aplicada no servidor (título acima do limite responde 404):
`catalog/home` ("Continuar assistindo" e fileiras, personalizadas na Fase 4), `titles/:id`, `titles/:id/seasons/:number`, `people/:id`,
`search` (`q`, `kind`, `genreId`, `providerId`, `free`, paginação), `genres`, `watch-providers`.

Painel (`catalog.read` / `catalog.manage`): `admin/catalog/titles` (lista, detalhe, `status`),
`admin/catalog/tmdb/search`, `admin/catalog/import`, `admin/catalog/sync` (GET visão geral, POST dispara —
responde 202), `admin/catalog/matches` (lista e `resolve`).

Imagens vêm como URLs absolutas das fontes (`image.tmdb.org`, `archive.org`).

## Endpoints da Fase 3

Quem assiste (perfil escolhido): `playback/sessions` (POST inicia; `:id/heartbeat` a cada 15 s;
`:id/stop`). `titles/:id` ganha `playback` (disponível, licença, atribuição, retomada) e os episódios de
`titles/:id/seasons/:number` ganham `playable`, `progressSeconds` e `completed`.

Entrega ao player, fora do OpenAPI: `GET stream/{token}/{assetId}/{arquivo}`, sem cookie, autorizada pelo
token assinado ([ADR 0017](adr/0017-sessoes-de-reproducao-e-tokens.md)).

Painel: `admin/licenses` (lista, criação, detalhe, edição, `submit`, `review`, `revoke`, documentos) com
`licenses.read` / `licenses.manage` / `licenses.approve`; `admin/media` (lista por título, detalhe, pôster,
`uploads`, partes, `complete`, `archive-imports`, exclusão, legendas) com `catalog.read` / `media.manage`.
Arquivos (documentos, partes, legendas) vão como corpo `application/octet-stream`.

## Endpoints da Fase 4

Todos por perfil escolhido (`PROFILE_NOT_SELECTED` sem perfil); escritas limitadas a 120 por minuto
(`experience.write`). Título fora da classificação do perfil responde `NOT_FOUND`.

- `catalog/home`: `continueWatching` (retomar ou próximo episódio, com posição e duração) e `rows`
  (Minha lista, Assista no Open Stream, Recomendados, Porque você assistiu — `sourceTitle` —, gerais).
- `me/list` (GET), `me/list/:titleId` (PUT adiciona, DELETE remove; até 500 — `LIST_FULL`, 409).
- `me/titles/:titleId`: estado pessoal do título (`inMyList`, `rating`, `notInterested` desde a Fase 15).
- `me/ratings/:titleId`: PUT `{ "rating": "love" | "like" | "dislike" }` (`love` desde a Fase 15),
  DELETE limpa.
- `me/continue-watching/:titleId` (DELETE): tira da fileira até a próxima reprodução.
- `me/history` (GET paginado; DELETE apaga tudo), `me/history/:entryId` (DELETE).
- `me/search-history` (GET as 20 mais recentes; POST `{ "query" }` registra a busca enviada; DELETE
  apaga tudo), `me/search-history/:id` (DELETE).

Idioma: `PATCH me` aceita `locale` e o perfil, `preferredLocale` (`pt-BR` ou `en-US`); títulos e sinopses
vêm no idioma do perfil quando a fonte tem tradução ([ADR 0019](adr/0019-idiomas-com-next-intl.md)).

## Endpoints da Fase 11 (catálogo ampliado)

Quem assiste (perfil escolhido; títulos ocultos ou acima da classificação nunca aparecem):

- `titles/:id` ganha `isAnime`, `format`, `collection`, `franchises` (com a posição e o total), `related`
  (`relation` diz o que o outro título é deste: `sequel`, `prequel`, `spin_off`, `parent_story`,
  `side_story`, `summary`, `full_story`, `alternative_version`), `companies`, `productionCountries`,
  `originCountries`, `spokenLanguages`, `tags` e `videos` (trailers do YouTube/Vimeo, [ADR 0036](adr/0036-trailers-incorporados.md)).
- `collections/:id`: coleção do TMDB com os filmes em ordem de lançamento.
- `franchises/:id?order=release|chronological|recommended`: títulos na ordem pedida, com `position`
  entre os visíveis e `hasRecommendedOrder`.
- `search` encontra também por tags e palavras-chave do TMDB.

Coleção ou franquia sem nenhum título visível para o perfil responde `NOT_FOUND`.

Painel (`catalog.read` para ler, `catalog.manage` para mudar; toda mudança vai para a auditoria):

- `admin/catalog/titles/:id/curation` (GET), `…/attributes` (PATCH `{ isAnime, format }`; formato
  incompatível com o tipo responde `INVALID_FORMAT`), `…/tags` (PUT `{ tagIds }`),
  `…/relations` (POST `{ otherTitleId, relation }`; par já relacionado responde `RELATION_EXISTS`, 409) e
  `…/relations/:otherId` (DELETE).
- `admin/catalog/tags` (GET, POST) e `admin/catalog/tags/:id` (PATCH, DELETE).
- `admin/catalog/franchises` (GET, POST), `admin/catalog/franchises/:id` (GET, PATCH, DELETE) e
  `…/titles` (PUT `{ entries: [{ titleId, releaseOrder, chronologicalOrder, recommendedOrder?, note? }] }`:
  regrava a lista; ordens fora da sequência 1..n respondem `INVALID_FRANCHISE_ORDER`).
- `admin/catalog/collections` (GET) e `…/:id/import-missing` (POST: importa do TMDB os filmes da coleção
  que faltam; mesmo limite de `admin/catalog/import`).

## Endpoints da Fase 12 (animes com o AniList)

Quem assiste:

- `titles/:id` ganha `anime` (`season`: `winter|spring|summer|fall`, `seasonYear`, até 5
  `alternativeTitles`, `source: "anilist"` e `sourceUrl` para o crédito; `null` sem ligação ao AniList) e
  `voices` (personagem, nome nativo, papel `main|supporting|background`, idioma `ja|pt` e a pessoa). Os
  `externalLinks` podem trazer `anilist`, `mal` e `kitsu`.
- `people/:id` ganha `voiceCredits`: títulos em que a pessoa dubla, com personagem e idioma, respeitando o
  perfil.
- `search` encontra também pelos nomes alternativos (romaji, inglês) e pelas vozes de personagens
  principais; o índice tem `animeSeason` (ex.: `2024-spring`) e `animeSeasonYear` filtráveis.

Painel (`catalog.read` para ler, `catalog.manage` para mudar; [ADR 0037](adr/0037-anilist-fonte-de-animes.md)):

- `admin/catalog/anime` (GET, `?q=&status=linked|review|unmatched|pending&page=&pageSize=`) e
  `admin/catalog/anime/:titleId` (GET: obras ligadas, sugestões em revisão com o título que já tem a
  obra, números de temporada e obras relacionadas que faltam no catálogo).
- `…/:titleId/links` (POST `{ anilistId, seasonNumber? }`; obra já ligada a outro título responde
  `ANIME_MEDIA_LINKED`, 409; fonte desligada, `ANILIST_DISABLED`, 409; erro do AniList,
  `ANILIST_FAILED`, 400), `…/:titleId/links/:anilistId` (PATCH `{ seasonNumber }`, temporada inexistente
  responde `ANIME_SEASON_INVALID`; DELETE desliga e a obra não volta sozinha).
- `admin/catalog/anime/candidates/:id/resolve` (POST `{ action: "accept" | "reject" }`) e
  `…/:titleId/refresh` (POST: liga ou atualiza na hora; responde `outcome` e o detalhe). As chamadas que
  consultam o AniList têm limite de 10 por minuto.
- `admin/catalog/titles/:id/tags` (PUT) passa a gravar a lista completa: tags fora da lista saem (também
  as do AniList) e o título fica com tags decididas no painel (`tagsCurated`). `…/attributes` marca
  `attributesCurated`. Relação removida pelo painel não volta pelo AniList.
- `admin/catalog/sync` (POST `{ kind: "anilist" }`) roda a sincronização do AniList.

## Endpoints da Fase 14 (player avançado)

Quem assiste ([ADR 0039](adr/0039-player-avancado.md)):

- `playback/sessions` (POST) responde também `audioTracks` (`language` ISO 639 ou `und`, `label`,
  `isDefault`), `markers` (`intro|recap|credits` com `startSeconds` e `endSeconds`), `preferences` já
  resolvidas (`audioLanguage`: a do perfil ou o idioma original; `subtitleMode`: `off|auto|always`;
  `subtitleLanguage`: a do perfil ou o idioma dele; `autoplayNext`) e `nextEpisode`
  (`seasonNumber`, `episodeNumber`, `name`; `null` em filmes e no último episódio com vídeo).
- `me/profiles` (POST e PATCH) aceita `audioLanguage` (`pt`, ou `null` para o original),
  `subtitleMode`, `subtitleLanguage` (`null` para o idioma do perfil) e `autoplayNext`; o perfil
  responde `playback` com esses campos. Entram na cópia dos dados (`me/data-export`).

Painel (`media.manage`):

- `admin/media/:id` traz `audioTracks` (com `position` e `channels`), `markers` e `canReprocess`.
- `admin/media/:id/audio-tracks` (PUT `{ tracks: [{ position, language, label?, isDefault }] }`, todas as
  faixas e uma principal; `AUDIO_TRACKS_MISMATCH` e `AUDIO_DEFAULT_REQUIRED`, 400; vídeo não pronto,
  `MEDIA_NOT_READY`, 409). Reescreve os manifestos.
- `admin/media/:id/markers` (PUT `{ markers: [{ kind, startSeconds, endSeconds }] }`, lista completa;
  `MARKERS_INVALID`, 400).
- `admin/media/:id/reprocess` (POST, 10 por minuto): cria uma versão nova a partir do original
  (`MEDIA_BUSY`, 409, se já há uma na fila).

## Endpoints da Fase 15 (recomendações v2)

Quem assiste ([ADR 0040](adr/0040-recomendacoes-v2.md)):

- `catalog/home`: fileiras pessoais `recommended`, `new-for-you` e `because-watched`, sem título repetido
  entre elas; `recommended` e `new-for-you` trazem `reasons` (`titleId`, `kind` —
  `loved|liked|watched|listed|viewed|person|studio|franchise|collection` — e `name`, no idioma do perfil).
- `me/ratings/:titleId`: PUT aceita também `"love"` (amei). `me/titles/:titleId` responde
  `notInterested`.
- `me/not-interested/:titleId` (PUT marca, DELETE desfaz): tira o título das recomendações do perfil.
- `me/signals` (POST `{ titleId, kind: "view" | "trailer" | "search_click" }`, 240 por minuto): responde
  `{ recorded }`; sem consentimento do perfil (ou em perfil infantil), `recorded: false` e nada é
  guardado.
- `me/profiles` (POST e PATCH) aceita `browseSignals` (consentimento; `KIDS_PROFILE_NO_BROWSE_SIGNALS`,
  400, em perfil infantil); desligar apaga os sinais. O perfil responde `browseSignals`.
- `playback/sessions` (POST) aceita `origin` (`^[a-z0-9_-]{1,40}$`, a fileira da home).
- `me/data-export` traz, por perfil, `browseSignals`, `browseSignalsConsentAt`, `browsingSignals`,
  `notInterested` e `recommendations`; avaliações com "amei".

Painel (`reports.read` para consultar; `recommendations.manage` para o resto):

- `admin/recommendations` (GET): `profiles` (total, calculados, com recomendações, aguardando recálculo,
  com consentimento, último cálculo), `coverage`, `origins` (reproduções e perfis por fileira em 30 dias),
  `exclusions`, `weights` e `defaults`.
- `admin/recommendations/weights` (PUT, todos os pesos; `VALIDATION_FAILED` fora dos limites): grava,
  audita e agenda o recálculo de todos.
- `admin/recommendations/exclusions/:titleId` (PUT `{ reason? }`, DELETE; 404 se não estava excluído).
- `admin/recommendations/refresh` (POST, 202, 10 por hora): recálculo dos perfis ativos no worker.
- `admin/recommendations/training-data.jsonl` (GET, 10 por hora): interações anonimizadas em JSON Lines
  (`profile`, `title`, `event`, `week`).

## Endpoints da Fase 13 (disponibilidade e navegação)

Quem assiste ([ADR 0038](adr/0038-disponibilidade-e-navegacao.md)):

- `titles/:id`: `watch.checkedAt` (última verificação), cada serviço com `state` (`available` |
  `unconfirmed`, sem confirmação há mais de 14 dias) e `checkedAt`, e `watch.recentlyRemoved` (serviços de
  que o título saiu nos últimos 30 dias, com `removedAt`). Serviços ocultos no painel não aparecem.
- `search`: novos filtros `isAnime`, `format`, `originCountry` (ISO 3166-1, ex. `JP`),
  `originalLanguage` (ISO 639-1, ex. `ja`), `animeSeason` (`2024-spring`) e `sort`
  (`relevance|popularity|newest|oldest`). Com `facets=true`, a resposta traz `facets.originCountries`,
  `facets.originalLanguages` e `facets.animeSeasons` (`{ value, count }`). Valores fora do formato
  respondem 400.
- `catalog/home`: fileiras `trending`, `most_watched` (só com 5 perfis ou mais em 7 dias), `new`,
  `anime_season`, `provider-<id>`, `country-<região>` e `year-<ano>`; cada fileira pode trazer `filter`
  (os filtros da busca que a reproduzem, para o "ver tudo").

Painel (`catalog.read` para ler, `catalog.manage` para mudar):

- `admin/catalog/providers` (GET: serviços da região com o número de títulos disponíveis) e
  `admin/catalog/providers/:id` (PATCH `{ enabled?, displayPriority? }`; `displayPriority: null` volta à
  ordem do TMDB).
- `admin/catalog/titles/:id/availability` (GET: ofertas com estado, histórico e `canCheck`) e
  `…/availability/check` (POST, 30 por minuto; `TMDB_NOT_CONFIGURED` ou `NOT_FROM_TMDB`, 409;
  `TMDB_FAILED`, 400).
- `admin/catalog/sync` aceita `{ kind: "offers" }` (reverificação de "onde assistir").

## Endpoints da Fase 6

Quem assiste (perfil escolhido): `reports` (POST `{ titleId, reason, details? }`; repetir uma
denúncia em análise devolve a mesma, com `duplicate: true`). Heartbeat e stop de `playback/sessions` aceitam
`quality` (`startupMs`, `rebufferCount`, `rebufferMs`, `bitrateKbps`, `height`, `errorCode`).

Públicos, sem conta: `takedown-requests` (POST, 202; envia o e-mail de confirmação) e
`takedown-requests/confirm` (POST `{ token }`, 204).

Painel:

- Licenças: campos novos em `admin/licenses` (permissões, `excludedTerritories`, `restrictions`,
  `reviewDueOn`, `effectiveStatus`); `:id/suspend` (`{ reason }`) e `:id/reinstate` com `licenses.approve`;
  `admin/licenses/pending` e `admin/licenses/calendar` com `licenses.read`.
- Moderação (`moderation.read` / `moderation.manage`): `admin/moderation/reports` (lista: `status` — inclusive
  `pending` —, `kind`, `titleId`), `:id`, `:id/claim`, `:id/notes`, `:id/action`
  (`{ action, reason, interim? }`), `:id/lift`, `:id/resolve` (`{ decision, note }`).
- Estatísticas (`reports.read`): `admin/stats/dashboard`, `admin/stats/playback`.
- Relatórios CSV (`reports.read`): `admin/reports/plays.csv` (`month`),
  `admin/reports/license-pending.csv`, `admin/reports/moderation.csv` (`from`, `to`).
- `admin/integrations` (`reports.read`), `admin/permissions` (`users.read`).

Licenças, pendências, denúncias e o monitoramento trazem o título em `title` (`id`, `name`); o painel traz
`streamsNow` (reproduções em andamento) e `topTitles`. Na Fase 10 a TV ao vivo saiu da API: rotas
`live/*`, `admin/live/*`, `me/favorite-channels/*`, `playback/sessions/live` e `live-stream/*`
([ADR 0034](adr/0034-plataforma-somente-sob-demanda.md)).

- Auditoria: `admin/audit-logs` aceita `from` e `to` (dias locais); `admin/audit-logs/export` gera o CSV (até
  10 mil linhas).

## Versionamento

Prefixo `/v1`. Mudanças incompatíveis exigem `/v2` convivendo com `/v1` por um período de transição.
