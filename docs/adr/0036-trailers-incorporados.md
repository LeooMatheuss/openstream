# ADR 0036 — Trailers incorporados com carregamento por clique

- Estado: aceito (2026-12-18)
- Relacionados: [ADR 0013](0013-fontes-externas-atribuicao-e-termos.md),
  [ADR 0028](0028-cabecalhos-de-seguranca-e-dast.md)
- Contexto do plano: [plataforma sob demanda](../architecture/plano-sob-demanda.md), Fase 11 (P1), decisão
  A2

## Contexto

O TMDB fornece trailers e teasers como links para o YouTube e o Vimeo. Os vídeos não podem ser copiados
para o Open Stream. Um player incorporado melhora a página do título, mas o YouTube e o Vimeo recebem o
endereço IP de quem assiste e podem gravar cookies; a política de privacidade (LGPD) só aceita isso com
uma ação da pessoa.

A CSP (ADR 0028) não permitia nenhum `iframe`.

## Decisão

- Guardar só **trailers e teasers oficiais** do YouTube e do Vimeo (`title_videos`), até 5 por título,
  com chave validada (`^[A-Za-z0-9_-]{1,64}$`). O idioma da instância vem primeiro, depois inglês.
- Na página do título, o trailer aparece como um **botão** com o fundo do próprio título. Nada do site do
  vídeo é carregado (nem miniatura) antes do clique. O botão avisa que o vídeo vem do YouTube ou do Vimeo
  e que esse site recebe o IP.
- Depois do clique, o `iframe` usa `https://www.youtube-nocookie.com/embed/…` ou
  `https://player.vimeo.com/video/…?dnt=1`.
- A CSP do **site** passa a ter `frame-src https://www.youtube-nocookie.com https://player.vimeo.com`;
  a do painel continua com `frame-src 'none'`.

## Alternativas

- **Abrir o trailer no site externo**: sem mudar a CSP e sem `iframe`, mas tira a pessoa da página.
- **Player incorporado carregado com a página**: envia o IP e possíveis cookies a terceiros sem ação da
  pessoa.
- **Miniatura do YouTube antes do clique** (`i.ytimg.com`): também é uma requisição a terceiros antes do
  clique.

## Consequências

- A política de cookies continua sem cookies de terceiros antes de uma ação da pessoa.
- O teste ponta a ponta confere que nenhuma requisição ao YouTube acontece antes do clique (com a
  resposta simulada, sem sair para a internet).
- Se um dia houver trailers próprios (arquivo licenciado), eles usam o player do Open Stream e esta
  exceção na CSP não se aplica.
