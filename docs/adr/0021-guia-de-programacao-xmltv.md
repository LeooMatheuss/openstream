# ADR 0021 — Guia de programação em XMLTV

- Estado: substituído pela [ADR 0034](0034-plataforma-somente-sob-demanda.md) (aceito em 2026-12-12; a TV ao vivo saiu na Fase 10)

## Contexto

Os canais precisam de "agora / a seguir", programação do dia e uma grade. XMLTV é o formato aberto que
emissoras e ferramentas de EPG publicam.

## Decisão

- **Fonte por canal**: um endereço XMLTV (lido a cada 6 horas pelo worker e sob demanda no painel) ou um
  arquivo enviado pelo painel. Arquivos com vários canais usam `epg_channel_id`; com um só canal, ele vale.
  Aceita `.xml` ou `.xml.gz` até 20 MB.
- **Parser**: `fast-xml-parser` (única dependência nova da fase) com entidades desligadas. Documentos com
  `<!ENTITY` são recusados antes do parse (XXE e "billion laughs"); as cinco entidades padrão e as
  referências numéricas são decodificadas à parte. Até 20 000 programas por arquivo, cada um com até 24 h.
- **Armazenamento**: `channel_programs`, de 24 h atrás a 14 dias à frente. Cada importação troca a
  programação futura do canal numa transação; programas sobrepostos são descartados. Programas encerrados
  há mais de 7 dias são apagados pelo worker.
- **Busca de canais** por nome no PostgreSQL (`ILIKE` e similaridade de trigramas, `pg_trgm`): poucos canais
  não justificam um índice no Meilisearch.

## Consequências

Um guia com erro não derruba o anterior: a falha fica em `epg_error`, visível no painel. O fuso vem de cada
horário do XMLTV (`20261212200000 -0300`).
