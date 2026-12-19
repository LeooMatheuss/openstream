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

Toda alteração é validada e auditada (`admin.setting_changed`). Os pesos das recomendações
(`recommendations.weights`) ficam na página Recomendações.

## Catálogo

- **Lista**: filtre por título, situação e tipo. O detalhe mostra ids externos, a licença declarada pelo
  Internet Archive, indícios de direitos do Wikidata (apenas indício) e as ofertas de onde assistir.
- **Ocultar** exige motivo, tira o título do app e da busca na hora e fica na auditoria
  (`catalog.title_hidden`). **Publicar novamente** desfaz.
- **Atualizar dados do TMDB** reimporta o título sem esperar a sincronização.
- **Importar do TMDB**: busque e importe filmes ou séries específicos. Conteúdo adulto é recusado.

## Curadoria (anime, tags, relações, franquias e coleções)

- **Curadoria do título** (no detalhe do título): marque se é **anime** e escolha o **formato** (série de
  TV, série curta, OVA, ONA, especial, filme ou curta). A importação e o AniList sugerem os dois; depois
  que você salva, nenhuma sincronização muda a sua escolha.
- **Tags**: cadastre em **Tags** (tema, demografia ou editorial, com nome em português e, se quiser, em
  inglês) e marque-as na curadoria do título. Elas aparecem na página do título e ajudam a busca. Em
  animes, o AniList acrescenta demografia e temas (marcados "AniList"); ao salvar as tags de um título,
  a lista fica exatamente como você deixou e o AniList para de mexer nela.
- **Relações**: escolha o que o outro título é deste (continuação, prequela, derivado, história principal,
  história paralela, resumo, obra completa ou versão alternativa) e busque o título. A relação aparece nos
  dois títulos, com a inversa (continuação de um é prequela do outro). Dois títulos têm uma relação só:
  para trocar, remova a atual. Relações de animes também vêm do AniList; uma relação que você remover não
  volta nas sincronizações (adicioná-la de novo pelo painel desfaz isso).
- **Franquias**: crie em **Franquias**, adicione os títulos e numere a ordem de lançamento e a
  cronológica de 1 em diante, sem repetir. A ordem recomendada é opcional (deixe em branco o que não
  entra nela). A observação aparece para quem assiste. Excluir a franquia não tira os títulos do
  catálogo.
- **Coleções** vêm do TMDB quando um filme de uma saga é importado. **Importar os que faltam** busca no
  TMDB os outros filmes da coleção (até 30 por vez).

## Animes (AniList)

A página **Animes** lista os títulos marcados como anime com a situação da ligação ao AniList: **Ligado**,
**Em revisão** (há sugestões para conferir), **Sem correspondência** ou **Aguardando verificação**. A
sincronização liga sozinha pelo Wikidata e por nomes iguais; o resto passa por aqui
([ADR 0037](adr/0037-anilist-fonte-de-animes.md)).

No anime:

- **Obras do AniList ligadas**: no AniList, cada temporada é uma obra. Em séries, confira ou troque a
  **temporada** de cada obra; a escolha fica marcada como "Confirmada no painel". **Desligar** tira a
  obra do título e ela não volta sozinha; desligar a principal tira do título os dados que vieram do
  AniList (temporada de lançamento, nomes alternativos, vozes e ids).
- **Sugestões em revisão**: obras parecidas, com a confiança da busca. **Ligar** ou **Recusar**. Uma
  sugestão que já está em outro título mostra qual: é sinal de título repetido no catálogo; resolva lá
  antes.
- **Ligar por id do AniList**: cole o id ou o endereço (`https://anilist.co/anime/…`).
- **Obras relacionadas que não estão no catálogo**: continuações, filmes ou OVAs que o AniList conhece e o
  catálogo não. Importe pelo TMDB, se existirem lá; o AniList não cria títulos.
- **Atualizar agora** busca os dados na hora (estúdio, vozes, temporada, tags e relações).

As decisões ficam na auditoria (`catalog.anime_linked`, `catalog.anime_unlinked`,
`catalog.anime_season_changed`, `catalog.anime_match_rejected`, `catalog.anime_refreshed`).

## Provedores e "onde assistir"

