# ADR 0032 — Políticas públicas e direitos do titular (LGPD)

- Estado: aceito (2026-12-13)

## Contexto

Para operar no Brasil (ADR 0007), a instância precisa publicar termos de uso, política de privacidade e
de cookies com a identificação do controlador e do encarregado (LGPD, art. 9º e 41) e permitir que o
titular acesse e leve seus dados (art. 18). Cada instância tem um operador diferente.

## Decisão

- Páginas públicas **`/termos`, `/privacidade` e `/cookies`** no site, em pt-BR e en-US (next-intl),
  linkadas no rodapé, no cadastro e na entrada. O texto descreve o que o Open Stream de fato faz: dados
  coletados, bases legais, prazos (docs/architecture/data-retention.md), compartilhamento (e-mail,
  armazenamento, fontes de catálogo) e só cookies essenciais (sessão, CSRF, idioma), sem banner.
- **Dados do operador e do encarregado vêm do ambiente** do servidor do site (`OPERATOR_*`, `DPO_*`,
  `SOURCE_CODE_URL`), lidos em tempo de execução: a mesma imagem serve a qualquer instância. Sem valor,
  a página mostra "não informado" em vez de inventar dados.
- **Cópia dos dados pessoais** em JSON pela página Conta (`GET /v1/me/data-export`): conta, perfis,
  atividade, aparelhos, sessões, denúncias e registros de auditoria do titular; nunca senha, PIN, tokens ou dados de outras pessoas.
  Limitada a 5 por hora e registrada na auditoria. A exclusão da conta já existia (Fase 1).
- O texto é um modelo: cada operador deve validá-lo com assessoria jurídica (dito na própria página e
  em docs/deployment.md).

## Alternativas

- **Textos no banco, editáveis pelo painel**: flexível, mas abre caminho para políticas que não batem com
  o que o software faz; mudanças passam por revisão de código.
- **Exportação assíncrona por e-mail**: necessária para volumes grandes; os dados de uma conta cabem numa
  resposta.

## Consequências

Políticas sempre coerentes com o código da versão em uso. Mudanças no tratamento de dados precisam
atualizar as mensagens das políticas no mesmo PR.
