# Retenção de dados

Política proposta. **Validar com assessoria jurídica antes de operar em produção.**

| Dado                                                       | Prazo                                 | Como é aplicado                                                                                                                                     |
| ---------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logs de acesso (IP, data/hora) nas sessões e auditoria     | 6 meses mínimo (Marco Civil, art. 15) | Auditoria particionada por mês; remoção de partições antigas será automatizada na Fase 8                                                            |
| Trilha de auditoria (ações administrativas e de segurança) | 5 anos                                | Partições mensais `audit_logs_yAAAAmMM`                                                                                                             |
| Sessões encerradas ou expiradas                            | 30 dias                               | Worker, a cada hora                                                                                                                                 |
| Refresh tokens expirados                                   | 7 dias                                | Worker, a cada hora                                                                                                                                 |
| Tokens de verificação e redefinição                        | 7 dias após expirar                   | Worker, a cada hora                                                                                                                                 |
| Eventos da outbox processados                              | 7 dias                                | Worker, a cada hora; e-mails têm destinatário e links apagados logo após o envio                                                                    |
| Tarefas concluídas da fila (`jobs`)                        | 14 dias                               | Worker, a cada hora                                                                                                                                 |
| Execuções de sincronização (`sync_runs`)                   | 90 dias                               | Worker, a cada hora                                                                                                                                 |
| Conta excluída pelo titular                                | Imediato                              | Perfis, dispositivos, sessões, tokens e funções são apagados; e-mail e nome anonimizados. A linha permanece só como referência anônima da auditoria |
| Sessões de reprodução (conta, perfil, vídeo, posição)      | 30 dias após encerrar                 | Worker, a cada hora; sem batimento por 5 min a sessão é encerrada                                                                                   |
| Progresso de reprodução por perfil                         | Enquanto o perfil existir             | Apagado junto com o perfil ou a conta                                                                                                               |
| Envios de vídeo abandonados                                | 2 dias                                | Worker: partes descartadas no S3 e envio marcado como falho                                                                                         |
| Buscas recentes por perfil                                 | 12 meses (e só as 20 mais recentes)   | Worker, a cada hora; apagáveis uma a uma ou todas pelo titular                                                                                      |
| Histórico de reprodução, lista e avaliações por perfil     | Enquanto o perfil existir             | Apagados com o perfil ou a conta; o histórico é apagável item a item ou por inteiro                                                                 |
| Leituras de saúde dos canais ao vivo                       | 30 dias                               | Worker, a cada hora                                                                                                                                 |
| Programação dos canais (guia XMLTV)                        | 7 dias após o fim do programa         | Worker, a cada hora; cada importação substitui a programação futura                                                                                 |
| Canais favoritos por perfil                                | Enquanto o perfil existir             | Apagados com o perfil ou a conta                                                                                                                    |
| Documentos de licença e moderação (Fases 3 e 6)            | 5 anos                                | Mantidos enquanto a licença existir; expurgo automático na Fase 6                                                                                   |

## Backup

- PostgreSQL: pgBackRest com backup completo semanal, diferencial diário e WAL contínuo (recuperação a qualquer ponto no tempo) em bucket de outro provedor. Teste de restauração mensal automatizado (Fase 8).
- Mídia (Fase 3): masters e documentos com versionamento e replicação; rendições não entram no backup (podem ser regeneradas).
