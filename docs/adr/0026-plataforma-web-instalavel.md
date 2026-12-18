# ADR 0026 — Plataforma web instalável no computador (PWA), sem apps nativos

- Estado: aceito (2026-12-13)
- Atualização: na Fase 10, saíram o atalho "Ao vivo" e o modo ao vivo do player ([ADR 0034](0034-plataforma-somente-sob-demanda.md)).

## Contexto

O roadmap previa, na Fase 7, apps nativos (React Native / Media3), login por código para TVs e um SDK
para esses apps. Na revisão da fase, a decisão foi concentrar o produto na **web**: assistir no navegador
e no computador, com a mesma base de código, os mesmos testes e sem lojas de aplicativos.

## Decisão

- **Sem apps nativos nesta fase.** Ficam fora o login por código (RFC 8628), o SDK com tokens no corpo e
  qualquer app de TV ou celular. A API continua aceitando `delivery: "body"` para clientes futuros.
- O site vira **PWA instalável**: manifesto (`app/manifest.ts`, no idioma do cookie), ícones (192, 512 e
  _maskable_), atalhos para Início, Ao vivo, Minha lista e Busca, janela própria (`standalone`, com
  `window-controls-overlay` quando disponível) e o botão "Instalar no computador" na página Conta quando o
  navegador oferece a instalação.
- **Service worker mínimo** (`public/sw.js`, registrado só em produção): guarda apenas a página
  `/offline` e os ícones. Navegações vão sempre à rede e, sem conexão, mostram `/offline`. **API, mídia e
  páginas autenticadas nunca são guardadas**: catálogo e reprodução dependem de licença e perfil, e o
  cache poderia mostrar conteúdo retirado do ar ou de outro perfil. `sw.js` é servido com `no-cache`.
- **Uso no computador**: atalhos de teclado no player (espaço/K, F, M, ← →; setas desligadas ao vivo) e
  **Media Session** (teclas de mídia do teclado e controles do sistema, com nome e pôster do título ou
  canal). Nenhuma dependência nova.

## Alternativas

- **Tauri ou Electron**: instaladores por sistema, toolchain extra (Rust ou Chromium embutido) e
  atualização própria; o PWA entrega janela, ícone e atalhos com o mesmo código do site.
- **Service worker com cache de páginas e da API (offline completo)**: conflita com licenças, retirada de
  conteúdo e controle parental.

## Consequências

Uma única aplicação para navegador e computador; atualizações chegam a todos no próximo acesso. Safari e
Firefox no computador não oferecem o botão de instalação (o site funciona igual no navegador). Apps
nativos, se voltarem ao roadmap, precisam de um novo ADR.
