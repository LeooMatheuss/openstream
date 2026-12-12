# Modelo de dados — Fase 4 (Experiência)

Migration: `apps/server/src/platform/database/migrations/0004_experience.ts` (reversível: o `down` remove
as tabelas e a coluna). Recomendações em [ADR 0018](../adr/0018-recomendacoes-por-conteudo.md).

```
profiles 1─N profile_list_items N─1 titles
profiles 1─N title_ratings      N─1 titles
profiles 1─N search_history
profiles 1─N playback_progress (+ dismissed_at)
```

Tudo é **por perfil** e apagado em cascata com o perfil ou a conta.

| Tabela               | Destaques                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `profile_list_items` | Chave perfil + título, `added_at`; até 500 itens por perfil (`LIST_FULL`)                                                         |
| `title_ratings`      | Chave perfil + título, `rating` −1 ou 1 (`CHECK`), `updated_at`. Privada: só alimenta recomendações                               |
| `search_history`     | Texto (1–200 caracteres), forma normalizada única por perfil (sem acento/maiúsculas), `searched_at`; só as 20 mais recentes ficam |
| `playback_progress`  | Nova coluna `dismissed_at`: tira o título de "Continuar assistindo" até a próxima reprodução                                      |

O **histórico** de reprodução é o próprio `playback_progress`: apagar um item (ou tudo) remove o progresso,
o que também o tira de "Continuar assistindo" e das recomendações.
