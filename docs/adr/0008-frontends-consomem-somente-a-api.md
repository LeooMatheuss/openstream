# ADR 0008 — Interfaces consomem somente a API pública

- Estado: aceito (2026-12-12)

## Decisão

Os apps Next.js (web e admin) não contêm regra de negócio nem acesso a banco; usam apenas a API `/v1`
pelo cliente gerado do OpenAPI. O `proxy.ts` do Next só redireciona com base no cookie indicador de sessão;
autorização é sempre da API. O painel é um app separado (superfície de ataque e bundle próprios).

## Consequências

Apps Android, TV e desktop terão exatamente os mesmos recursos e regras. Renderização no servidor (Fase 2)
encaminhará os cookies do usuário à API, sem atalhos internos.

## Atualização (Fase 2)

As páginas do catálogo continuam renderizadas no cliente: o conteúdo depende do perfil ativo e não precisa
ser indexado por buscadores nesta fase. Renderização no servidor será reavaliada quando houver páginas
públicas.
