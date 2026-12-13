# ADR 0031 — Backup e restauração

- Estado: aceito (2026-12-13)
- Substitui o plano de backup com pgBackRest descrito em docs/architecture/data-retention.md.

## Contexto

O plano inicial previa pgBackRest com WAL contínuo. Com a implantação num servidor com Compose
(ADR 0027), isso exigiria imagem própria do PostgreSQL, arquivamento de WAL e um repositório dedicado,
operação desproporcional para o porte típico de uma instância. A mídia não pode ser regenerada: não há
comando para refazer as versões convertidas sem o envio original, e documentos de licença são únicos.

## Decisão

- **`backup.sh`** (diário, pelo cron): `pg_dump` em formato custom, conferido com `pg_restore --list`
  antes de ser aceito, com retenção local de `BACKUP_KEEP_DAYS` (14 dias). Com `BACKUP_S3_*`, o **rclone**
  (imagem oficial, perfil `backup` do Compose) envia as cópias do banco e **sincroniza o bucket de mídia
  inteiro** para um bucket em outro provedor. Arquivos apagados ou trocados vão para `removidos/<data>/`,
  expirados por regra de ciclo de vida do bucket (30 dias), para o backup não estender a retenção.
- **`restore.sh`**: `verificar` restaura num banco temporário e confere migrations e tabelas (teste
  mensal pelo cron); `banco` troca o banco da instância guardando o anterior renomeado e volta a ele se a
  restauração falhar, depois sobe a instância (o `migrate` aplica migrations mais novas) e reindexa a
  busca; `midia` copia a mídia de volta sem apagar nada no destino.
- Valkey e Meilisearch ficam fora (cache e índice reconstruível).

## Alternativas

- **pgBackRest / WAL-G com recuperação a um ponto no tempo**: perda de no máximo segundos, mas com
  operação mais complexa. Continua sendo o caminho para instâncias maiores, com PostgreSQL gerenciado.
- **Backup só das mídias originais**: menor, mas a restauração deixaria títulos sem versões para assistir.
- **Snapshot de volumes do Docker**: depende do provedor e não é consistente com o banco em uso.

## Consequências

Perda máxima de um dia de dados do banco (RPO 24 h). Espaço de backup próximo ao do bucket de mídia.
A restauração do banco foi testada de ponta a ponta na pilha de produção (backup, verificação, troca do
banco com subida da instância e reindexação, cópia da mídia de volta).
