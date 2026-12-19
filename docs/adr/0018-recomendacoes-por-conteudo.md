# ADR 0018 — Recomendações por conteúdo no PostgreSQL

- Estado: aceito (2026-12-12); sinais, características e cálculo substituídos pelo [ADR 0040](0040-recomendacoes-v2.md) (2026-12-19)

## Contexto

A home personalizada precisa de "Recomendados para você" e "Porque você assistiu X". Não há volume de
uso que sustente filtragem colaborativa nem justifique um serviço de ML; os dados do catálogo (gêneros,
elenco, direção/criação) já estão no banco.

## Decisão

- **Sinais do perfil**, com peso: gostei +3, não gostei −3, na lista +2, assistido até o fim +2,
  começado +1. A avaliação é privada e serve só para isso; não há nota pública.
- **Características** dos títulos-semente: gêneros (peso 1) e pessoas (peso 2): elenco principal
  (`sort_order < 5`) e quem dirige ou cria (`Director`, `Creator`).
- **Uma consulta SQL** (CTEs `signals`, `seeds`, `features`, `seed_features`) soma, para cada título
  publicado, o peso do sinal × peso da característica em comum. Ficam fora os títulos com qualquer sinal
  (já vistos, na lista, avaliados), a própria semente, os acima da classificação do perfil e os de
  pontuação ≤ 0. Desempate pela popularidade.
- "Porque você assistiu X" usa como semente o último título com progresso, desde que não tenha "não gostei".
- **Perfil sem sinais** vê só as fileiras gerais (em alta, grátis, lançamentos…): não há "frio" inventado.
- A home monta: Continuar assistindo → Minha lista → Assista no Open Stream → Recomendados → Porque você
  assistiu X → fileiras gerais. Fileiras vazias não aparecem.

## Consequências

Explicável, testável com dados fixos e sem dependência nova. O custo cresce com o catálogo e com os
sinais do perfil, e ainda não foi medido com um catálogo grande. Se a medição mostrar lentidão, o
resultado pode ser guardado por perfil no Valkey, ou pré-calculado pelo worker. Filtragem colaborativa só será considerada com uso real que a justifique.
