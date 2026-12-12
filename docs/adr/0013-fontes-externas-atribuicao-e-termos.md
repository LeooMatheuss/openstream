# ADR 0013 — Fontes externas: termos de uso e atribuição

- Estado: aceito (2026-12-12)

## Decisão

| Fonte            | Uso                                                        | Condições respeitadas                                                                                        |
| ---------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| TMDB             | Metadados, classificação BR, onde assistir (via JustWatch) | Token do operador (`TMDB_API_TOKEN`), uso não comercial, atribuição a TMDB e JustWatch em todas as páginas   |
| Wikidata         | Ligações entre ids e indício de direitos autorais (P6216)  | Dados CC0; consultas em lote com `User-Agent` identificado e respeito a `Retry-After`                        |
| Internet Archive | Filmes da coleção `feature_films` com licença declarada    | Só itens com `licenseurl` aberta (domínio público ou Creative Commons); link para o acervo, sem copiar mídia |

- O catálogo **só aponta** para onde assistir: links para o provedor (pela página do TMDB/JustWatch) ou para
  o item no Internet Archive. Não há extração, reprodução ou cópia de vídeo nesta fase.
- Conteúdo adulto do TMDB é recusado na importação.
- Clientes HTTP com ritmo mínimo entre chamadas, tempo limite e novas tentativas limitadas.
- Testes usam gravações (fixtures) e não chamam as APIs reais.

## Consequências

Quem opera comercialmente precisa de licença própria do TMDB. Reproduzir um item do Internet Archive na
plataforma (Fase 3) exigirá registro e revisão de licença; a licença declarada pelo acervo é ponto de
partida, não garantia.
