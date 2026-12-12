# ADR 0017 — Sessões de reprodução, tokens assinados e limite de telas

- Estado: aceito (2026-12-12)

## Contexto

Os players pedem dezenas de arquivos por minuto, sem cookies em muitas plataformas. A autorização precisa
valer por pedido, ser barata de conferir e poder ser cortada (revogação de licença, limite de telas).

## Decisão

- `POST /v1/playback/sessions` confere perfil, classificação indicativa, licença válida, vídeo pronto e o
  limite de telas da conta (`playback.max_concurrent_streams`, padrão 3), sob um _advisory lock_ por conta.
  Uma nova reprodução no mesmo login substitui a anterior em vez de contar outra tela.
- Token = `sessionId.expiração.HMAC-SHA256` (base64url), com segredo próprio (`PLAYBACK_SIGNING_SECRET`) e
  validade curta (`PLAYBACK_TOKEN_TTL_SECONDS`, padrão 10 min). Vai no **caminho** da URL
  (`/v1/stream/{token}/{assetId}/{arquivo}`), assim os segmentos relativos do manifesto herdam o token.
- Batimento a cada 15 s: grava a posição, reconfere a licença e devolve um token novo, que o player troca
  num filtro de requisição. Resposta 410 (`PLAYBACK_REVOKED`, `PLAYBACK_ENDED`) para o player.
- A entrega confere a assinatura e se a sessão está ativa (batimento nos últimos 3 min). Esse resultado é
  lembrado por 10 s em memória: uma revogação corta a entrega em até 10 s, e o batimento seguinte encerra
  o player.
- Só nomes de arquivo do pacote são aceitos (lista fechada por expressão regular). Segmentos têm cache
  `immutable`; manifestos, `no-cache`. Suporte a `Range`.
- Sessões sem batimento há 5 min são encerradas pelo worker; as encerradas são apagadas após 30 dias.
- Progresso por perfil (`playback_progress`): retomada 5 s antes do ponto salvo; abaixo de 30 s ou perto
  do fim começa do início. "Perto do fim" é o que vier antes entre 95% da duração e os últimos 2 min,
  mas nunca antes de 90% (vídeos curtos).

## Consequências

Um token vazado vale no máximo até expirar e só enquanto a sessão estiver ativa. Com várias instâncias da
API, o cache de 10 s é por instância, e o limite continua valendo. Uma CDN pode assumir a entrega
validando o mesmo token na borda, quando a banda justificar.
