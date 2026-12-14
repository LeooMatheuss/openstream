# ADR 0030 — Testes de carga com k6

- Estado: aceito (2026-12-13)
- Atualização: na Fase 10, o pedido de canais ao vivo saiu do roteiro de navegação ([ADR 0034](0034-plataforma-somente-sob-demanda.md)).

## Contexto

Antes de operar em produção é preciso saber quanto a API aguenta num servidor e quais rotas degradam
primeiro. Os testes E2E validam o comportamento, não a capacidade.

## Decisão

- **k6** (`tests/load/openstream.js`), rodado pela imagem oficial `grafana/k6` (`pnpm load:test`), sem
  dependência no projeto. O cenário cria contas de teste (confirmadas pelo Mailpit) e simula espectadores
  navegando (início, título, busca, ao vivo) e assistindo (início de reprodução e batimentos a cada 15 s).
- **Limites que reprovam o teste**: menos de 1% de erros; p95 de 400 ms no início e na busca, 300 ms em
  título e ao vivo, 200 ms nos batimentos e 600 ms para iniciar a reprodução.
- `pnpm load:seed` e `pnpm load:clean` carregam e removem um catálogo de teste (sem mídia). O cenário
  "assistir" usa os títulos tocáveis da home: publique antes ao menos um vídeo com licença aprovada pelo
  painel; sem ele, o teste avisa e mede só a navegação.
- IPs diferentes por `X-Forwarded-For` (exige `TRUST_PROXY=1`) para não esbarrar nos limites por IP.
- **Fora do CI**: o resultado depende da máquina. Roda-se antes de cada versão e ao mudar consultas
  centrais; nunca contra uma instância em produção.

## Alternativas

- **Artillery / Locust**: equivalentes, mas exigem Node ou Python com dependências; o k6 roda num binário.
- **Rodar no CI**: máquinas compartilhadas dão números instáveis e reprovações falsas.

## Consequências

Uma referência de capacidade por versão. A entrega dos segmentos de vídeo (S3 e proxy) não é medida aqui:
depende do armazenamento e da rede de cada instância.
