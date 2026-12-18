# Manual administrativo

Painel: `http://localhost:3001` (em produção, publique em um endereço separado e, se possível, restrito por rede).

## Primeiro administrador

1. Crie uma conta pelo app web e confirme o e-mail.
2. No servidor: `pnpm --dir apps/server cli grant-role <email> admin` (registrado na auditoria como `cli.role_granted`).
3. Entre no painel com essa conta.

## Funções

| Função                  | Pode                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| Espectador (`viewer`)   | Usar o app web; sem acesso ao painel                                                                     |
| Suporte (`support`)     | Consultar usuários, auditoria, catálogo, licenças, denúncias, estatísticas e relatórios                  |
| Moderação (`moderator`) | Analisar denúncias e pedidos de retirada e retirar conteúdo do ar; consultar catálogo e licenças         |
| Administrador (`admin`) | Tudo: bloquear, encerrar sessões, alterar funções e configurações, gerenciar catálogo, licenças e vídeos |

A página **Funções** mostra a matriz de funções e permissões (fixas nesta versão).

O sistema não permite remover o último administrador ativo nem que um administrador bloqueie a si mesmo.
Mudanças de função valem em até 60 s (cache de permissões).

## Usuários

- **Buscar** por e-mail ou nome e filtrar por situação.
- **Bloquear** exige motivo; encerra todas as sessões na hora e impede novos logins. O motivo vai para a auditoria.
- **Encerrar sessão** de um dispositivo específico (ex.: aparelho perdido).
- **Funções**: marque as funções desejadas e salve.

## Auditoria

Lista eventos do mais recente para o mais antigo. Filtre por ação (ex.: `auth.login_failed`,
`admin.user_blocked`), tipo e id de entidade, id de quem agiu e período. **Exportar CSV** baixa o resultado
filtrado (até 10 mil linhas). A partir do detalhe de um usuário,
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

## Curadoria (anime, tags, relações, franquias e coleções)

- **Curadoria do título** (no detalhe do título): marque se é **anime** e escolha o **formato** (série de
  TV, série curta, OVA, ONA, especial, filme ou curta). A importação sugere os dois na criação; depois,
  a sincronização com o TMDB não muda a sua escolha.
- **Tags**: cadastre em **Tags** (tema, demografia ou editorial, com nome em português e, se quiser, em
  inglês) e marque-as na curadoria do título. Elas aparecem na página do título e ajudam a busca.
- **Relações**: escolha o que o outro título é deste (continuação, prequela, derivado, história principal,
  história paralela, resumo, obra completa ou versão alternativa) e busque o título. A relação aparece nos
  dois títulos, com a inversa (continuação de um é prequela do outro). Dois títulos têm uma relação só:
  para trocar, remova a atual.
- **Franquias**: crie em **Franquias**, adicione os títulos e numere a ordem de lançamento e a
  cronológica de 1 em diante, sem repetir. A ordem recomendada é opcional (deixe em branco o que não
  entra nela). A observação aparece para quem assiste. Excluir a franquia não tira os títulos do
  catálogo.
- **Coleções** vêm do TMDB quando um filme de uma saga é importado. **Importar os que faltam** busca no
  TMDB os outros filmes da coleção (até 30 por vez).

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
4. **Suspender** (com motivo) para as reproduções na hora e é reversível (**Desfazer suspensão**). **Revogar**
   (com motivo) é definitivo e também encerra na hora as reproduções em andamento.

Campos da licença: permissões (streaming, hospedagem, redistribuição, exibição pública, uso comercial),
territórios autorizados e **excluídos**, restrições de uso e **próxima revisão**. Vídeos só tocam com
streaming e hospedagem autorizados. A data inicial sugerida é hoje no fuso da
instância. **Licenças → Pendências** mostra o que vence em 30 dias, revisões atrasadas, suspensas e em revisão.
Documentos ficam 5 anos depois que a licença deixa de valer e então são expurgados automaticamente.

Os **indícios** (licença declarada no Internet Archive, situação de direitos no Wikidata) ajudam na análise,
mas não aprovam nada. Ações auditadas: `license.created`, `license.updated`, `license.submitted`,
`license.approved`, `license.rejected`, `license.suspended`, `license.reinstated`, `license.revoked`,
`license.document_added`, `license.document_removed`, `license.documents_purged`.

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

## Moderação

Denúncias de quem assiste e pedidos de retirada de titulares chegam à **Moderação**, ordenados pelo prazo
(48 horas para pedidos de retirada, 7 dias para denúncias). Pedidos de retirada só aparecem depois que o
titular confirma o e-mail. Processo completo na [política de conteúdo](policies/content-and-licensing.md).

1. Abra o item e **Assuma a análise**.
2. Se for preciso, **Retire do ar**: ocultar o título ou suspender a licença valendo agora
   (marque **Cautelar** enquanto a análise não termina). Quem está assistindo é interrompido. Nada sai do ar
   sem essa ação.
3. Registre anotações internas no histórico.
4. **Conclua** como procedente ou improcedente, com explicação: quem denunciou recebe por e-mail. Para concluir
   como improcedente, desfaça antes a retirada.

Ações auditadas: `moderation.reported`, `moderation.takedown_requested`, `moderation.takedown_confirmed`,
`moderation.claimed`, `moderation.noted`, `moderation.action_applied`, `moderation.action_lifted`,
`moderation.resolved`.

## Painel, monitoramento e relatórios

- **Painel**: assistindo agora, reproduções e contas ativas por dia (30 dias, consolidados de hora em hora),
  mais vistos, qualidade (tempo até começar, travamentos, erros), licenças por estado e denúncias pendentes.
- **Monitoramento**: reproduções em andamento com a qualidade informada pelo player e erros das últimas 24 h,
  sem mostrar quem está assistindo.
- **Relatórios**: CSV de reproduções por mês, pendências de licenças e moderação por período.
- **Integrações**: situação de TMDB, Wikidata, Internet Archive, Meilisearch, S3 e SMTP. Somente
  leitura: credenciais ficam nas variáveis de ambiente.
