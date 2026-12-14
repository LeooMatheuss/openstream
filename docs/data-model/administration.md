# Modelo de dados — Fase 6 (Administração)

Migration: `apps/server/src/platform/database/migrations/0006_administration.ts` (reversível: o `down` apaga
as tabelas e colunas novas, devolve licenças suspensas para `approved`, recria o tipo `license_status` e
remove a função Moderação e as permissões novas). Decisões em
[ADR 0023](../adr/0023-moderacao-e-retirada.md), [0024](../adr/0024-revisao-do-modelo-de-licencas.md) e
[0025](../adr/0025-metricas-de-reproducao.md).

Na Fase 10, a migration `0009_remove_live` tirou os canais ao vivo: denúncias, licenças e sessões de
reprodução passaram a ter sempre um título (sem `channel_id`) e a ação `channel_suspended` saiu
([ADR 0034](../adr/0034-plataforma-somente-sob-demanda.md)).

```
titles                 1─N moderation_reports 1─N moderation_events
users                  1─N moderation_reports (quem denunciou, responsável, quem decidiu — SET NULL)
licenses               1─N moderation_reports (action_license_id: licença suspensa pela denúncia)
playback_sessions  ──(job por hora)──▶ playback_daily_stats, daily_activity   ← sem dado pessoal
```

| Tabela / coluna        | Destaques                                                                                                                                                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `licenses`             | `allows_hosting` (padrão verdadeiro), `allows_redistribution`, `allows_public_performance`, `allows_commercial_use`, `excluded_territories` (sem `WW`), `restrictions`, `review_due_on`, `suspended_*`, `documents_purged_at` |
| `license_status`       | Ganha `suspended`                                                                                                                                                                                                             |
| `moderation_reports`   | Tipo (`report`/`takedown`), motivo, situação (`unconfirmed`/`open`/`in_review`/`upheld`/`dismissed`), título, detalhes, dados do titular, hash do token de confirmação, prazo, responsável, ação, cautelar, decisão           |
| `moderation_events`    | Histórico: recebida, confirmada, anotação, assumida, decisão, retirada aplicada, retirada desfeita                                                                                                                            |
| `playback_sessions`    | `startup_ms`, `rebuffer_count`, `rebuffer_ms`, `bitrate_kbps`, `height`, `error_code`                                                                                                                                         |
| `playback_daily_stats` | Chave dia + tipo (sempre `title`) + título: reproduções, perfis distintos, segundos assistidos, média até começar, reproduções com travamento e com erro                                                                      |
| `daily_activity`       | Chave dia: cadastros, contas e perfis ativos, reproduções, segundos assistidos                                                                                                                                                |

Restrições: pedido de retirada exige motivo `copyright`, nome, e-mail e obra; decisão (`upheld`/`dismissed`)
se e somente se `resolved_at`; uma denúncia em análise por conta e conteúdo (índice único parcial).

Permissões novas: `moderation.read` (suporte, moderação, administração), `moderation.manage` (moderação,
administração) e `reports.read` (suporte e administração). Função nova: `moderator` (Moderação).

Retenção ([política](../architecture/data-retention.md)): pedidos não confirmados, 7 dias; denúncias
resolvidas, 5 anos; agregados, 25 meses; documentos de licença, 5 anos após a licença deixar de valer.
