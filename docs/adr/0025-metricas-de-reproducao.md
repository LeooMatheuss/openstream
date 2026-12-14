# ADR 0025 — Métricas de reprodução (QoE) e estatísticas agregadas

- Estado: aceito (2026-12-12)
- Atualização: na Fase 10, métricas e relatórios passaram a ser só de títulos ([ADR 0034](0034-plataforma-somente-sob-demanda.md)).

## Contexto

O painel precisa de estatísticas (quem assiste agora, reproduções por dia, contas ativas, mais vistos) e de
monitoramento da reprodução (tempo até começar, travamentos, qualidade, erros). As sessões brutas já existem
e ficam 30 dias; histórico mais longo não pode guardar dado pessoal. Prometheus e Grafana seriam mais uma
peça para operar sem uma necessidade medida.

## Decisão

- O player (Shaka) mede e envia, no batimento (15 s) e no encerramento, um bloco `quality`: tempo até o
  primeiro quadro, travamentos (quantidade e duração, sem contar o carregamento inicial), taxa e altura da
  faixa em uso e o código do erro. Vai para colunas de `playback_sessions`; contadores só crescem, o tempo
  até começar é o primeiro informado. Nada identifica o aparelho.
- Um job do worker (`stats.rollup`, de hora em hora) recalcula **hoje e ontem** no fuso da instância —
  apaga e regrava cada dia, então é idempotente e pega sessões que cruzam a meia-noite — em:
  - `playback_daily_stats` (dia × título ou canal): reproduções, perfis distintos, segundos assistidos,
    média do tempo até começar, reproduções com travamento e com erro;
  - `daily_activity` (dia): cadastros, contas e perfis que deram play, reproduções, segundos assistidos.
    Os agregados não têm conta nem perfil e ficam **25 meses** (comparação com o mesmo mês do ano anterior).
- O painel lê os agregados (30 dias) e, para "agora", as sessões com batimento nos últimos 2 minutos. O
  monitoramento lista as sessões em andamento sem dados da conta.
- Relatórios em CSV (`reports.read`): reproduções por título ou canal no mês, pendências de licenças e
  moderação por período. Células de texto que começam com `= + - @`, tabulação ou CR ganham um apóstrofo
  (injeção de fórmula em planilhas); o arquivo leva BOM para acentos no Excel.
- Saúde das integrações: serviços internos (Meilisearch, S3, MediaMTX) são testados na hora; fontes externas
  (TMDB, Wikidata, Internet Archive) mostram a última sincronização, para não gastar a cota delas a cada
  visita; SMTP mostra a fila de e-mails. Endereços aparecem sem credenciais.

## Consequências

- Granularidade mínima de um dia nas séries; "agora" é em tempo real.
- Observabilidade de infraestrutura (OpenTelemetry, Loki) continua na Fase 8.
