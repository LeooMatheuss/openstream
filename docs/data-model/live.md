# Modelo de dados — Fase 5 (Ao vivo)

Migration: `apps/server/src/platform/database/migrations/0005_live.ts` (reversível: o `down` apaga sessões
e licenças de canais, devolve o `NOT NULL` das colunas de título e remove tabelas, tipos e permissões).
Decisões em [ADR 0020](../adr/0020-canais-ao-vivo-com-mediamtx.md), [0021](../adr/0021-guia-de-programacao-xmltv.md)
e [0022](../adr/0022-protecao-ssrf.md).

```
live_channels 1─N licenses (channel_id)          ← autorização de distribuição
live_channels 1─N channel_programs               ← guia XMLTV
live_channels 1─N live_health_checks             ← leituras do worker
live_channels 1─N playback_sessions (channel_id) ← quem assiste
profiles      N─N live_channels (profile_favorite_channels)
```

| Tabela                      | Destaques                                                                                                                                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `live_channels`             | Nome, descrição, logotipo (S3), categoria (11, `CHECK`), país ISO, idioma, classificação, situação `draft`/`published`/`suspended`; fonte `push` (hash da chave) ou `pull` (`https`); guia; última saúde e sinal |
| `licenses`                  | `title_id` passa a aceitar nulo e ganha `channel_id` (`RESTRICT`); `CHECK` exige exatamente um dos dois                                                                                                          |
| `playback_sessions`         | `media_asset_id` e `title_id` aceitam nulo; `channel_id` (`CASCADE`); `CHECK` exige vídeo ou canal                                                                                                               |
| `channel_programs`          | Início, fim (`CHECK` fim > início), título, subtítulo, descrição, categoria, classificação; único por canal e início                                                                                             |
| `live_health_checks`        | Data, estado (`unknown`/`online`/`unstable`/`offline`), taxa (kbps), resolução, detalhe                                                                                                                          |
| `profile_favorite_channels` | Chave perfil + canal, `created_at`; até 200 por perfil (`FAVORITES_FULL`)                                                                                                                                        |

Permissões novas: `live.read` (administrador e suporte) e `live.manage` (administrador).

Retenção ([política](../architecture/data-retention.md)): leituras de saúde, 30 dias; programas, 7 dias após
o fim; favoritos, enquanto o perfil existir. Sessões de canais seguem as regras das sessões de reprodução.
