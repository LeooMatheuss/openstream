# Política de segurança

## Como relatar uma vulnerabilidade

**Não abra issue pública.** Quando o repositório for público, use o recurso "Report a vulnerability"
(GitHub Security Advisories). Enquanto estiver privado, contate o mantenedor (@LeooMatheuss) diretamente.
Inclua passos para reproduzir, impacto e versão/commit afetado.

Prazos de referência: confirmação em até 3 dias úteis; avaliação inicial em até 10 dias úteis;
correção de falhas críticas priorizada sobre qualquer outro trabalho. Damos crédito a quem relatar,
se desejar.

## Escopo

Código deste repositório: API, worker, apps web e admin, pacotes e configuração de infraestrutura.
Instâncias operadas por terceiros são responsabilidade de quem as opera.

## Controles implementados (Fase 1)

| Área         | Controle                                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Senhas       | Argon2id (19 MiB, t=2, p=1), política NIST 800-63B, rehash automático                                                                                                                |
| Sessões      | Token de acesso JWT de 15 min + refresh opaco rotativo (só o hash SHA-256 é guardado); reuso de refresh encerra a sessão; revogação imediata via Valkey; limite de sessões por conta |
| Força bruta  | Limite por IP (janela fixa no Valkey) + bloqueio temporário por conta após 5 falhas; PIN de perfil com limite próprio                                                                |
| Enumeração   | Cadastro, reenvio e recuperação respondem igual para contas existentes ou não; tempo de login igualado com hash falso                                                                |
| CSRF         | Cookies `HttpOnly` + `SameSite=Lax` + verificação de `Origin` em métodos de escrita                                                                                                  |
| XSS          | React escapa a saída; e-mails com escape de HTML; tokens de e-mail no fragmento da URL (não vão a servidores nem ao `Referer`)                                                       |
| Injeção      | Kysely parametrizado; `sql.raw` bloqueado no lint; validação com lista branca (`forbidNonWhitelisted`)                                                                               |
| Autorização  | Guard global (tudo autenticado por padrão), permissões por rota, proteção do último administrador                                                                                    |
| Cabeçalhos   | Helmet na API; `X-Frame-Options`, `nosniff`, `Referrer-Policy` nos apps                                                                                                              |
| Logs         | Redação de `authorization`, `cookie`, senhas e tokens; id de requisição em todas as respostas de erro                                                                                |
| Auditoria    | Eventos de segurança e administração na mesma transação da mudança                                                                                                                   |
| Dependências | Dependabot (alertas, correções de segurança e atualizações semanais) + `pnpm audit` no CI                                                                                            |

Pendente para a Fase 8: CSP com nonce, varredura DAST (OWASP ZAP), Trivy nas imagens,
verificação de senhas vazadas (k-anonimato) e 2FA.

## Segredos

- `JWT_SECRET`: mínimo 32 caracteres aleatórios; trocar invalida todos os tokens de acesso (não as sessões).
- Credenciais de banco, SMTP e, a partir da Fase 2, de provedores externos, sempre por variável de ambiente
  ou gerenciador de segredos. Nunca no repositório.
