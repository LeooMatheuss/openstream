# ADR 0033 — Demonstração e limpeza dos dados de teste

- Estado: aceito (2026-12-13)
- Atualização: na Fase 10, saíram o "Canal Demonstração" e o `pnpm demo:live` ([ADR 0034](0034-plataforma-somente-sob-demanda.md)).

## Contexto

Ver a plataforma funcionando exigia montar dados à mão: contas, licenças revisadas por duas pessoas,
vídeos enviados e convertidos, um canal com sinal. Os títulos fictícios das fixtures servem aos testes,
mas não mostram o produto. Ao mesmo tempo, os testes E2E e de carga deixavam no banco de
desenvolvimento centenas de contas `e2e-…`/`carga-…` e canais "Canal E2E", e alguns E2E falhavam de forma
intermitente na máquina carregada (atalho de teclado do player, esperas de navegação de 5 s).

## Decisão

- **`pnpm demo:seed`** (recusado com `NODE_ENV=production`) carrega uma instância de exemplo de
  verdade, **pelos mesmos serviços do painel**, com auditoria:
  - sete curtas publicados até 1930 (Méliès, Porter, Chaplin, Gato Félix), em domínio público no Brasil
    (Lei 9.610/98, art. 44) e nos EUA, criados a partir dos itens do Internet Archive com título e sinopse
    em português e inglês escritos para o projeto;
  - para cada um, licença `public_domain` com a página do item como fonte, cadastrada e enviada pela conta
    de curadoria e **aprovada pela conta de revisão** (quatro olhos), e o vídeo importado do acervo e
    convertido pelo worker;
  - três contas com e-mail confirmado (espectador com perfil infantil, curadoria e revisão no painel),
    com a senha de `DEMO_PASSWORD` ou gerada e mostrada uma única vez;
  - o "Canal Demonstração", com licença de produção própria aprovada, chave de envio e guia XMLTV das
    próximas 24 horas. **`pnpm demo:live`** gera uma chave nova e envia por SRT um padrão de teste do
    FFmpeg enquanto estiver rodando.
  - Sem acesso ao Internet Archive (ou com `--offline`), os vídeos são um clipe sintético enviado pelo
    mesmo caminho do envio em partes do painel.
- **Marca própria**: tudo o que a demonstração cria é registrado em `demo_records` (migration 0007).
  **`pnpm demo:clean`** remove exatamente esses registros — contas, títulos, licenças, vídeos, canal e os
  arquivos no S3 — e nunca identifica dados por nome ou e-mail.
- **`pnpm test:cleanup`** (recusado em produção) remove as contas dos testes (`e2e-…` e
  `carga-…@exemplo.org`), os canais que elas cadastraram, as denúncias que abriram e os títulos fictícios
  das fixtures, com licenças e mídia. O teardown dos E2E o executa. Dados de demonstração nunca entram.
- A remoção definitiva fica em `src/maintenance/removal.ts`, compartilhada por `demo:clean`,
  `test:cleanup` e `catalog:remove-fixtures`. O painel continua sem apagar: títulos e canais saem do ar e
  contas são anonimizadas.
- **E2E mais estáveis**: Chromium com `--autoplay-policy=no-user-gesture-required` (o player começa
  sozinho; sem gesto, a política de autoplay podia segurar o vídeo) e tempo padrão das asserções e esperas
  de navegação de 10 s. Os logs do worker continuam na saída do CI. Testes que enviam vídeo usam títulos
  distintos ("Farol do Norte" só para o de experiência): um vídeo novo substitui o anterior do título e
  apagava o pacote que o outro teste, em paralelo, estava assistindo.
- **Worker sem bloqueio**: a demonstração revelou que o laço do worker esperava o lote de tarefas
  terminar antes de voltar à outbox — um download grande do acervo parava e-mails, índice de busca e
  sincronização do ao vivo. As tarefas agora rodam em segundo plano (até 4 ao mesmo tempo) e o laço
  segue; no desligamento o worker espera as que estão em curso. A importação do acervo só conclui se o
  vídeo ainda estiver recebendo pela mesma importação, para uma execução repetida não devolver à fila um
  vídeo já convertido.

## Alternativas

- **Script pelo navegador (Playwright)**: exercita a interface, mas é lento, frágil e não serve sem as telas
  em execução. Os E2E já cobrem a interface.
- **Inserir direto no banco**: rápido, mas pularia as regras de licença, a auditoria e o worker — a
  demonstração deixaria de mostrar o produto real.
- **Identificar a demonstração por e-mail ou nome**: simples, mas apagaria por engano dados reais com o
  mesmo nome; a tabela de marcas não tem esse risco.

## Consequências

- Uma instância nova mostra catálogo, reprodução, perfil infantil e ao vivo com dois comandos.
- O download dos vídeos do acervo leva alguns minutos (o maior tem cerca de 560 MB); o comando acompanha
  a conversão e pode sair antes com `--no-wait`.
- `test:cleanup` depende da convenção dos e-mails de teste; contas criadas à mão fora dela ficam.
