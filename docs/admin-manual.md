# Manual administrativo — Fase 1

Painel: `http://localhost:3001` (em produção, publique em um endereço separado e, se possível, restrito por rede).

## Primeiro administrador

1. Crie uma conta pelo app web e confirme o e-mail.
2. No servidor: `pnpm --dir apps/server cli grant-role <email> admin` (registrado na auditoria como `cli.role_granted`).
3. Entre no painel com essa conta.

## Funções

| Função                  | Pode                                                              |
| ----------------------- | ----------------------------------------------------------------- |
| Espectador (`viewer`)   | Usar o app web; sem acesso ao painel                              |
| Suporte (`support`)     | Consultar usuários e auditoria                                    |
| Administrador (`admin`) | Tudo: bloquear, encerrar sessões, alterar funções e configurações |

O sistema não permite remover o último administrador ativo nem que um administrador bloqueie a si mesmo.
Mudanças de função valem em até 60 s (cache de permissões).

## Usuários

- **Buscar** por e-mail ou nome e filtrar por situação.
- **Bloquear** exige motivo; encerra todas as sessões na hora e impede novos logins. O motivo vai para a auditoria.
- **Encerrar sessão** de um dispositivo específico (ex.: aparelho perdido).
- **Funções**: marque as funções desejadas e salve.

## Auditoria

Lista eventos do mais recente para o mais antigo. Filtre por ação (ex.: `auth.login_failed`,
`admin.user_blocked`), tipo e id de entidade, ou id de quem agiu. A partir do detalhe de um usuário,
"Ver histórico na auditoria" filtra pelos eventos dele.

## Configurações

| Chave                        | Efeito                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `auth.registration_enabled`  | Liga/desliga o cadastro de novas contas                                      |
| `auth.max_sessions_per_user` | Sessões simultâneas por conta (1–100); ao exceder, a mais antiga é encerrada |
| `profiles.max_per_account`   | Perfis por conta (1–10)                                                      |

Toda alteração é validada e auditada (`admin.setting_changed`).
