# ADR 0015 — Licenças: modelo, revisão em quatro olhos e território

- Estado: aceito (2026-12-12)

## Contexto

Nada pode ser reproduzido sem autorização. A licença declarada por uma fonte (Internet Archive, Wikidata)
é um indício, não garantia: precisa de registro, documento e revisão humana.

## Decisão

- Uma licença pertence a um título e tem: tipo (domínio público, Creative Commons com variante, contrato,
  produção própria), licenciante, territórios (ISO 3166 ou `WW`), vigência (início e fim opcional),
  autorização de streaming, texto de atribuição, URL da fonte (https), observações e documentos.
- Ciclo: `draft → in_review → approved | rejected`; `approved → revoked`. Só rascunhos e recusadas são
  editados, e editar volta a licença para rascunho. O vencimento não muda o estado: ele é calculado
  (`playabilityProblem`), assim uma licença vencida volta a valer se a vigência for corrigida por nova revisão.
- Para enviar à revisão: contrato exige documento; os demais tipos, URL da fonte ou documento;
  Creative Commons exige variante e, exceto CC0, atribuição.
- **Quatro olhos**: quem criou ou enviou não aprova. A configuração `licenses.require_second_reviewer`
  desliga a regra em instâncias de uma pessoa só; a aprovação pela mesma pessoa fica marcada
  (`selfReviewed`) na auditoria.
- Permissões separadas: `licenses.read`, `licenses.manage` (cadastrar, documentos, enviar) e
  `licenses.approve` (aprovar, recusar, revogar).
- Documentos (PDF, PNG, JPEG, WebP, até 20 MB) têm o tipo conferido pelo conteúdo e SHA-256 registrado.
- **Território** = a região da instância (`CATALOG_REGION`). Não há geolocalização por IP: é imprecisa,
  contornável e exigiria tratar mais um dado pessoal. Quem opera em outro país configura a própria região.
- Revogar encerra na hora as sessões de reprodução do título ([ADR 0017](0017-sessoes-de-reproducao-e-tokens.md)).
- Todas as ações são auditadas (`license.*`).

## Consequências

O título só aparece como "Assistir no Open Stream" com licença aprovada, vigente, com streaming autorizado
e território coberto, mais um vídeo pronto. Revisões periódicas, permissões completas, territórios excluídos e
suspensão foram acrescentados na [ADR 0024](0024-revisao-do-modelo-de-licencas.md).
