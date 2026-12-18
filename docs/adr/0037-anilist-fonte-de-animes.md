# ADR 0037 — AniList como fonte de dados de animes

- Estado: aceito (2026-12-18)
- Relacionados: [ADR 0009](0009-modelo-de-catalogo-e-ids-externos.md),
  [ADR 0013](0013-fontes-externas-atribuicao-e-termos.md),
  [ADR 0035](0035-anime-franquias-e-relacoes.md)
- Contexto do plano: [plataforma sob demanda](../architecture/plano-sob-demanda.md), Fase 12 (P2),
  decisões B1–B4

## Contexto

O TMDB continua a fonte principal dos títulos. Para animes, porém, ele não informa temporada de
lançamento (primavera de 2023), estúdio de animação, personagens com dubladores japoneses e brasileiros,
demografia (shounen, seinen…) nem as relações entre as obras (continuação, história paralela,
compilação). O AniList tem tudo isso numa API GraphQL pública e oficial, sem cadastro.

Os dois catálogos não se correspondem um para um: no TMDB, uma série tem várias temporadas; no AniList,
cada temporada é uma obra separada, ligada à anterior como `SEQUEL`.

## Decisão

### Correspondência TMDB ↔ AniList

Cada título marcado como anime é ligado a uma ou mais obras do AniList (`anime_media`), nesta ordem:

1. **Wikidata**: o item que tem o id do TMDB informa também o id do AniList (P8729), do MyAnimeList
   (P4086) e do Kitsu (P11495). A ligação é automática.
2. **Busca** no AniList pelo título original e, sem resultado, pelo nome localizado. A nota compara todos
   os pares de nomes (bigramas de Dice + ano, como na correspondência do Internet Archive) e é cortada
   pela metade quando o formato não combina com o tipo do título (um filme do AniList para uma série do
   TMDB) e em 10% quando o formato combina, mas não é o principal (especial, OVA). A partir de **0,9**, e
   com a segunda colocada pelo menos 0,05 abaixo, a ligação é automática; de **0,5** a 0,9, as até três
   melhores vão para a revisão no painel (`match_candidates` com fonte `anilist`); abaixo disso, o título
   fica sem correspondência e só é tentado de novo depois de 30 dias.
3. **Continuações**: numa série do TMDB com duas ou mais temporadas, a cadeia `SEQUEL` (TV, TV curta e
   ONA, até 12 passos) liga as temporadas seguintes. A temporada do TMDB é a última que estreou até 15
   dias depois da estreia da obra no AniList.
4. **Painel**: a curadoria liga pelo id ou pelo endereço do AniList, escolhe a temporada, desliga obras e
   aceita ou recusa sugestões.

A **força** da ligação decide os conflitos (uma obra do AniList só pode estar em um título): painel >
Wikidata > busca > continuação. Uma ligação mais forte tira a obra de um título com ligação mais fraca;
caso contrário, vira sugestão em revisão, mostrando o título que já a tem (possível duplicata no
catálogo). Obra desligada no painel fica recusada e não volta sozinha.

### O que vem do AniList

- Temporada de lançamento e nomes alternativos (romaji, inglês, nativo e sinônimos, até 50, sem repetir
  os nomes já conhecidos). Entram na busca do site.
- Ids externos do AniList, MyAnimeList e Kitsu, com link na página do título.
- Estúdios de animação (`companies.anilist_id`; um estúdio de mesmo nome vindo do TMDB é reaproveitado).
- Personagens com a voz japonesa e a brasileira (`title_voice_credits`, até 60 por título). Uma pessoa do
  elenco do TMDB com o mesmo nome no mesmo título ganha o id do AniList, em vez de virar outra pessoa.
- Demografia e temas relevantes como tags (temas e cenários com relevância de pelo menos 60%, sem spoiler
  nem tag adulta, até 8).
- `is_anime` e formato, enquanto a curadoria não decidir esses atributos.
- Relações entre títulos do catálogo, com fonte `anilist`.

### Decisões B1–B4

- **B1**: o Kitsu fica para a Fase P3 (links oficiais de streaming). Agora só o id dele é guardado, vindo
  do Wikidata.
- **B2**: as relações do AniList entram direto, com fonte `anilist`. Relação removida no painel fica
  registrada (`title_relation_dismissals`) e não volta; recolocá-la pelo painel apaga o registro. **A
  curadoria sempre vence**: atributos e tags salvos no painel ficam marcados (`attributes_curated`,
  `tags_curated`) e o AniList deixa de mudá-los.
- **B3**: nenhum título é criado a partir de uma obra que só existe no AniList (sem dados do TMDB, sem
  imagens nem sinopse). As obras relacionadas que faltam no catálogo aparecem na página do anime no
  painel.
- **B4**: nenhuma imagem do AniList. Pessoas sem foto do TMDB aparecem com a inicial; a CSP não muda.

### Limites e termos

- O AniList limita a **30 requisições por minuto** (o valor publicado é 90; a API informa 30 no cabeçalho
  `X-RateLimit-Limit` desde que entrou em modo degradado). O cliente espera 2,1 s entre chamadas, busca
  até 10 obras por chamada e respeita `Retry-After` em 429.
- A sincronização roda a cada 6 horas: até 25 títulos pendentes e até 30 atualizações de dados com mais
  de 7 dias. Um anime importado do TMDB entra na fila na hora.
- Os termos do AniList permitem uso **não comercial** gratuito. A página dos termos não pôde ser lida
  automaticamente (o site de documentação respondeu 403 ao acesso automatizado); a avaliação seguiu o que
  o AniList publica sobre a API e o mesmo cuidado já tomado com o TMDB (ADR 0013). O painel de
  integrações avisa, e `ANILIST_ENABLED=false` desliga a fonte.
- A página do título dá crédito ao AniList com link para a obra.

## Alternativas

- **Jikan (MyAnimeList não oficial)**: lê páginas públicas por raspagem; descartado no plano (D4).
- **Um título por obra do AniList**: refletiria o AniList, mas duplicaria as séries do TMDB e criaria
  títulos sem imagem nem sinopse.
- **Sem revisão, só ligações automáticas**: os nomes de anime variam muito entre fontes (romaji, inglês,
  tradução); ligar com nota média geraria dados errados sem ninguém ver.

## Consequências

- Novas tabelas `anime_media`, `anime_media_relations`, `title_voice_credits` e
  `title_relation_dismissals` (migration `0011_anime_sources`, reversível).
- A revisão das sugestões do AniList fica na página **Animes** do painel, e não com um filtro de fonte
  na revisão do acervo (que trata de vídeo e licença do Internet Archive).
- Testes usam respostas gravadas: uma real (Cowboy Bebop) para o mapeamento e obras fictícias
  (ids a partir de 1999990000) para a integração e o E2E, sem chamar o AniList real.
