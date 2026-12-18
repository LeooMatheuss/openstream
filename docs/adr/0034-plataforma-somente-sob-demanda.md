# ADR 0034 — Plataforma somente sob demanda (remoção da TV ao vivo)

- Estado: aceito (2026-12-13)
- Substitui: [ADR 0020](0020-canais-ao-vivo-com-mediamtx.md), [ADR 0021](0021-guia-de-programacao-xmltv.md)
  e [ADR 0022](0022-protecao-ssrf.md)

## Contexto

O novo escopo do produto ([plano sob demanda](../architecture/plano-sob-demanda.md), decisão D1) é uma
plataforma de filmes, séries e animes sob demanda. Ele proíbe televisão ao vivo, IPTV, guia de programação
(EPG) e recursos de rede local. A Fase 5 tinha trazido canais ao vivo com MediaMTX (ADR 0020), guia XMLTV
(ADR 0021) e, para buscar fontes e guias informados no painel, a proteção contra SSRF (ADR 0022).

Manter o código desligado por configuração deixaria uma superfície de ataque (gancho de autorização,
portas SRT/RTMP abertas, busca de endereços externos) e custo de manutenção sem uso. Esconder as telas
também não basta: o modelo de dados continuaria aceitando licenças, sessões e denúncias de canais.

## Decisão

Remover a TV ao vivo por completo, em todas as camadas:

- **Banco** (migration `0009_remove_live`): apaga sessões, licenças (com documentos), denúncias,
  estatísticas diárias e marcas de demonstração ligadas a canais e as tarefas `live.*`; remove as tabelas
  `live_channels`, `live_health_checks`, `channel_programs` e `profile_favorite_channels`, os tipos
  `live_*` e as permissões `live.read`/`live.manage`. Licenças, sessões de reprodução e denúncias voltam a
  ter `title_id` obrigatório (e `media_asset_id` nas sessões), sem `channel_id`. A ação de moderação
  `channel_suspended` deixa de existir. O `down` recria a estrutura (não os dados).
- **API**: saem `/v1/live/*`, `/v1/admin/live/*`, `/v1/me/favorite-channels/*`,
  `/v1/playback/sessions/live`, `/v1/live-stream/*` e o gancho `/v1/internal/mediamtx/auth`. As respostas que diziam "título ou canal" passam a trazer só o
  título: `title` em vez de `subject`/`channel` nas licenças, pendências, denúncias e monitoramento;
  `streamsNow` vira um número; `topChannels`, `channelsAttention` e `liveNow` saem. O relatório de
  reproduções deixa de ter o parâmetro `kind`.
- **Worker**: sem sincronização com o MediaMTX, leitura de saúde e importação de guias.
- **Site e painel**: saem as páginas "Ao vivo", a grade, os favoritos de canal, a fileira "Ao vivo agora", o
  modo ao vivo do player e o cadastro de canais.
- **Infraestrutura**: sai o MediaMTX do Compose de desenvolvimento, do de produção (com as portas 8890/udp e 1935) e dos testes de integração; saem as variáveis `MEDIAMTX_*`, `LIVE_INGEST_*` e
  `OUTBOUND_ALLOW_PRIVATE` e a dependência `fast-xml-parser`.
- **Proteção contra SSRF**: `safe-fetch` existia só para fontes e guias informados no painel. Sem eles, a
  plataforma volta a buscar apenas endereços fixos de fontes conhecidas (TMDB, Wikidata, Internet
  Archive), e o módulo sai. Se uma fase futura voltar a buscar endereços informados por pessoas, a
  proteção volta com ela.
- **Demonstração**: sem "Canal Demonstração" e sem `pnpm demo:live`.
- **Nome**: a plataforma continua "Open Stream" (decisão D2).

## Alternativas

- **Desligar por configuração**: menos trabalho agora, mas mantém código, dependências e colunas que o
  escopo proíbe, e cada mudança em licenças, reprodução e moderação continuaria tratando dois casos.
- **Manter só os dados (tabelas) e tirar as telas**: deixaria regras do banco (`num_nonnulls(title_id,
channel_id) = 1`) sem uso e licenças de canais que ninguém consegue ver.

## Consequências

- Instalações que tinham canais perdem esses dados ao aplicar a migration 0009 (o `down` não os traz de
  volta); antes de atualizar, quem precisar guarda um backup (ADR 0031). Logotipos de canais no S3
  (prefixo `channels/`) não são apagados pela migration.
- Clientes da API que usavam `subject`, `channel`, `streamsNow.titles` ou o relatório com `kind`
  precisam do novo formato; o cliente TypeScript (`@openstream/api-client`) já foi gerado de novo.
- A regra de versionamento da API (mudança incompatível exige `/v2`) vale a partir da primeira versão
  publicada. Ainda não há versão publicada nem cliente fora deste repositório, então a mudança fica no
  `/v1`.
- O modelo de licenças, reprodução e moderação fica mais simples: sempre um título.
- `playback_daily_stats.subject_kind` continua existindo, aceitando só `title`, para não reescrever a
  tabela de agregados.
