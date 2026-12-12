# ADR 0014 — Armazenamento de objetos S3 (SeaweedFS no desenvolvimento)

- Estado: aceito (2026-12-12)

## Contexto

A Fase 3 guarda arquivos grandes: originais de vídeo (até 20 GiB por padrão), pacotes CMAF, pôsteres,
legendas e documentos de licença. O banco não é lugar para eles, e o disco local do servidor impede ter
mais de uma instância de API ou de worker.

## Decisão

- Toda a plataforma fala **S3** (`@aws-sdk/client-s3`), com endpoint configurável: qualquer serviço
  compatível serve em produção (AWS S3, Cloudflare R2, Backblaze B2, MinIO, SeaweedFS…).
- No desenvolvimento e nos testes, **SeaweedFS** (Apache 2.0) no Compose e nos Testcontainers. O MinIO
  comunitário deixou de publicar imagens e binários, o que o tornou uma escolha frágil para um projeto aberto.
- Checksums opcionais do SDK ficam em `WHEN_REQUIRED`: nem todo S3 compatível aceita CRC32.
- Prefixos: `masters/{uuid}/` (original), `packages/{assetId}/` (manifestos, segmentos, pôster, legendas),
  `licenses/{licenseId}/` (documentos). O bucket é privado; nada é servido direto do S3.
- Envio do original em partes pela API (multipart do S3, 16 MiB por parte, cada parte conferida). A API
  lê o corpo só depois da autenticação e com limite de tamanho; não há leitor de corpo binário global.
- A API e o worker criam o bucket na inicialização, se faltar. Sem S3, o catálogo continua funcionando, e
  `/health/ready` não depende dele.

## Consequências

Trocar de provedor é configuração (`S3_*`). Entregar segmentos pela API custa CPU e banda do servidor;
uma CDN com URLs assinadas pode assumir essa entrega quando houver medição que justifique
([ADR 0017](0017-sessoes-de-reproducao-e-tokens.md)).
