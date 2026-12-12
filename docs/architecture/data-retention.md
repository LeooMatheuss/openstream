# Retenção de dados

Política proposta. **Validar com assessoria jurídica antes de operar em produção.**

| Dado                                                       | Prazo                                           | Como é aplicado                                                                                                                                     |
| ---------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logs de acesso (IP, data/hora) nas sessões e auditoria     | 6 meses mínimo (Marco Civil, art. 15)           | Auditoria particionada por mês; remoção de partições antigas será automatizada na Fase 8                                                            |
| Trilha de auditoria (ações administrativas e de segurança) | 5 anos                                          | Partições mensais `audit_logs_yAAAAmMM`                                                                                                             |
| Sessões encerradas ou expiradas                            | 30 dias                                         | Worker, a cada hora                                                                                                                                 |
| Refresh tokens expirados                                   | 7 dias                                          | Worker, a cada hora                                                                                                                                 |
| Tokens de verificação e redefinição                        | 7 dias após expirar                             | Worker, a cada hora                                                                                                                                 |
| Eventos da outbox processados                              | 7 dias                                          | Worker, a cada hora; e-mails têm destinatário e links apagados logo após o envio                                                                    |
| Tarefas concluídas da fila (`jobs`)                        | 14 dias                                         | Worker, a cada hora                                                                                                                                 |
| Execuções de sincronização (`sync_runs`)                   | 90 dias                                         | Worker, a cada hora                                                                                                                                 |
| Conta excluída pelo titular                                | Imediato                                        | Perfis, dispositivos, sessões, tokens e funções são apagados; e-mail e nome anonimizados. A linha permanece só como referência anônima da auditoria |
| Histórico de busca (Fase 4)                                | 12 meses                                        | —                                                                                                                                                   |
| Histórico de reprodução (Fase 4)                           | Enquanto a conta existir; apagável pelo titular | —                                                                                                                                                   |
| Documentos de licença e moderação (Fases 3 e 6)            | 5 anos                                          | —                                                                                                                                                   |

## Backup

- PostgreSQL: pgBackRest com backup completo semanal, diferencial diário e WAL contínuo (recuperação a qualquer ponto no tempo) em bucket de outro provedor. Teste de restauração mensal automatizado (Fase 8).
- Mídia (Fase 3): masters e documentos com versionamento e replicação; rendições não entram no backup (podem ser regeneradas).
