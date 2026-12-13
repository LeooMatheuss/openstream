# Política de conteúdo e licenciamento

Política da instância de referência do Open Stream. Quem opera outra instância deve adaptá-la e **validar
com assessoria jurídica antes de operar em produção**.

## O que pode ser reproduzido

O Open Stream só reproduz conteúdo com **licença registrada, documentada e aprovada por revisão humana**:
produções próprias, domínio público, Creative Commons e obras licenciadas por contrato. O catálogo de
outros serviços aparece apenas como referência, com link para o provedor original.

Não são aceitos, em nenhuma hipótese: obtenção não autorizada de conteúdo, extração de vídeos de serviços
pagos, compartilhamento de credenciais, contorno de DRM, listas IPTV não autorizadas ou fontes de
transmissão sem autorização comprovada.

## O que cada licença registra

| Item                  | Detalhe                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------- |
| Titular e origem      | Licenciante, tipo (domínio público, Creative Commons, contrato, produção própria), fonte |
| Comprovação           | Documento (obrigatório em contratos) ou endereço público da licença                      |
| Territórios           | Países autorizados (ou mundo todo) e países excluídos                                    |
| Permissões            | Streaming, hospedagem do arquivo, redistribuição, exibição pública, uso comercial        |
| Vigência e restrições | Início, fim, restrições de uso e data da próxima revisão                                 |
| Responsável           | Quem cadastrou, quem enviou e quem aprovou (pessoa diferente — regra de quatro olhos)    |

Estados: **Pendente de verificação**, **Aprovada**, **Aprovada com restrições**, **Expirada**, **Suspensa**,
**Removida** (e Rascunho e Recusada no fluxo interno). Um vídeo só toca com licença aprovada, vigente, que
autorize streaming e hospedagem na região da instância; um canal ao vivo, com streaming autorizado.

## Revisão periódica

- A página **Licenças → Pendências** do painel mostra as licenças que vencem em 30 dias, as com revisão
  atrasada, as suspensas e as que aguardam aprovação.
- Ao vencer, o conteúdo para de ser reproduzido na hora, sem ação manual.

## Denúncias

Quem assiste pode denunciar um título ou canal pelo botão **Denunciar** (direitos autorais, conteúdo
impróprio, classificação indicativa errada, não funciona, outro motivo). A equipe de moderação analisa em até
**7 dias** e avisa o resultado por e-mail.

## Pedido de retirada (titulares de direitos)

1. O titular, ou quem o representa, preenche o formulário público em `/retirada` (link no rodapé da página
   inicial): endereço do conteúdo, nome, e-mail, obra e direito detido, comprovação (opcional) e declaração
   de boa-fé. Não precisa de conta.
2. Confirma o e-mail pelo link recebido (vale 7 dias). Só então o pedido entra na fila; pedidos não
   confirmados são apagados em 7 dias.
3. A moderação responde em até **48 horas**. Durante a análise, pode retirar o conteúdo **cautelarmente**.
   Nenhum conteúdo sai do ar só porque um formulário foi enviado.
4. Procedente: o conteúdo continua fora do ar (título oculto, canal suspenso ou licença suspensa/revogada).
   Improcedente: a retirada cautelar é desfeita. O titular recebe a decisão por e-mail.

Pedidos falsos ou de má-fé podem ter consequências legais para quem os envia.

## Retenção

Denúncias e pedidos resolvidos ficam 5 anos; documentos de licença, 5 anos depois que a licença deixa de
valer. Detalhes em [retenção de dados](../architecture/data-retention.md).