A página **Provedores** lista os serviços da região da instância (`CATALOG_REGION`) com quantos títulos
estão disponíveis em cada um. **Ocultar** tira o serviço do site, da busca e dos filtros sem apagar os
dados (útil para um serviço que fechou ou que não quer divulgar); **Exibir** traz de volta. **Ordem**
fixa a posição do serviço nas listas; a sincronização do TMDB passa a respeitar essa ordem (deixe vazio
para voltar à do TMDB).

Na ficha do título, o quadro **Onde assistir** mostra cada oferta com o estado (Disponível, Não
confirmada — sem confirmação há mais de 14 dias — ou Indisponível), desde quando está assim, a última
verificação e o histórico de entradas e saídas. **Verificar agora** consulta o TMDB na hora (títulos do
TMDB, até 30 por minuto). O worker reverifica sozinho de hora em hora: títulos procurados (populares, em
listas ou assistidos no último mês) a cada dia, os demais a cada 7 dias
([ADR 0038](adr/0038-disponibilidade-e-navegacao.md)).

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
diariamente, Internet Archive semanalmente AniList a cada 6 horas e "Onde assistir" a cada hora (reverificação das ofertas) (até 25 animes novos e 30
atualizações por vez, por causa do limite de 30 consultas por minuto do AniList). "Executar agora" enfileira uma execução extra (cada tipo no
máximo uma vez por minuto). A página mostra a fila, as execuções recentes com estatísticas e as falhas
com a mensagem de erro. Sem `TMDB_API_TOKEN`, as sincronizações do TMDB ficam desligadas; com `ANILIST_ENABLED=false`, a do AniList.

## Recomendações

A página **Recomendações** ([ADR 0040](adr/0040-recomendacoes-v2.md)) mostra só totais: perfis com
recomendações, aguardando recálculo e com consentimento para usar a navegação, quantos títulos do
catálogo são recomendados e de que fileira da home começaram as reproduções dos últimos 30 dias. As
recomendações de um perfil específico nunca aparecem no painel.

Com a permissão `recommendations.manage` (função Administrador):

- **Pesos**: sinais do perfil (−10 a 10; negativo afasta títulos parecidos), características em comum
  (0 a 5), meia-vida dos sinais, bônus e prazo de novidade e o máximo de títulos do mesmo grupo por
  fileira. "Voltar ao padrão" preenche os valores do ADR. Gravar fica na auditoria
  (`recommendations.weights_changed`) e agenda o recálculo de todos os perfis ativos.
- **Títulos fora das recomendações**: some das fileiras pessoais de todos os perfis na hora (continua no
  catálogo e na busca). Ficam na auditoria a exclusão e a volta.
- **Recalcular agora**: o worker refaz as recomendações dos perfis ativos (também roda toda noite e
  cerca de um minuto depois de cada sinal novo).
- **Dados para treino**: arquivo JSON Lines anonimizado (só perfis que consentiram, código que muda a
  cada exportação, semana em vez de data, títulos com 5 perfis ou mais). Cada exportação fica na
  auditoria (`recommendations.training_exported`).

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
- **Áudio**: todas as faixas de áudio do arquivo (até 8) entram no vídeo. Quando o arquivo não informa o
  idioma de uma faixa, o cartão avisa: escolha o idioma, dê um rótulo (ex.: "Dublado") e marque a
  principal. Salvar não converte o vídeo de novo.
- **Marcações**: início e fim da abertura, da recapitulação e dos créditos, em minutos:segundos. O
  player mostra "Pular abertura" e "Pular recapitulação" nesses trechos e o próximo episódio no início
  dos créditos. Um vídeo novo para o mesmo episódio não herda as marcações.
- **Reprocessar**: gera uma versão nova a partir do original guardado (por exemplo, um vídeo de antes
  da Fase 14, que tinha só um áudio), com as mesmas legendas e marcações. Ela substitui a atual quando
  fica pronta.

Ações auditadas: `media.upload_started`, `media.uploaded`, `media.archive_import_started`, `media.deleted`,
`media.subtitle_added`, `media.subtitle_removed`, `media.audio_tracks_updated`, `media.markers_updated`,
`media.reprocessed`.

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
