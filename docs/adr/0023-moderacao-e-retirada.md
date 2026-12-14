# ADR 0023 — Moderação, denúncias e pedidos de retirada

- Estado: aceito (2026-12-12)
- Atualização: na Fase 10, as denúncias passaram a ser só de títulos e a ação `channel_suspended` saiu ([ADR 0034](0034-plataforma-somente-sob-demanda.md)).

## Contexto

O briefing pede um processo de revisão, denúncia, bloqueio e retirada de conteúdo. Quem assiste precisa
avisar sobre problemas; titulares de direitos precisam pedir a retirada sem ter conta; quem modera precisa de
uma fila com prazos, histórico e as ferramentas que já existem (ocultar título, suspender canal, suspender
licença). Um formulário público que derrubasse conteúdo sozinho seria um vetor de abuso (qualquer pessoa
poderia tirar do ar o acervo inteiro).

## Decisão

- Uma tabela, `moderation_reports`, para dois tipos: **denúncia** (`report`, pelo app, perfil escolhido) e
  **pedido de retirada** (`takedown`, página pública `/retirada`, sem conta, sempre por direitos autorais).
  Cada registro aponta para um título **ou** um canal (`CHECK`). O histórico fica em `moderation_events`.
- **Pedido de retirada** exige nome, e-mail, obra e direito detido e declaração de boa-fé; a comprovação
  (link) é opcional. Entra como `unconfirmed` e só vai para a fila depois que o e-mail é confirmado (token
  de 256 bits, só o hash guardado, válido por 7 dias). Não confirmados são apagados em 7 dias.
  O conteúdo é identificado pelo endereço da página no app (`/titulo/<id>`, `/assistir/<id>`, `/ao-vivo/<id>`).
- **Nada sai do ar automaticamente.** A retirada — inclusive a cautelar (`interim`), enquanto a análise não
  termina — é sempre uma ação de quem modera, registrada na denúncia e na auditoria.
- Ciclo: `open → in_review → upheld | dismissed`. Assumir a análise passa para `in_review` e define o
  responsável. Prazos: **48 h** para pedidos de retirada confirmados e **7 dias** para denúncias; o painel
  mostra os atrasados.
- Ações (`moderation.manage`) reaproveitam os serviços donos do conteúdo, cada um com a própria auditoria:
  `title_hidden` (oculta o título e encerra quem está assistindo), `channel_suspended` e
  `license_suspended` (a licença valendo agora, [ADR 0024](0024-revisao-do-modelo-de-licencas.md)). A ação
  é reservada de forma atômica (duas pessoas não aplicam em dobro) e pode ser desfeita. Concluir como
  improcedente com uma retirada ativa é recusado: desfazer é uma decisão explícita.
- Ao concluir, quem denunciou recebe o resultado por e-mail (outbox). Denúncia repetida da mesma conta sobre o
  mesmo conteúdo em análise não cria outra (índice único parcial).
- Permissões `moderation.read` (suporte, moderação, administração) e `moderation.manage` (moderação e
  administração). Nova função fixa **Moderação** (`moderator`), sem acesso a usuários e configurações.
- Limites de taxa: denúncias, 20 por hora; pedidos de retirada, 5 por hora; confirmações, 20 por hora.

## Consequências

- O processo de retirada está descrito na [política de conteúdo e licenciamento](../policies/content-and-licensing.md).
- Não há contra-notificação automatizada nem identificação automática de conteúdo (fingerprinting): ficam fora
  do escopo até haver volume que justifique.
- Denúncias e pedidos resolvidos ficam 5 anos; os dados de quem pediu a retirada são usados só para a análise.
