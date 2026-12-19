# ADR 0039 — Player avançado: faixas de áudio, preferências, marcações e próximo episódio

- Estado: aceito (2026-12-19)
- Relacionados: [ADR 0016](0016-pipeline-de-midia.md), [ADR 0017](0017-sessoes-de-reproducao-e-tokens.md),
  [ADR 0025](0025-metricas-de-reproducao.md)
- Contexto do plano: [plataforma sob demanda](../architecture/plano-sob-demanda.md), Fase 14 (P4),
  decisões E1–E5

## Contexto

O pipeline guardava só a primeira faixa de áudio do arquivo e descartava idiomas, legendas embutidas e
capítulos. O player não sabia o que vinha depois do episódio, não tinha marcações de abertura ou
créditos e não aplicava nenhuma preferência do perfil.

## Decisão

### Faixas de áudio (E1)

- O ffprobe lista as faixas de áudio do arquivo enviado (até **8**). Cada uma vira AAC estéreo, num
  conjunto de adaptação próprio no DASH (faixas de idiomas diferentes não são qualidades da mesma) e
  num grupo de áudio no HLS, sobre os mesmos segmentos CMAF.
- O idioma vem da etiqueta do arquivo e é guardado em ISO 639-1 (`por` → `pt`). Sem etiqueta, fica
  `und`. O nome vem de `title` (MKV) ou `handler_name` (MP4), ignorando nomes genéricos como
  "SoundHandler".
- O FFmpeg escreve `lang` no DASH, mas não o idioma no HLS. Depois do empacotamento, o worker reescreve
  os dois manifestos com idioma, rótulo (`Label` / `NAME`) e faixa principal (`Role main` / `DEFAULT`).
  O painel corrige idioma, rótulo e principal reescrevendo só esses dois arquivos, sem converter o
  vídeo de novo.
- Dublagem enviada como arquivo separado fica para depois: exige alinhar duração e reconverter.
- Vídeos anteriores à fase ganharam uma faixa no idioma original do título (migration). **Reprocessar**
  cria uma versão nova a partir do original guardado, com as mesmas legendas e marcações, que substitui
  a atual quando fica pronta. As duas versões dividem o original (a chave deixou de ser única), e ele só
  é apagado quando nenhuma versão com arquivos o usa.

### Preferências do perfil

`profiles` ganha `audio_language` (`null` = idioma original do título), `subtitle_mode` (`off`, `auto`
— padrão: liga quando o áudio está em outro idioma — ou `always`), `subtitle_language` (`null` = o
idioma do perfil) e `autoplay_next` (padrão ligado). A API resolve as preferências ao iniciar a sessão,
e o player escolhe o áudio antes de carregar (`preferredAudio` do Shaka) e a legenda depois. Uma troca
manual no player vale para os próximos episódios do mesmo título, neste navegador.

### Marcações (E2)

Abertura, recapitulação e créditos (`media_markers`) ficam **no vídeo**, não no episódio: um arquivo
novo tem outros tempos e não herda as marcações. São definidas no painel e validadas: uma de cada
tipo, pelo menos 1 s, dentro da duração, sem sobreposição, créditos por último. Detecção automática
(impressão digital do áudio entre episódios) não foi feita: pesa no worker e erra com aberturas que
mudam.

### Próximo episódio (E3, E4)

- A sessão informa o próximo episódio com vídeo pronto (pula os sem vídeo, vira a temporada; especiais
  só seguem especiais).
- O cartão aparece no início dos créditos ou, sem marcação, nos últimos 20 s. Com a reprodução
  automática ligada, há uma contagem de 10 s; sem ela, só o botão.
- Depois de **3** episódios seguidos tocados sozinhos sem nenhum clique ou tecla, o player pergunta
  "Ainda está assistindo?" em vez de contar, para não gastar banda nem ocupar o limite de telas.
- No fim de um filme ou do último episódio, só "Voltar ao título". Recomendar outro título fica para a
  P5.
- O player trata como fim o último meio segundo do vídeo ou um travamento a menos de 2 s do fim: em
  muitos arquivos o áudio passa um pouco da imagem, e o navegador para sem disparar `ended`.

### Legendas embutidas (E5)

Continuam descartadas. SRT e ASS embutidos poderiam virar WebVTT, mas o ASS perde a formatação e as
legendas em imagem (PGS) não convertem. O envio de `.srt`/`.vtt` pelo painel continua sendo o caminho.

## Consequências

- Migration `0013_player` reversível: a volta apaga faixas, marcações e preferências. Versões que
  dividem o original ficam com chaves distintas, para a restrição de unicidade voltar.
- Vídeos com várias faixas ocupam mais armazenamento (128 kbit/s por faixa).
- O contêiner do player expõe as faixas em uso (`data-audio-language`, `data-text-language`), usadas
  pelos testes de ponta a ponta.
