# ADR 0019 — Idiomas do app com next-intl

- Estado: aceito (2026-12-12)

## Contexto

O app do espectador passa a ter português (Brasil) e inglês. O idioma já existe na conta (`users.locale`)
e no perfil (`profiles.preferred_locale`), e o catálogo já guarda títulos e sinopses por idioma.

## Decisão

- **next-intl**, sem rotas por idioma (as URLs continuam `/navegar`, `/titulo/…`): o app é autenticado e
  não precisa de páginas indexáveis por idioma. Mensagens em `apps/web/messages/{pt-BR,en-US}.json`.
- O idioma da interface fica no cookie `os_locale`. Sem ele, vale o `Accept-Language` do navegador;
  por fim, pt-BR. O cookie é gravado ao escolher o perfil (`preferredLocale` do perfil, senão o da conta)
  e ao mudar o idioma em Conta ou no perfil em uso.
- **Conteúdo do catálogo**: a API escolhe a localização pelo idioma do perfil (senão o da conta), com
  recuo para a original quando a fonte não tem tradução.
- **Erros da API** continuam em português com um `code` estável; o app traduz pelo código
  (`errors.codes.*`) e usa uma mensagem genérica se não houver tradução.
- Nomes de gênero em inglês vêm das mensagens, pelo id do TMDB; sem tradução, vale o nome do banco.
- Fileiras da home com nome fixo são traduzidas pela chave (`my-list`, `trending`…).
- O **painel administrativo continua só em pt-BR**: público interno, sem necessidade medida.

## Consequências

Um idioma novo é um arquivo de mensagens e uma entrada em `LOCALES`. Textos novos precisam entrar nos
dois arquivos: uma chave faltando aparece na tela como o próprio nome da chave.
