import { Badge } from '@openstream/ui';

export const REASON_LABELS: Record<string, string> = {
  copyright: 'Direitos autorais',
  inappropriate: 'Conteúdo impróprio',
  wrong_rating: 'Classificação indicativa errada',
  broken: 'Não funciona',
  other: 'Outro motivo',
};

export const KIND_LABELS: Record<string, string> = {
  report: 'Denúncia',
  takedown: 'Pedido de retirada',
};

export const ACTION_LABELS: Record<string, string> = {
  title_hidden: 'Título ocultado',
  channel_suspended: 'Canal suspenso',
  license_suspended: 'Licença suspensa',
};

export const EVENT_LABELS: Record<string, string> = {
  created: 'Recebida',
  confirmed: 'E-mail confirmado',
  note: 'Anotação',
  assigned: 'Análise assumida',
  status: 'Decisão',
  action: 'Retirada aplicada',
  action_lifted: 'Retirada desfeita',
};

const STATUS = {
  unconfirmed: { tone: 'info', label: 'Aguardando confirmação' },
  open: { tone: 'warning', label: 'Aberta' },
  in_review: { tone: 'info', label: 'Em análise' },
  upheld: { tone: 'success', label: 'Procedente' },
  dismissed: { tone: 'info', label: 'Improcedente' },
} as const;

export function ModerationStatus({ status }: { status: string }) {
  const s = STATUS[status as keyof typeof STATUS] ?? { tone: 'info' as const, label: status };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
