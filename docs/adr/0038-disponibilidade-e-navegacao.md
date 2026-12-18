# ADR 0038 — Disponibilidade dos títulos e navegação

- Estado: aceito (2026-12-18)
- Relacionados: [ADR 0009](0009-modelo-de-catalogo-e-ids-externos.md),
  [ADR 0013](0013-fontes-externas-atribuicao-e-termos.md),
  [ADR 0037](0037-anilist-fonte-de-animes.md)
- Contexto do plano: [plataforma sob demanda](../architecture/plano-sob-demanda.md), Fase 13 (P3),
  decisões C1–C5

## Contexto

"Onde assistir" vinha do TMDB (dados da JustWatch) e era regravado a cada importação: quando um título
saía de um serviço, a oferta sumia sem rastro, e nada dizia há quanto tempo a informação tinha sido
conferida. Títulos fora das listas sincronizadas nunca eram reverificados. A navegação também era só a
home e a busca: sem menus de Filmes, Séries, Animes, Documentários e Gêneros, e sem filtros por país,
idioma, ordem ou temporada de anime.

## Decisão

### Estados de uma oferta

- `title_offers` ganha `status` (`available` | `unavailable`), `checked_at` (última vez que a fonte
  confirmou) e `status_changed_at`. A oferta que deixa de vir da fonte não é apagada: vira
  `unavailable`. Se voltar, volta a `available`.
- **Não confirmada** não é gravada: é `available` com `checked_at` há mais de **14 dias** (a fonte
  falhou ou o título deixou de ser verificado). O site mostra a oferta com o aviso "Não confirmada desde
  …"; o painel mostra o estado.
- Cada entrada ou saída grava uma linha em `title_offer_history` (`added` | `removed`). O site mostra as
  saídas dos últimos **30 dias** ("Saiu da Netflix em …") quando não há outra oferta do mesmo serviço.
- `titles.offers_checked_at` guarda a última verificação do título, mostrada como "Verificado em …".
- Retenção: histórico e ofertas indisponíveis com mais de **2 anos** são apagados pelo job de
  reverificação. Não há dado pessoal nessas tabelas.

### Reverificação

O job `catalog.offers.check` roda de hora em hora (só com `TMDB_API_TOKEN`) e consulta
`/{movie|tv}/{id}/watch/providers` de até `CATALOG_OFFER_CHECKS_PER_RUN` títulos (padrão 300). Um título
**procurado** é reverificado depois de **1 dia**; os outros, depois de **7 dias**; o nunca verificado
vem primeiro. Procurado (C3) é o título entre os 500 mais populares no TMDB, que está na Minha Lista de
algum perfil ou que foi reproduzido nos últimos 30 dias. **Não** registramos visitas às páginas: o
sinal de interesse vem de dados que já existem (LGPD, minimização). Erro temporário do TMDB (limite,
indisponibilidade) interrompe a execução; o restante fica para a próxima hora.

O painel tem "Verificar agora" por título (limite de 30 por minuto) e a sincronização "Onde assistir"
na página Sincronização.

### Provedores no painel

`watch_providers` ganha `enabled` (ocultar um serviço no site, na busca e nos filtros sem apagar dados)
e `priority_curated` (ordem fixada no painel, que a sincronização de referência do TMDB passa a
respeitar). Ocultar ou exibir reindexa a busca.

### Só a região da instância (C2)

Ofertas são lidas e gravadas só para `CATALOG_REGION`. O TMDB entrega um link por região (a página da
JustWatch), e não por serviço; guardar outras regiões só aumentaria o volume sem uso no site.

### Kitsu fica só como id (C1)

O plano previa links oficiais de streaming de anime pelo Kitsu (`/anime/{id}/streaming-links`).
Verificamos a API pública: os links não informam região (não dá para saber se valem no Brasil) e a
manutenção desses dados parou em 2018, com serviços que já não existem. Mostrar isso contradiria os
estados acima. O cliente do Kitsu não foi feito; o id do Kitsu continua vindo do Wikidata e aparece nos
links externos do título.

### Navegação

- Menus **Filmes** e **Séries** (sem animes), **Animes** (com formato e temporada de lançamento),
  **Documentários** (gênero 99 do TMDB, filmes e séries) e **Gêneros**. Todas usam a busca, com os
  mesmos filtros, guardados na URL.
- Filtros novos na busca: `isAnime`, `format`, `originCountry`, `originalLanguage`, `animeSeason` e
  `sort` (`relevance`, `popularity`, `newest`, `oldest`). "Mais recentes" mostra só o que já foi
  lançado. Com `facets=true`, a busca devolve os países, idiomas e temporadas de anime que têm títulos
  nos filtros atuais, e o site mostra só esses nas listas. Todo valor é validado por formato antes de
  virar filtro do Meilisearch.
- O índice ganha `releaseDate`, `originCountries` e `originalLanguage`. **Instalações existentes
  precisam de uma reindexação** (`search.reindex`, ou o botão no painel) para os filtros novos.

### Home (C4, C5)

Fileiras novas: **Em alta** (popularidade do TMDB), **Mais assistidos no Open Stream** (só aparece
quando ao menos **5 perfis diferentes** assistiram no período de 7 dias, para não expor o gosto de
poucas pessoas), **Lançamentos**, **Animes da temporada** (a atual ou a anterior), os 3 serviços com
mais títulos, produções do país da instância e lançados no ano. Cada fileira leva o filtro que a gerou,
e o "ver tudo" abre a navegação com ele. Sem cache da home no Valkey por enquanto (C5): as consultas
usam índices e o volume ainda não pede isso.

## Consequências

- A migration `0012_availability` é reversível; a volta apaga o histórico e as ofertas indisponíveis.
- O consumo do TMDB sobe em até 300 consultas por hora (padrão), bem abaixo do limite da API.
- As ofertas continuam dependendo da JustWatch via TMDB, com a atribuição já exigida (ADR 0013).
