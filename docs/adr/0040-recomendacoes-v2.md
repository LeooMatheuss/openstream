# ADR 0040 — Recomendações v2: sinais com consentimento, motivo, diversidade e pré-cálculo

- Estado: aceito (2026-12-19)
- Substitui em parte: [ADR 0018](0018-recomendacoes-por-conteudo.md) (os sinais, as características e o
  cálculo a cada pedido)
- Relacionados: [ADR 0010](0010-fila-de-tarefas-no-postgresql.md), [ADR 0025](0025-metricas-de-reproducao.md),
  [ADR 0032](0032-politicas-publicas-e-direitos-do-titular.md)
- Contexto do plano: [plataforma sob demanda](../architecture/plano-sob-demanda.md), Fase 15 (P5),
  decisões F1–F6

## Contexto

As recomendações do ADR 0018 eram calculadas no PostgreSQL a cada abertura da home, com cinco sinais
(gostei, não gostei, lista, terminado, começado) e duas características (gêneros e pessoas). Não havia
motivo no cartão, um título podia aparecer em várias fileiras, sinais antigos valiam o mesmo que os de
ontem e nada do catálogo ampliado das fases 11 e 12 (estúdios, tags, franquias, coleções) era usado.

## Decisão

### Sinais

| Sinal                          | Peso padrão | Origem                                  |
| ------------------------------ | ----------- | --------------------------------------- |
| Amei (novo)                    | 5           | `title_ratings.rating = 2`              |
| Gostei / não gostei            | 3 / −3      | `title_ratings`                         |
| Na minha lista                 | 2           | `profile_list_items`                    |
| Terminado / começado           | 2 / 1       | `playback_progress`                     |
| Página, trailer, busca (novos) | 0,5 / 1 / 1 | `profile_browse_signals`, só consentido |

- **Decaimento**: cada sinal vale `peso × 0,5^(idade / meia-vida)`, com meia-vida de 90 dias.
- **"Não me interessa"** (`profile_not_interested`, F2) tira o título dos candidatos sem virar sinal
  negativo: não afasta os parecidos, diferente de "não gostei".
- **Navegação com consentimento (F1)**: `profiles.browse_signals_enabled`, desligado por padrão, ligado
  na edição do perfil pelo dono da conta, com data do consentimento e registro na auditoria. Perfil
  infantil nunca consente (restrição no banco e 400 na API; virar infantil revoga). Sem consentimento,
  o site nem envia os sinais e a API, se receber, não guarda. Um registro por título, tipo e dia, com
  contagem (até 3 por tipo contam no cálculo); ficam **90 dias**. Revogar apaga na hora. Não há banner:
  o consentimento é um ajuste do perfil.

### Características

Gênero (1), pessoa do elenco principal ou de direção/criação (2), estúdio de animação (2), tag (1),
franquia (3), coleção (3), idioma original (0,5) e "ambos anime" (1). A pontuação de um candidato é a
soma, para cada semente e característica em comum, de `peso do sinal × peso da característica²`.
Uma semente nunca conta para si mesma: um título só visto continua candidato, mas não por se parecer
consigo.

### Ordem, novidade e diversidade

- Lançamentos dos últimos 120 dias ganham **+30%** e entram na fileira "Novidades para você".
- **Diversidade**: a cada 20 títulos (uma fileira), no máximo **4** do mesmo grupo — a mesma combinação
  de gêneros, a mesma franquia ou a mesma coleção. Quando nada mais cabe, entra o próximo assim mesmo:
  a lista não encolhe.
- **Sem repetir**: um título aparece em uma só fileira pessoal da home, nesta ordem: Recomendados,
  Novidades para você, Porque você assistiu. As fileiras gerais (em alta, lançamentos…) não mudam.

### Motivo

Cada recomendação guarda um motivo (`reason_kind`, `reason_ref`): uma pessoa, um estúdio, uma franquia
ou uma coleção quando essa característica responde por **40%** ou mais da pontuação; senão, o título do
perfil que mais contribuiu e o sinal mais forte dele ("Porque você amou / curtiu / assistiu / viu…",
"Parecido com …, da sua lista"). O nome é resolvido na leitura, no idioma do perfil; um motivo cujo
título deixou de ser visível não aparece.

