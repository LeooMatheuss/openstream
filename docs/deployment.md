# Produção: instalação, atualização, backup e operação

Guia para operar uma instância do Open Stream num único servidor com Docker Compose (ADR 0027). Tudo
fica em [`infra/production`](../infra/production): `docker-compose.yml`, `Caddyfile`, `.env.example`,
`backup.sh` e `restore.sh`.

> Antes de abrir ao público, revise as políticas (termos, privacidade e cookies) com assessoria jurídica
> e confira os dados do operador no `.env`: eles aparecem nas páginas `/termos`, `/privacidade` e
> `/cookies` do site.

## Requisitos

- Servidor Linux com Docker e Compose v2, 4 vCPU e 8 GB de RAM para começar (a conversão de vídeo usa
  toda a CPU disponível enquanto roda). Disco: o banco é pequeno; reserve espaço para a área de trabalho
  do FFmpeg (o vídeo original mais as versões convertidas do maior título).
- Três nomes no DNS apontando para o servidor: `DOMÍNIO`, `api.DOMÍNIO` e `admin.DOMÍNIO`.
- Portas abertas: 80 e 443/tcp, 443/udp (HTTP/3).
- Um S3 para a mídia (recomendado: gerenciado, com versionamento) e outro bucket, **em outro provedor**,
  para o backup.
- SMTP transacional com SPF, DKIM e DMARC configurados para o domínio do remetente.

## Instalação

```bash
git clone https://github.com/LeooMatheuss/openstream.git /srv/openstream
cd /srv/openstream/infra/production
cp .env.example .env
chmod 600 .env
openssl rand -base64 48        # gere um valor para cada segredo do .env
```

Preencha o `.env`: domínio, e-mail do Let's Encrypt, dados do operador e do encarregado (DPO), segredos,
SMTP, S3 e o bucket de backup. Depois:

```bash
docker compose up -d --build --wait
```

O serviço `migrate` aplica as migrations antes de a API e o worker subirem. O Caddy obtém os certificados
na primeira requisição a cada nome. Confira:

```bash
docker compose ps                                   # todos "healthy" (o migrate termina com "Exited (0)")
curl -fsS https://api.DOMÍNIO/health/ready
```

Crie a conta de administrador pelo site (cadastro e confirmação por e-mail) e dê a função:

```bash
docker compose run --rm --no-deps api node dist/cli.js grant-role voce@exemplo.org admin
```

### S3 no próprio servidor (opcional)

Sem um S3 gerenciado, o perfil `s3-local` sobe o SeaweedFS:

```bash
cp seaweedfs-s3.json.example seaweedfs-s3.json      # troque a chave e o segredo
# no .env: S3_ENDPOINT=http://seaweedfs:8333 e as mesmas chaves
docker compose --profile s3-local up -d --build --wait
```

Nesse caso o backup fora do servidor (abaixo) deixa de ser recomendado e passa a ser obrigatório.

## Atualização

```bash
cd /srv/openstream
git fetch --tags && git checkout <versão>
cd infra/production
./backup.sh                                          # cópia do banco antes das migrations
docker compose up -d --build --wait
```

As migrations são reversíveis (`node dist/cli.js migrate:down` desfaz a última). Para voltar de versão,
desfaça as migrations novas **com a versão nova ainda em uso** e só então faça o checkout da anterior.
Se algo der errado no meio, restaure a cópia feita antes da atualização (abaixo).

Versões que acrescentam campos ao índice de busca pedem uma reindexação depois de subir (a Fase 13 é uma
delas: filtros por país, idioma e "mais recentes"):
`docker compose run --rm --no-deps api node dist/cli.js search:reindex`.

A Fase 10 tira a TV ao vivo ([ADR 0034](adr/0034-plataforma-somente-sob-demanda.md)): a migration
`0009_remove_live` apaga canais, guias e as licenças, sessões e denúncias deles, e desfazê-la não os traz
de volta — o backup antes de atualizar é a única cópia. Depois de atualizar, `MEDIAMTX_SECRET` pode sair do
`.env`, as portas 8890/udp e 1935 podem ser fechadas e o contêiner antigo do MediaMTX é removido com
`docker compose up -d --remove-orphans`.

## Backup e restauração (ADR 0031)

