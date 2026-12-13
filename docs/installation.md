# Instalação

## Requisitos

- Node.js 22.12+ (`.nvmrc`), pnpm 9 (`corepack enable`)
- Docker com Compose v2
- FFmpeg com `ffprobe` no `PATH` do worker (testado com 8.0) (ex.: `sudo apt install ffmpeg`)
- Portas livres: 55432 (PostgreSQL), 56379 (Valkey), 57700 (Meilisearch), 58333 (SeaweedFS S3), 1025/8025 (Mailpit),
  59997/58888 (API e HLS do MediaMTX, só em 127.0.0.1), 58890/udp (SRT) e 51935 (RTMP), 4000, 4100, 3000, 3001

## Passo a passo

```bash
pnpm install
pnpm infra:up                                   # PostgreSQL 18, Valkey 8, Meilisearch, SeaweedFS, MediaMTX, Mailpit
cp apps/server/.env.example apps/server/.env    # edite JWT_SECRET e PLAYBACK_SIGNING_SECRET
cp apps/web/.env.example apps/web/.env.local
cp apps/admin/.env.example apps/admin/.env.local
pnpm build
pnpm db:migrate
```

Suba API, worker, web e admin (veja o README). Verifique:

```bash
curl http://localhost:4000/health/ready       # status da API, banco e Valkey
curl http://127.0.0.1:4100/health/live        # worker
```

## Variáveis do servidor

| Variável                                                           | Obrigatória | Descrição                                                  |
| ------------------------------------------------------------------ | ----------- | ---------------------------------------------------------- |
| `DATABASE_URL`                                                     | sim         | Conexão PostgreSQL 18                                      |
| `VALKEY_URL`                                                       | sim         | Valkey ou Redis compatível                                 |
| `JWT_SECRET`                                                       | sim         | ≥ 32 caracteres aleatórios                                 |
| `API_PUBLIC_URL`, `WEB_PUBLIC_URL`                                 | sim         | Usadas em links de e-mail e na checagem de origem          |
| `CORS_ORIGINS`                                                     | sim         | Origens dos apps web/admin, separadas por vírgula          |
| `SMTP_URL`, `MAIL_FROM`                                            | sim         | Envio de e-mails                                           |
| `COOKIE_DOMAIN`                                                    | produção    | Ex.: `.exemplo.org` para web e API em subdomínios          |
| `TRUST_PROXY`                                                      | produção    | Quantos proxies reversos confiáveis há à frente da API     |
| `SWAGGER_ENABLED`                                                  | não         | Publica `/docs`                                            |
| `LOG_LEVEL`, `API_PORT`, `WORKER_HEALTH_PORT`, `DATABASE_POOL_MAX` | não         | Ajustes                                                    |
| `SEARCH_URL`, `SEARCH_API_KEY`                                     | sim         | Meilisearch (chave mestra ≥ 16 caracteres)                 |
| `TMDB_API_TOKEN`                                                   | não         | Token de leitura do TMDB; vazio desliga o TMDB             |
| `CATALOG_REGION`, `CATALOG_LANGUAGE`                               | não         | Padrão `BR` e `pt-BR`                                      |
| `CATALOG_TMDB_LIST_PAGES`, `CATALOG_IA_MAX_ITEMS`                  | não         | Volume de cada sincronização                               |
| `CATALOG_USER_AGENT`                                               | não         | Identificação nas chamadas às fontes                       |
| `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`          | sim         | Armazenamento S3 compatível (segredo ≥ 16 caracteres)      |
| `S3_BUCKET`, `S3_REGION`, `S3_FORCE_PATH_STYLE`                    | não         | Padrão `openstream`, `us-east-1`, `true`                   |
| `PLAYBACK_SIGNING_SECRET`                                          | sim         | ≥ 32 caracteres aleatórios, diferente do `JWT_SECRET`      |
| `PLAYBACK_TOKEN_TTL_SECONDS`                                       | não         | Validade dos tokens de vídeo (60–3600, padrão 600)         |
| `FFMPEG_PATH`, `FFPROBE_PATH`, `MEDIA_X264_PRESET`                 | não         | Binários e preset do x264 (padrão `veryfast`)              |
| `MEDIA_WORK_DIR`, `MEDIA_MAX_BYTES`                                | não         | Pasta temporária do worker e tamanho máximo (20 GiB)       |
| `APP_TIME_ZONE`                                                    | não         | Fuso das vigências de licença (padrão `America/Sao_Paulo`) |
| `MEDIAMTX_API_URL`, `MEDIAMTX_HLS_URL`                             | não         | API de controle e HLS do MediaMTX (rede interna)           |
| `MEDIAMTX_SECRET`                                                  | sim         | ≥ 24 caracteres; o mesmo no Compose (gancho e leitura)     |
| `LIVE_INGEST_SRT_URL`, `LIVE_INGEST_RTMP_URL`                      | não         | Endereços públicos de envio mostrados aos parceiros        |
| `OUTBOUND_ALLOW_PRIVATE`                                           | não         | Só desenvolvimento: aceita endereços internos (SSRF)       |

