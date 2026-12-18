# ADR 0022 — Proteção contra SSRF em endereços informados no painel

- Estado: substituído pela [ADR 0034](0034-plataforma-somente-sob-demanda.md) (aceito em 2026-12-12; a TV ao vivo saiu na Fase 10)

## Contexto

A Fase 5 é a primeira em que a plataforma busca endereços informados por pessoas: o HLS de canais `pull` e
o guia XMLTV. Sem cuidado, um endereço poderia apontar para a rede interna (banco, MediaMTX, metadados da
nuvem em `169.254.169.254`).

## Decisão

- `platform/net/safe-fetch.ts`: só `http`/`https` (fontes de vídeo, só `https`), sem usuário e senha na URL,
  portas 80 e 443. Todos os IPs resolvidos precisam ser públicos: ficam fora loopback, redes privadas,
  link-local, CGNAT, multicast, reservados, documentação e os equivalentes IPv6 (incluindo IPv4 mapeado).
- A checagem é repetida **no momento da conexão** (`lookup` próprio), o que fecha o "DNS rebinding", e a
  cada redirecionamento (até 3). Respostas têm limite de tamanho e de tempo.
- Endereços são validados ao salvar (`URL_NOT_ALLOWED`) e de novo antes de cada uso pelo worker.
- `OUTBOUND_ALLOW_PRIVATE=true` libera endereços internos só em desenvolvimento e testes; o processo
  recusa iniciar com ela em produção.

## Consequências

Um HLS `pull` aprovado passa ao MediaMTX, que faz a conexão: o worker revalida o endereço a cada
reconciliação e retira o caminho se ele passar a resolver para a rede interna.
