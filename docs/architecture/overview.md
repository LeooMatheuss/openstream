# Arquitetura do Open Stream

## Objetivo

Plataforma open source de streaming com dois modos:

1. **Catálogo unificado**: descoberta de conteúdos de vários serviços, com direcionamento ao provedor original.
2. **Streaming próprio**: reprodução de conteúdos cuja hospedagem e distribuição estejam autorizadas
   e registradas no módulo de licenciamento.

## Princípios de conteúdo

- Nenhuma reprodução própria sem licença válida (estado aprovado, vigência, território e permissões).
- Sem extração de vídeos de serviços pagos, sem contorno de DRM, sem listas IPTV não autorizadas.
- APIs de metadados (TMDB, Wikidata) **não** dão acesso a vídeos. O YouTube só entra como player oficial embutido.
- "Domínio público" é avaliado por país; etiquetas do Internet Archive são revisadas por uma pessoa.

## Visão geral

```
 Web (Next.js)   Admin (Next.js)   Android/TV/RN (futuro)
        └──────────────┬──────────────┘
                REST /v1 (OpenAPI) ← mesmo contrato para todos os clientes
                       │
             ┌──── apps/server (NestJS) ─────────────────────────┐
             │  entrada "api"          entrada "worker"           │
             │  identity · audit · platform        (Fase 1)       │
             │  catalog · providers · search       (Fase 2)       │
             │  licensing · media · playback       (Fase 3)       │
             │  experience                         (Fase 4)       │
             │  moderation · stats · reports       (Fase 6)       │
             └──┬──────────┬───────────┬───────────┬─────────────┘
           PostgreSQL   Valkey     Meilisearch   Armazenamento S3 ← FFmpeg (CMAF DASH/HLS)
                                    (Fase 2)        (Fase 3)
```

**Monólito modular** ([ADR 0001](../adr/0001-monolito-modular.md)): um código, dois processos
(API e worker) que escalam separadamente. Cada módulo de domínio tem
`domain/` (regras puras), `application/` (casos de uso), `http/` (controllers e DTOs)
e se comunica com os outros pelos serviços exportados ou por eventos na outbox.

## Módulos da Fase 1

| Módulo                     | Responsabilidade                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `platform/config`          | Variáveis de ambiente validadas com zod (o processo não sobe com configuração inválida)              |
| `platform/database`        | Kysely, tipos das tabelas, migrations reversíveis                                                    |
| `platform/http`            | Erros problem+json, validação, verificação de origem (CSRF), metadados da requisição                 |
| `platform/rate-limit`      | Limite por IP em janela fixa no Valkey                                                               |
| `platform/outbox` + `mail` | Outbox transacional e envio de e-mails pelo worker                                                   |
| `platform/settings`        | Configurações do sistema tipadas e auditadas                                                         |
| `modules/audit`            | Trilha de auditoria particionada por mês                                                             |
| `modules/identity`         | Contas, verificação de e-mail, login, sessões, dispositivos, perfis, RBAC, administração de usuários |

## Fluxos principais

### Cadastro e verificação

1. `POST /v1/auth/register` cria usuário, função `viewer`, perfil padrão e token de verificação, **na mesma transação** que grava o e-mail na outbox.
2. O worker envia o e-mail. O link leva o token no fragmento (`#token=`), que não é enviado a servidores.
3. `POST /v1/auth/verify-email` consome o token (uso único, 24 h).

Se o e-mail já existe, a resposta é idêntica e o titular recebe um aviso (evita enumeração de contas).

### Login e sessão

1. `POST /v1/auth/login` verifica o bloqueio por conta, a senha (Argon2id), o status e a verificação.
2. Cria dispositivo e sessão; se exceder o limite, encerra a sessão mais antiga.
3. Emite o token de acesso (JWT, 15 min) e o refresh token opaco (30 dias, rotativo; sessão máx. 90 dias).
   Navegadores recebem cookies `HttpOnly`; apps nativos pedem `delivery: "body"` e usam `Authorization: Bearer`.
4. `POST /v1/auth/refresh` troca o refresh token. **Reuso** de um token já trocado encerra a sessão inteira.
5. Revogar uma sessão publica o id no Valkey por 15 min: tokens de acesso ainda válidos são recusados na hora.

### Perfis

Até N perfis por conta (configurável, padrão 5). Perfil infantil exige classificação indicativa máxima
(ClassInd). PIN opcional (Argon2id) com limite de tentativas.

## Roadmap

