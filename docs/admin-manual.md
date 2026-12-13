# Manual administrativo

Painel: `http://localhost:3001` (em produção, publique em um endereço separado e, se possível, restrito por rede).

## Primeiro administrador

1. Crie uma conta pelo app web e confirme o e-mail.
2. No servidor: `pnpm --dir apps/server cli grant-role <email> admin` (registrado na auditoria como `cli.role_granted`).
3. Entre no painel com essa conta.

## Funções

| Função                  | Pode                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Espectador (`viewer`)   | Usar o app web; sem acesso ao painel                                                                             |
| Suporte (`support`)     | Consultar usuários, auditoria, catálogo, licenças e canais ao vivo                                               |
| Administrador (`admin`) | Tudo: bloquear, encerrar sessões, alterar funções e configurações, gerenciar catálogo, licenças, vídeos e canais |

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

| Chave                              | Efeito                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| `auth.registration_enabled`        | Liga/desliga o cadastro de novas contas                                        |
| `auth.max_sessions_per_user`       | Sessões simultâneas por conta (1–100); ao exceder, a mais antiga é encerrada   |
| `profiles.max_per_account`         | Perfis por conta (1–10)                                                        |
| `licenses.require_second_reviewer` | Quatro olhos: quem cadastra ou envia uma licença não a aprova (padrão: ligado) |
| `playback.max_concurrent_streams`  | Reproduções simultâneas por conta (1–20, padrão 3)                             |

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

## Licenças

Um título só pode ser assistido no Open Stream com **licença aprovada, vigente, que autorize streaming na
região da instância** (`CATALOG_REGION`) e com um vídeo pronto ([ADR 0015](adr/0015-modelo-de-licencas.md)).

1. No título (Catálogo), use **Nova licença**. Preencha tipo, licenciante, territórios (ex.: `BR` ou `WW`),
   vigência e, conforme o tipo, variante Creative Commons, atribuição e URL da fonte.
2. Anexe os documentos (contrato, termo de cessão, captura da página da licença). Contratos exigem ao menos um.
3. **Enviar para revisão.** Outra pessoa com permissão de aprovar confere e **aprova** ou **recusa** (com nota).
   Recusada, a licença volta a ser editável.
4. **Revogar** (com motivo) encerra na hora as reproduções em andamento do título.

Os **indícios** (licença declarada no Internet Archive, situação de direitos no Wikidata) ajudam na análise,
mas não aprovam nada. Ações auditadas: `license.created`, `license.updated`, `license.submitted`,
`license.approved`, `license.rejected`, `license.revoked`, `license.document_added`, `license.document_removed`.

## Vídeo

No título (Catálogo), **Vídeo** abre a mídia do título:

- **Enviar arquivo** (mp4, mkv, mov, webm e outros, até `MEDIA_MAX_BYTES`): o envio é feito em partes;
  mantenha a página aberta. Em séries, informe temporada e episódio.
- **Importar do Internet Archive**: só itens do acervo já ligados ao título (Revisão do acervo).
- O worker confere o arquivo, converte para 360p–1080p e gera pôster. A página acompanha o progresso.
- **Legendas**: em um vídeo pronto, envie `.srt` ou `.vtt` e escolha o idioma.
- Enviar outro vídeo para o mesmo título ou episódio substitui o anterior quando o novo fica pronto.

Ações auditadas: `media.upload_started`, `media.uploaded`, `media.archive_import_started`, `media.deleted`,
`media.subtitle_added`, `media.subtitle_removed`.

## Ao vivo

Só entram canais com **origem identificada e autorização de distribuição comprovada**. Não há importação de
listas IPTV.

1. **Ao vivo → Novo canal**: nome, categoria, país, idioma, classificação e a fonte:
   - **O parceiro envia o sinal** (SRT ou RTMP, H.264 e AAC): depois de criar, use **Gerar chave de envio** e
     passe ao parceiro o endereço com a chave. Ela aparece **uma única vez**; trocar a chave derruba o envio atual.
   - **HLS oficial**: endereço `https` público publicado pelo detentor dos direitos. Endereços internos são recusados.
2. **Nova licença** (no canal): o documento que comprova a autorização, territórios e vigência. Outra pessoa aprova.
3. **Publicar**: só com fonte completa e licença aprovada e vigente. O canal aparece no app para perfis dentro da
   classificação.
4. **Guia**: endereço XMLTV (lido a cada 6 horas; **Atualizar agora** força a leitura) ou **Enviar arquivo XMLTV**.
   Se o arquivo tiver vários canais, informe o identificador do canal no XMLTV.
5. **Saúde**: o worker lê o sinal a cada 30 s — **No ar**, **Instável** (erros ou menos de 64 kbps) ou
   **Sem sinal** —, com taxa e resolução. As leituras ficam 30 dias.
6. **Suspender** (com motivo): tira o canal do app, derruba o sinal e encerra quem estiver assistindo.
   Revogar a licença tem o mesmo efeito para quem assiste. Só rascunhos sem licenças podem ser excluídos.

Ações auditadas: `live.channel_created`, `live.channel_updated`, `live.stream_key_rotated`,
`live.channel_published`, `live.channel_suspended`, `live.channel_deleted`, `live.logo_updated`,
`live.guide_imported`.
