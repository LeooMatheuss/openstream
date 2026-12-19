# Modelo de dados — Fase 1

Migration: `apps/server/src/platform/database/migrations/0001_foundation.ts`. Requer PostgreSQL 18 (`uuidv7()`).

```
users 1─N profiles N─1 maturity_ratings
  │  1─N devices 1─N sessions 1─N refresh_tokens
  │  1─N user_tokens            (verificação de e-mail, redefinição de senha)
  └─ N─N roles (user_roles) N─N permissions (role_permissions)

system_settings   audit_logs (particionada por mês)   outbox_events
```

## Convenções

- Chaves primárias `uuid` v7 (ordenáveis por tempo, boa localidade de índice).
- `created_at`/`updated_at` com gatilho `set_updated_at()`.
- Tokens (refresh, verificação, redefinição) guardados **só como hash SHA-256** (`bytea`, 32 bytes).
- E-mail em `citext` com índice único (comparação sem diferenciar maiúsculas).
- Enums do PostgreSQL para estados estáveis (`user_status`, `user_token_purpose`); `CHECK` para listas que podem crescer (`devices.platform`).

## Tabelas

| Tabela                                                   | Destaques                                                                                                                                                                                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                                                  | `status` active/blocked/deleted; `CHECK` garante `deleted_at` ⇔ `deleted` e senha obrigatória fora de `deleted`                                                                                                                                 |
| `profiles`                                               | Nome único por conta sem diferenciar maiúsculas (`lower(name)`); perfil infantil exige `max_maturity_rating_id`; `pin_hash` opcional; preferências do player (Fase 14): `audio_language`, `subtitle_mode`, `subtitle_language`, `autoplay_next` |
| `maturity_ratings`                                       | Sistema + código (ClassInd: L, 10, 12, 14, 16, 18). Outros sistemas entram por migration                                                                                                                                                        |
| `devices`                                                | Um por aparelho/navegador; reaproveitado em novos logins (cookie `os_did` ou `deviceId`)                                                                                                                                                        |
| `sessions`                                               | `expires_at` absoluto (90 dias), `revoked_at` + motivo; índice parcial das sessões ativas                                                                                                                                                       |
| `refresh_tokens`                                         | Um por rotação; `used_at` permite detectar reuso                                                                                                                                                                                                |
| `user_tokens`                                            | Uso único; emitir um novo invalida os anteriores do mesmo propósito                                                                                                                                                                             |
| `roles`, `permissions`, `role_permissions`, `user_roles` | Funções de sistema: `viewer`, `support`, `admin`. Permissões no formato `dominio.acao`                                                                                                                                                          |
| `system_settings`                                        | Valores `jsonb` validados por esquema no código (`SETTINGS`)                                                                                                                                                                                    |
| `audit_logs`                                             | Particionada por `occurred_at` (mensal + partição padrão); função `ensure_audit_partition(date)`                                                                                                                                                |
| `outbox_events`                                          | Processada com `FOR UPDATE SKIP LOCKED`; backoff exponencial; `failed_at` após 8 tentativas                                                                                                                                                     |

## Estratégia de migrations

- Arquivos TypeScript com `up` e `down`, registrados em ordem em `migrations/index.ts`.
- Nunca editar uma migration publicada; criar outra.
- Mudanças destrutivas em duas etapas (_expand/contract_): adicionar → migrar dados → remover em versão posterior.
- O teste `migrations.int-spec.ts` reverte todas e aplica de novo em cada execução do CI.

## Crescimento

- Auditoria: partições mensais permitem apagar meses inteiros sem `DELETE` caro.
- Sessões e tokens: limpeza horária pelo worker.
- Permissões: cache de 60 s por usuário no Valkey, invalidado ao trocar funções.