`backup.sh` faz uma cópia do PostgreSQL (`pg_dump`, conferida com `pg_restore --list`) em
`infra/production/backups/postgres`, apaga as cópias locais mais antigas que `BACKUP_KEEP_DAYS` e, com
`BACKUP_S3_BUCKET` preenchido, envia o banco e **todo o bucket de mídia** para o bucket de backup com o
rclone. Arquivos apagados ou trocados na mídia ficam em `removidos/<data>/` no bucket de backup: configure
nele uma regra de ciclo de vida que apague `removidos/` depois de 30 dias, para que documentos expurgados
pela retenção (docs/architecture/data-retention.md) não fiquem para sempre.

Agende no cron do servidor (usuário com acesso ao Docker):

```cron
15 3 * * *  cd /srv/openstream/infra/production && ./backup.sh >> backups/backup.log 2>&1
30 4 1 * *  cd /srv/openstream/infra/production && ./restore.sh verificar >> backups/backup.log 2>&1
```

A segunda linha é o **teste de restauração mensal**: restaura a cópia mais recente num banco temporário,
confere migrations e tabelas e apaga o banco temporário. Acompanhe o `backup.log` (ou envie-o ao seu
monitoramento): uma linha "Restauração verificada" por mês.

Restaurar de verdade:

```bash
./restore.sh banco backups/postgres/openstream-<data>.dump   # pede confirmação
./restore.sh midia                                           # copia a mídia de volta do bucket de backup
```

`restore.sh banco` para a API e o worker, guarda o banco atual como `openstream_anterior_<data>`
(apague-o depois de conferir), restaura, sobe a instância (o `migrate` aplica migrations mais novas que
a cópia) e reconstrói o índice de busca. Para baixar uma cópia do bucket de backup para este servidor:

```bash
docker compose --profile backup run --rm --no-deps rclone copy backup:<bucket>/postgres/openstream-<data>.dump /backups/postgres
```

Valkey (sessões em cache, limites de taxa) e Meilisearch (índice reconstruível) não entram no backup.

## Observabilidade (ADR 0029)

API e worker exportam rastros, métricas e logs por OpenTelemetry quando `OTEL_EXPORTER_OTLP_ENDPOINT`
está preenchido. Para usar a pilha incluída (Grafana com Loki, Tempo e Prometheus):

```bash
# no .env: OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-lgtm:4318 e GRAFANA_ADMIN_PASSWORD
docker compose --profile observability up -d --wait
ssh -L 53000:127.0.0.1:53000 usuario@servidor        # Grafana em http://localhost:53000
```

O Grafana não é publicado na internet. Também é possível apontar o endpoint para qualquer coletor OTLP
(Grafana Cloud, SigNoz, um OpenTelemetry Collector próprio). Sem endpoint, os logs continuam em JSON na
saída padrão (`docker compose logs -f api worker`). Tokens de reprodução, segredos em parâmetros
e valores de consultas SQL nunca são exportados.

## Segurança (ADR 0028)

- HTTPS obrigatório com HSTS de um ano (`includeSubDomains`), aplicado pelo Caddy. Só o Caddy fica
  exposto; banco, Valkey, Meilisearch e S3 local ficam na rede interna do Compose.
- Site e painel usam CSP com nonce por requisição; o painel não é indexado por buscadores.
- `SWAGGER_ENABLED=false` em produção. `TRUST_PROXY=1` já vem definido (só o Caddy fica na frente).
- Mantenha o sistema e o Docker atualizados e as imagens na versão mais recente do Open Stream: o CI roda
  auditoria de dependências e um scan DAST (OWASP ZAP) a cada mudança.

## Problemas comuns

| Sintoma                                             | Verifique                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------ |
| Certificado não emitido                             | DNS dos três nomes e portas 80/443 abertas; `docker compose logs caddy`  |
| Login funciona no site mas o painel volta à entrada | `COOKIE_DOMAIN=.DOMÍNIO` (já vem no compose) e acesso por HTTPS          |
| E-mails não chegam                                  | `SMTP_URL`, SPF/DKIM do remetente; `docker compose logs worker` (outbox) |
| Vídeos ficam "processando"                          | Espaço no volume `media-work` e logs do worker                           |
| Busca vazia depois de restaurar                     | `docker compose run --rm --no-deps api node dist/cli.js search:reindex`  |