O processo recusa iniciar se alguma variável for inválida e informa qual.

## Catálogo

1. Crie uma conta em themoviedb.org, peça acesso à API (uso não comercial) e copie o **API Read Access
   Token**. Coloque-o em `TMDB_API_TOKEN` no `apps/server/.env` (nunca no código nem no repositório).
2. Reinicie API e worker. O worker agenda as sincronizações; para começar já, use o painel
   (Sincronização → Executar agora) ou importe títulos pontuais:

```bash
pnpm --dir apps/server cli catalog:import movie/653 tv/1399
pnpm --dir apps/server cli search:reindex     # recria o índice de busca a partir do banco
```

O uso comercial do TMDB exige licença própria ([ADR 0013](adr/0013-fontes-externas-atribuicao-e-termos.md)).
Em produção, troque `MEILI_MASTER_KEY`/`SEARCH_API_KEY` por um valor aleatório.

## Vídeo

O SeaweedFS do Compose usa credenciais de desenvolvimento (`infra/compose/seaweedfs/s3.json`); em produção,
use um S3 com credenciais próprias e bucket privado. O worker precisa de espaço temporário para o original e
o pacote gerado durante a conversão (`MEDIA_WORK_DIR`, padrão: pasta temporária do sistema). Para testar com um filme real, escolha uma obra de domínio público,
cadastre e aprove a licença e envie o arquivo pelo painel ([manual](admin-manual.md#licenças)).

## Ao vivo

O MediaMTX do Compose chama a API em `host.docker.internal:4000` para autorizar cada envio e leitura
(`infra/compose/mediamtx/mediamtx.yml`). Troque `MEDIAMTX_SECRET` no `.env` **e** no ambiente do Compose; depois
de mudar variáveis do MediaMTX, recrie o contêiner (`docker compose up -d mediamtx`: `restart` não relê o
ambiente). Para testar sem um parceiro, gere a chave no painel e envie um sinal sintético:

```bash
ffmpeg -re -f lavfi -i testsrc2=size=1280x720:rate=30 -f lavfi -i sine=frequency=440 \
  -c:v libx264 -preset veryfast -tune zerolatency -g 60 -pix_fmt yuv420p -c:a aac -f mpegts \
  'srt://localhost:58890?streamid=publish:ch-<id>:openstream:<chave>&pkt_size=1316'
```

## Produção (antes da Fase 8)

Ainda não há imagens Docker oficiais. Requisitos mínimos ao operar: HTTPS (cookies `Secure` em `NODE_ENV=production`),
`TRUST_PROXY` correto, `SWAGGER_ENABLED=false`, backups do PostgreSQL e SMTP real com SPF/DKIM.
