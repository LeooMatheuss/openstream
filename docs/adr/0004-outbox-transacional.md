# ADR 0004 — Outbox transacional para efeitos externos

- Estado: aceito (2026-12-12)

## Decisão

Efeitos fora do banco (e-mails agora; indexação de busca e jobs de mídia depois) são gravados em
`outbox_events` na mesma transação da mudança e processados pelo worker com `FOR UPDATE SKIP LOCKED`,
backoff exponencial e falha definitiva após 8 tentativas. Payloads de e-mail são apagados após o envio.

## Consequências

Entrega "pelo menos uma vez" sem estado inconsistente. Filas pesadas de mídia (Fase 3) usarão BullMQ,
alimentadas pela outbox.
