# Retenção de dados

Política proposta. **Validar com assessoria jurídica antes de operar em produção.**

| Dado                                                         | Prazo                                                    | Como é aplicado                                                                                                                                     |
| ------------------------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logs de acesso (IP, data/hora) nas sessões e auditoria       | 6 meses mínimo (Marco Civil, art. 15)                    | Auditoria particionada por mês; remoção de partições antigas será automatizada na Fase 8                                                            |
| Trilha de auditoria (ações administrativas e de segurança)   | 5 anos                                                   | Partições mensais `audit_logs_yAAAAmMM`                                                                                                             |
| Sessões encerradas ou expiradas                              | 30 dias                                                  | Worker, a cada hora                                                                                                                                 |
| Refresh tokens expirados                                     | 7 dias                                                   | Worker, a cada hora                                                                                                                                 |
| Tokens de verificação e redefinição                          | 7 dias após expirar                                      | Worker, a cada hora                                                                                                                                 |
| Eventos da outbox processados                                | 7 dias                                                   | Worker, a cada hora; e-mails têm destinatário e links apagados logo após o envio                                                                    |
| Tarefas concluídas da fila (`jobs`)                          | 14 dias                                                  | Worker, a cada hora                                                                                                                                 |
| Execuções de sincronização (`sync_runs`)                     | 90 dias                                                  | Worker, a cada hora                                                                                                                                 |
| Conta excluída pelo titular                                  | Imediato                                                 | Perfis, dispositivos, sessões, tokens e funções são apagados; e-mail e nome anonimizados. A linha permanece só como referência anônima da auditoria |
| Sessões de reprodução (conta, perfil, vídeo, posição)        | 30 dias após encerrar                                    | Worker, a cada hora; sem batimento por 5 min a sessão é encerrada                                                                                   |
| Progresso de reprodução por perfil                           | Enquanto o perfil existir                                | Apagado junto com o perfil ou a conta                                                                                                               |
| Envios de vídeo abandonados                                  | 2 dias                                                   | Worker: partes descartadas no S3 e envio marcado como falho                                                                                         |
| Vídeo substituído por outro (original e versões convertidas) | Até a última sessão aberta nele terminar, no máximo 24 h | Worker, a cada hora; quem já assistia continua até o fim, e novas reproduções usam o vídeo novo                                                     |
| Buscas recentes por perfil                                   | 12 meses (e só as 20 mais recentes)                      | Worker, a cada hora; apagáveis uma a uma ou todas pelo titular                                                                                      |
| Histórico de reprodução, lista e avaliações por perfil       | Enquanto o perfil existir                                | Apagados com o perfil ou a conta; o histórico é apagável item a item ou por inteiro                                                                 |
| Leituras de saúde dos canais ao vivo                         | 30 dias                                                  | Worker, a cada hora                                                                                                                                 |
| Programação dos canais (guia XMLTV)                          | 7 dias após o fim do programa                            | Worker, a cada hora; cada importação substitui a programação futura                                                                                 |
| Canais favoritos por perfil                                  | Enquanto o perfil existir                                | Apagados com o perfil ou a conta                                                                                                                    |
| Documentos de licença                                        | 5 anos após a licença deixar de valer                    | Worker, a cada hora: arquivo e registro do documento apagados; a licença fica com a data do expurgo                                                 |
| Pedidos de retirada não confirmados por e-mail               | 7 dias                                                   | Worker, a cada hora                                                                                                                                 |
| Denúncias e pedidos de retirada resolvidos (com histórico)   | 5 anos                                                   | Worker, a cada hora                                                                                                                                 |
| Qualidade da reprodução por sessão                           | 30 dias (junto com a sessão)                             | Colunas da sessão de reprodução                                                                                                                     |
| Totais diários de reprodução e atividade (sem dado pessoal)  | 25 meses                                                 | Job `stats.rollup`, a cada hora                                                                                                                     |

## Backup

- PostgreSQL: cópia diária com `pg_dump` (formato custom, conferida), mantida por `BACKUP_KEEP_DAYS`
  (padrão 14 dias) no servidor e no bucket de backup em outro provedor. Teste de restauração mensal num
  banco temporário (`restore.sh verificar`). Guia: [Produção](../deployment.md); decisão: ADR 0031.
- Mídia: o bucket inteiro (originais, documentos de licença, logos, legendas e versões convertidas) é
  sincronizado diariamente com o bucket de backup. Arquivos apagados ou trocados vão para `removidos/` e
  saem por regra de ciclo de vida do bucket em 30 dias, para o backup não prolongar a retenção acima.
- Valkey e Meilisearch não entram no backup (cache e índice reconstruível).