### Pré-cálculo (F3)

- `profile_recommendations` guarda até 60 títulos por perfil, com posição, pontuação, novidade e
  motivo.
- Todo sinal novo chama `markStale`: marca `profiles.recs_stale_at` só se ainda não estava marcado e,
  nesse caso, agenda `recommendations.refresh` para **60 s** depois
  (`RECOMMENDATIONS_REFRESH_DELAY_SECONDS`). Batimentos do player só marcam ao começar um título ou
  episódio e ao terminar. O job limpa a marca antes de calcular: um sinal que chega durante o cálculo
  agenda outro.
- `recommendations.refresh-all` roda a cada 24 h para os perfis usados nos últimos 30 dias e os que
  ficaram marcados, porque o decaimento muda a ordem mesmo sem sinal novo.
- Na home, um perfil nunca calculado, ou com sinais novos e nada guardado (o perfil acabou de começar),
  é calculado na hora. A leitura filtra o que o perfil avaliou, guardou, assistiu ou marcou "não me
  interessa" depois do cálculo, e as exclusões do painel: essas mudanças aparecem na hora.
- "Porque você assistiu" continua calculada na hora (uma semente só, consulta barata).

### Painel (F5)

Página **Recomendações**: perfis calculados, aguardando recálculo e com consentimento, cobertura do
catálogo, origem das reproduções, pesos e exclusões. Os pesos ficam em `recommendations.weights`
(configuração estruturada, fora da página genérica), validados com limites (sinais de −10 a 10,
características de 0 a 5, meia-vida de 7 a 730 dias, bônus de 0 a 1, grupo de 1 a 20); gravar fica na
auditoria e agenda o recálculo de todos. Exclusões (`recommendation_exclusions`) tiram o título de todos
os perfis na hora. Consultar pede `reports.read`; alterar e exportar, a permissão nova
`recommendations.manage` (função Administrador). O painel **nunca mostra as recomendações de um perfil**.

### Medição (F6)

`playback_sessions.origin` guarda a fileira da home de onde o título foi aberto (o site lembra a fileira
no `sessionStorage` por 30 min e a envia ao iniciar a reprodução). O painel mostra só totais dos
últimos 30 dias (as sessões ficam 30 dias). Não se registra o que foi mostrado a cada perfil.

### Exportação para treino (F4)

`GET /v1/admin/recommendations/training-data.jsonl`: uma linha por interação
`{profile, title, event, week}`. Só perfis com consentimento e nunca infantis; o perfil vira um código
HMAC com um segredo sorteado a cada exportação e descartado (duas exportações não se cruzam); a data fica
só na semana ISO; só entram títulos com interações de **5 perfis ou mais**; nada da conta sai. Limitada a
10 por hora e registrada na auditoria com os totais.

## Alternativas

- **Filtragem colaborativa ou modelo treinado**: sem volume de uso que a sustente; a exportação prepara
  os dados para quando houver.
- **Calcular sempre na hora**: simples, mas cresce com o catálogo e não guarda motivo; o pré-cálculo
  também permite medir cobertura.
- **Sinais de navegação sem consentimento (interesse legítimo)**: rastrear o que a pessoa olha vai além
  do serviço contratado; a especificação pede sinais consentidos.
- **Excluir das recomendações tudo o que foi visto**: esconderia títulos que a pessoa abriu e ainda quer
  ver; basta não contar a semelhança consigo mesmo.
- **Gênero principal para a diversidade**: o TMDB não ordena os gêneros; a combinação inteira de gêneros
  é estável e não junta, por exemplo, todo anime num grupo só por causa de "Animação".

## Consequências

- Migration `0014_recommendations` reversível: a volta transforma "amei" em "gostei" e apaga sinais,
  consentimentos, exclusões, recomendações guardadas, a origem das sessões, a permissão e a
  configuração de pesos.
- Política de privacidade, retenção (`data-retention.md`) e cópia dos dados (`/v1/me/data-export`)
  passam a incluir consentimento, sinais de navegação, "não me interessa" e recomendações.
- Logo depois de um sinal, as recomendações guardadas ficam até ~1 min desatualizadas (exceto o que a
  leitura filtra).
