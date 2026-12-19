# Modelo de dados — Fase 3 (Reprodução e licenças)

Migration: `apps/server/src/platform/database/migrations/0003_playback.ts` (reversível: o `down` remove
tabelas, tipos, configurações e permissões). Decisões em [ADR 0014](../adr/0014-armazenamento-s3-seaweedfs.md)
a [ADR 0017](../adr/0017-sessoes-de-reproducao-e-tokens.md).

```
titles 1─N licenses 1─N license_documents
   │
   └── 1─N media_assets 1─N media_upload_parts
              │         1─N text_tracks
              │         1─N media_audio_tracks
              │         1─N media_markers
              └── 1─N playback_sessions N─1 licenses, users, profiles, sessions
profiles 1─N playback_progress N─1 titles
```

Vídeos e progresso apontam para o episódio por **título + temporada + número**, não pelo id do episódio:
assim sobrevivem a uma ressincronização da série.

## Tabelas

| Tabela               | Destaques                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `licenses`           | `kind`, `cc_variant` (só em Creative Commons), `territories text[]` (ISO 3166 ou `WW`), vigência com `valid_until ≥ valid_from`, `source_url` só `https`; quem criou, enviou, revisou e revogou, com data e nota; título com `RESTRICT`                                                                                                                                                         |
| `license_documents`  | Chave no S3, nome, tipo conferido pelo conteúdo, tamanho, SHA-256 (32 bytes)                                                                                                                                                                                                                                                                                                                    |
| `media_assets`       | `status` uploading/queued/processing/ready/failed/archived; origem `upload` ou `internet_archive`; original (`master_key`, que uma versão reprocessada divide com a anterior; SHA-256, tamanho); dados do `ffprobe`; `renditions` jsonb; progresso e erro. Pronto exige pacote e duração. **No máximo um pronto** por título/temporada/episódio (índice único parcial com `NULLS NOT DISTINCT`) |
| `media_upload_parts` | Partes recebidas do multipart (ETag, tamanho)                                                                                                                                                                                                                                                                                                                                                   |
| `text_tracks`        | Legenda WebVTT por idioma (único por vídeo e idioma)                                                                                                                                                                                                                                                                                                                                            |
| `media_audio_tracks` | Faixas de áudio do pacote (Fase 14): posição no manifesto (0–7), idioma ISO 639 ou `und`, rótulo, canais e a principal                                                                                                                                                                                                                                                                          |
| `media_markers`      | Abertura, recapitulação e créditos por vídeo (`intro`, `recap`, `credits`), início e fim em segundos                                                                                                                                                                                                                                                                                            |
| `playback_sessions`  | Conta, perfil, login (`sessions`), vídeo, licença, último batimento, posição, fim e motivo (`stopped`, `expired`, `license_revoked`, `replaced`, `account`)                                                                                                                                                                                                                                     |
| `playback_progress`  | Posição e duração por perfil e título/episódio, `completed`; apagado com o perfil ou a conta                                                                                                                                                                                                                                                                                                    |

Configurações criadas: `licenses.require_second_reviewer` (padrão `true`) e
`playback.max_concurrent_streams` (padrão 3). Permissões: `licenses.read`, `licenses.manage`,
`licenses.approve`, `media.manage` (administrador recebe todas; suporte, `licenses.read`).
