# ADR 0020 — Canais ao vivo com MediaMTX e entrega pela API

- Estado: substituído pela [ADR 0034](0034-plataforma-somente-sob-demanda.md) (aceito em 2026-12-12; a TV ao vivo saiu na Fase 10)

## Contexto

A Fase 5 traz canais ao vivo. O briefing exige origem identificada e autorização de distribuição
comprovada, proíbe agregadores de listas IPTV não autorizadas e pede o mesmo cuidado da reprodução
própria: limite de telas, revogação imediata, classificação indicativa. É preciso receber o sinal do
parceiro, empacotar em HLS e entregar ao player sem expor o servidor de mídia.

## Decisão

- **MediaMTX 1.22** (MIT, binário único) recebe o sinal e gera HLS (fMP4, segmentos de 2 s). Fica na rede
  interna; só a porta de envio (SRT/RTMP) é pública. Sem transcodificação ao vivo: o parceiro envia
  H.264/AAC e o MediaMTX só reempacota. DVR, WebRTC, RTSP e gravação ficam desligados.
- **Autorização = licença.** A licença da Fase 3 passa a apontar para um título **ou** um canal (`CHECK`
  com exatamente um dos dois), com a mesma revisão em quatro olhos, documentos, territórios, vigência e
  revogação. O canal só aparece e só toca publicado e com licença aprovada, vigente, válida na região da
  instância e com streaming. Publicar sem licença responde `CHANNEL_NOT_LICENSED`.
- **Fontes**: `push` (o parceiro envia por SRT ou RTMP com uma chave por canal, gerada pela API, mostrada
  uma vez e guardada só como SHA-256; trocar a chave derruba quem envia) ou `pull` (um HLS oficial `https`,
  sujeito à proteção contra SSRF, [ADR 0022](0022-protecao-ssrf.md)). Não há importação de M3U.
- **Gancho de autorização**: o MediaMTX consulta `POST /v1/internal/mediamtx/auth?secret=…` a cada envio,
  leitura ou chamada à API de controle. Envio só em `ch-<uuid>` de canal `push` não suspenso com a chave
  certa; leitura e API só com a credencial interna (`MEDIAMTX_SECRET`). Comparações em tempo constante.
- **Caminhos**: o worker reconcilia a cada 30 s os caminhos `ch-*` do MediaMTX com o banco (a configuração
  feita pela API do MediaMTX vive só na memória dele). Gerar a chave já cria o caminho; suspender ou trocar
  a fonte o remove.
- **Reprodução**: `POST /v1/playback/sessions/live` reaproveita as sessões da Fase 3 (limite de telas,
  batimento a cada 15 s, token assinado com `channel:<id>`). A entrega `GET /v1/live-stream/{token}/{canal}/{arquivo}`
  repassa o HLS do MediaMTX: cada sessão de reprodução ganha uma sessão de leitura no MediaMTX, os links
  das playlists perdem o `?session=` interno e o player só vê o token. Suspender ou revogar encerra as
  sessões; o batimento seguinte responde 410.
- **Saúde**: o worker lê `/v3/paths/list` a cada 30 s — `online` (sinal com bytes novos), `unstable` (erros
  de quadro ou menos de 64 kbps), `offline` — com taxa, codec e resolução; o histórico fica 30 dias.

## Alternativas consideradas

- **SRS, Nginx-RTMP, Wowza**: SRS é bom, mas mais pesado; Nginx-RTMP está parado; Wowza é proprietário.
- **Transcodificar ao vivo (escada de bitrates)**: custo de CPU contínuo por canal sem necessidade medida.
  Fica para quando houver canais com público que justifique.
- **Expor o HLS do MediaMTX direto ao player**: exigiria replicar no MediaMTX a autorização por sessão,
  o limite de telas e a revogação. Pela API, vale a regra que já existe.

## Consequências

Toda a banda ao vivo passa pela API (como os vídeos). Uma CDN na frente, com o token no caminho, resolve
quando houver necessidade (Fase 8). Um MediaMTX parado deixa os canais `offline` sem afetar o restante.
