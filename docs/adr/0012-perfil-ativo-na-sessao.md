# ADR 0012 — Perfil ativo guardado na sessão

- Estado: aceito (2026-12-12)

## Decisão

Escolher um perfil (`POST /v1/me/profiles/:id/select`, com PIN quando houver) grava
`sessions.active_profile_id`. Toda rota de catálogo resolve o espectador pela sessão (`ViewerService`) e
aplica o limite de classificação do perfil no servidor. Sem perfil escolhido, a API responde
409 `PROFILE_NOT_SELECTED`, e as interfaces levam à escolha de perfil.

## Alternativas

Enviar o id do perfil em cada requisição (cabeçalho ou parâmetro): qualquer cliente poderia trocar de um
perfil infantil para o adulto sem PIN.

## Consequências

O controle parental não depende da interface. Cada dispositivo (sessão) tem seu próprio perfil ativo.
Excluir o perfil zera o vínculo (`ON DELETE SET NULL`).
