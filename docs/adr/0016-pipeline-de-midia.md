# ADR 0016 — Pipeline de mídia: FFmpeg, CMAF com DASH e HLS, sem DRM

- Estado: aceito (2026-12-12). Substitui a previsão de usar Shaka Packager feita no roadmap.

## Contexto

O roadmap previa FFmpeg para codificar e Shaka Packager para empacotar. Medimos antes de adotar a
segunda ferramenta.

## Decisão

- **Só FFmpeg** (LGPL/GPL, já necessário): o muxer `dash` com `-hls_playlist 1` gera, numa passada,
  segmentos fMP4 (CMAF) de 4 s compartilhados por `manifest.mpd` (DASH) e `master.m3u8` (HLS). O Shaka
  Packager seria um segundo binário e uma etapa a mais sem ganho para conteúdo sem DRM. Ele volta a ser
  avaliado se houver DRM ou empacotamento ao vivo (Fase 5).
- Escada H.264 + AAC: 360p (0,8 Mb/s), 540p (1,8), 720p (3) e 1080p (5,5); nunca acima da resolução
  original. Pôster JPEG tirado do vídeo. Legendas SRT ou VTT, convertidas para WebVTT.
- Validação com `ffprobe` antes de codificar: até 6 h, até 8192 px; arquivo que não é vídeo falha sem
  novas tentativas (`PermanentJobError`). O original recebe SHA-256.
- Processamento no worker, na fila do PostgreSQL ([ADR 0010](0010-fila-de-tarefas-no-postgresql.md)),
  com concessão de 15 min renovada a cada 5 s enquanto o FFmpeg avança. Uma conversão de 2 h em
  1080p cabe numa máquina comum; uma fila dedicada só entra com medição que mostre a necessidade.
- Importação do Internet Archive: só de itens já ligados ao título; downloads só de `archive.org`, em
  partes diretamente para o S3.
- Publicar uma nova versão arquiva a anterior e apaga os arquivos dela, numa transação que garante no
  máximo um vídeo pronto por título ou episódio.
- **Sem DRM.** O conteúdo é de domínio público, aberto ou licenciado para isso; a proteção é de acesso
  (licença, sessão, token), não de cópia.

## Consequências

FFmpeg passa a ser requisito do worker (e da CI). Codificar em `veryfast` troca um pouco de compressão por
tempo; `MEDIA_X264_PRESET` ajusta isso. Conteúdo licenciado com exigência contratual de DRM não pode ser
publicado até que exista suporte.
