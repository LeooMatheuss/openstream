# ADR 0024 — Revisão do modelo de licenças: permissões, exclusões, suspensão e estados

- Estado: aceito (2026-12-12). Complementa a [ADR 0015](0015-modelo-de-licencas.md).
- Atualização: na Fase 10, licenças passaram a ser só de títulos (sempre com streaming e hospedagem) ([ADR 0034](0034-plataforma-somente-sob-demanda.md)).

## Contexto

O briefing lista, para cada conteúdo, permissões de hospedagem, redistribuição, transmissão pública e uso
comercial, territórios autorizados **e restritos**, restrições, data de revisão e os estados Pendente de
verificação, Aprovado, Aprovado com restrições, Expirado, Suspenso e Removido. A ADR 0015 cobria só
streaming, territórios autorizados e o ciclo de revisão.

## Decisão

- Novas colunas em `licenses`: `allows_hosting` (padrão **verdadeiro**, para as licenças já aprovadas
  continuarem válidas), `allows_redistribution`, `allows_public_performance`, `allows_commercial_use`
  (padrão falso), `excluded_territories` (ISO, sem `WW`; sobreposição com os autorizados é recusada com
  `INVALID_TERRITORIES`), `restrictions` (texto) e `review_due_on`.
- Para **reproduzir um vídeo** a licença precisa autorizar streaming **e** hospedagem do arquivo aqui; canais
  ao vivo exigem só streaming (o sinal é do parceiro). A região da instância não pode estar entre os
  territórios excluídos (vale também com `WW`).
- Novo estado gravado **`suspended`**: temporário e reversível (`approved ⇄ suspended`, com motivo), encerra
  na hora as reproduções, como a revogação. Só quem aprova licenças suspende e desfaz — ou a moderação, por
  uma denúncia ([ADR 0023](0023-moderacao-e-retirada.md)). Revogar continua definitivo e vale também para
  suspensas.
- Os estados do briefing são **derivados**, não gravados (`effectiveStatus`): Pendente de verificação =
  `in_review`; Aprovada com restrições = aprovada com `restrictions` preenchido; Expirada = aprovada ou
  suspensa com a vigência encerrada; Removida = `revoked`. Gravar estados que dependem do calendário
  exigiria uma tarefa diária e poderia ficar defasado.
- **Pendências** (vencendo em 30 dias, revisão atrasada, suspensas, em revisão) são calculadas na hora a
  partir de índices em `valid_until` e `review_due_on`, sem tarefa agendada.
- "Hoje" é sempre o dia no fuso da instância (`APP_TIME_ZONE`), exposto em `GET admin/licenses/calendar`;
  o formulário do painel usa essa data em vez do relógio do navegador.
- Documentos de licenças encerradas (revogadas, recusadas ou vencidas) há mais de **5 anos** são expurgados
  pelo worker: o arquivo e a linha do documento saem, a licença fica com `documents_purged_at`.

## Consequências

- `PlayabilityProblem` ganha `suspended` e `hosting_not_allowed`. Redistribuição, transmissão pública e uso
  comercial são registro e consulta: a plataforma não oferece download nem exibição pública, então não há o
  que bloquear por elas hoje.
- O `down` da migration devolve suspensas para `approved` antes de recriar o tipo.