| Fase                            | Escopo                                                                                                                                                                                                                                                                                                                                 | Estado        |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1. Fundação                     | Monorepo, infraestrutura local, banco, identidade, perfis, RBAC, auditoria, admin de usuários, CI, docs                                                                                                                                                                                                                                | **Concluída** |
| 2. Catálogo                     | Títulos, temporadas, episódios, pessoas; TMDB, Wikidata, Internet Archive; deduplicação; Meilisearch; páginas de catálogo                                                                                                                                                                                                              | **Concluída** |
| 3. Reprodução + licenças        | Registro de licenças e checagem antes de reproduzir; ingestão; FFmpeg (CMAF HLS/DASH, [ADR 0016](../adr/0016-pipeline-de-midia.md)); player Shaka; progresso                                                                                                                                                                           | **Concluída** |
| 4. Experiência                  | Listas, histórico, avaliações, continuar assistindo, recomendações ([ADR 0018](../adr/0018-recomendacoes-por-conteudo.md)), home personalizada, i18n                                                                                                                                                                                   | **Concluída** |
| 5. Ao vivo                      | Canais autorizados por licença, MediaMTX, guia XMLTV — **removida na Fase 10** ([ADR 0034](../adr/0034-plataforma-somente-sob-demanda.md))                                                                                                                                                                                             | **Concluída** |
| 6. Administração                | Denúncias e retirada ([ADR 0023](../adr/0023-moderacao-e-retirada.md)), licenças completas, painel, QoE ([ADR 0025](../adr/0025-metricas-de-reproducao.md)), relatórios                                                                                                                                                                | **Concluída** |
| 7. Web no computador            | Site instalável (PWA, [ADR 0026](../adr/0026-plataforma-web-instalavel.md)), página sem conexão, atalhos de teclado e Media Session no player                                                                                                                                                                                          | **Concluída** |
| 8. Produção                     | Imagens Docker e Compose com Caddy ([ADR 0027](../adr/0027-implantacao-com-docker-compose.md)), CSP e DAST ([ADR 0028](../adr/0028-cabecalhos-de-seguranca-e-dast.md)), OpenTelemetry ([ADR 0029](../adr/0029-observabilidade-com-opentelemetry.md)), k6, backup ([ADR 0031](../adr/0031-backup-e-restauracao.md)), políticas públicas | **Concluída** |
| 9. Demonstração e testes        | Instância de demonstração com curtas em domínio público, limpeza dos dados de teste, E2E mais estáveis ([ADR 0033](../adr/0033-demonstracao-e-limpeza-de-testes.md))                                                                                                                                                                   | **Concluída** |
| 10. Escopo sob demanda          | Remoção completa da TV ao vivo (banco, API, worker, telas, MediaMTX), plataforma só de filmes, séries e animes ([ADR 0034](../adr/0034-plataforma-somente-sob-demanda.md)); próximas fases no [plano sob demanda](plano-sob-demanda.md)                                                                                                | **Concluída** |
| 11. Catálogo ampliado           | Anime e formato, coleções do TMDB, franquias com três ordens, relações entre títulos, produtoras, países, idiomas, tags e trailers por clique ([ADR 0035](../adr/0035-anime-franquias-e-relacoes.md), [ADR 0036](../adr/0036-trailers-incorporados.md))                                                                                | **Concluída** |
| 12. Animes (AniList)            | Ligação TMDB ↔ AniList pelo Wikidata, busca com revisão e continuações; temporada de lançamento, estúdios, vozes japonesas e brasileiras, demografia, temas e relações; página Animes no painel ([ADR 0037](../adr/0037-anilist-fonte-de-animes.md))                                                                                   | **Concluída** |
| 13. Disponibilidade e navegação | Estados das ofertas (disponível, não confirmada, indisponível), histórico e reverificação por prioridade; provedores no painel; menus Filmes, Séries, Animes, Documentários e Gêneros; filtros por país, idioma, ordem e temporada; novas fileiras da home ([ADR 0038](../adr/0038-disponibilidade-e-navegacao.md))                    | **Concluída** |
| 14. Player avançado             | Várias faixas de áudio com idioma, preferências de áudio e legenda por perfil, abertura, recapitulação e créditos marcados no painel com botões de pular, próximo episódio com contagem e reprocessamento ([ADR 0039](../adr/0039-player-avancado.md))                                                                                 | **Concluída** |
| 15. Recomendações v2            | Amei e "não me interessa", sinais de navegação só com consentimento do perfil, decaimento, novidades, diversidade e motivo no cartão; pré-cálculo pelo worker; pesos, exclusões, origem das reproduções e exportação anonimizada no painel ([ADR 0040](../adr/0040-recomendacoes-v2.md))                                               | **Concluída** |

## Riscos acompanhados

- **Custo de banda** domina a operação: CDN econômica e escada de bitrates ajustada (Fase 3).
- **Geolocalização por IP** é imprecisa e não é usada: o território da licença é a região da instância ([ADR 0015](../adr/0015-modelo-de-licencas.md)).
- **TMDB** é gratuito apenas para uso não comercial; exige atribuição (Fase 2).
- **LGPD**: histórico de reprodução é dado pessoal; perfis infantis exigem consentimento do responsável.
