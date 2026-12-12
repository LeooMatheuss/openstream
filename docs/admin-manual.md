# Manual administrativo

Painel: `http://localhost:3001` (em produção, publique em um endereço separado e, se possível, restrito por rede).

## Primeiro administrador

1. Crie uma conta pelo app web e confirme o e-mail.
2. No servidor: `pnpm --dir apps/server cli grant-role <email> admin` (registrado na auditoria como `cli.role_granted`).
3. Entre no painel com essa conta.

## Funções

| Função                  | Pode                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------- |
| Espectador (`viewer`)   | Usar o app web; sem acesso ao painel                                                    |
| Suporte (`support`)     | Consultar usuários, auditoria e catálogo                                                |
| Administrador (`admin`) | Tudo: bloquear, encerrar sessões, alterar funções e configurações, gerenciar o catálogo |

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

## Catálogo

- **Lista**: filtre por título, situação e tipo. O detalhe mostra ids externos, a licença declarada pelo
  Internet Archive, indícios de direitos do Wikidata (apenas indício) e as ofertas de onde assistir.
- **Ocultar** exige motivo, tira o título do app e da busca na hora e fica na auditoria
  (`catalog.title_hidden`). **Publicar novamente** desfaz.
- **Atualizar dados do TMDB** reimporta o título sem esperar a sincronização.
- **Importar do TMDB**: busque e importe filmes ou séries específicos. Conteúdo adulto é recusado.

## Revisão do acervo

Itens do Internet Archive que a deduplicação não ligou sozinha. Para cada item, confira título, ano e licença:

- **Ligar à sugestão**: associa ao título sugerido (do catálogo ou do TMDB, que é importado).
- **Ligar a outro título**: procure no catálogo e escolha.
- **Criar título com os dados do acervo**: quando a obra não existe no TMDB.
- **Descartar**: o item não volta à revisão nas próximas sincronizações.

Ligar ou criar apenas exibe o título com o link "Grátis no Internet Archive"; nada é reproduzido na
plataforma antes da revisão de licença (Fase 3). Decisões ficam na auditoria (`catalog.match_accepted`, `catalog.match_created`, `catalog.match_rejected`).

## Sincronização

O worker executa sozinho: listas e alterações do TMDB e listas de referência diariamente, Wikidata
diariamente e Internet Archive semanalmente. "Executar agora" enfileira uma execução extra (cada tipo no
máximo uma vez por minuto). A página mostra a fila, as execuções recentes com estatísticas e as falhas
com a mensagem de erro. Sem `TMDB_API_TOKEN`, as sincronizações do TMDB ficam desligadas.
