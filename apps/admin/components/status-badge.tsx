import { Badge } from '@openstream/ui';

const LABELS = {
  active: { tone: 'success', label: 'Ativo' },
  blocked: { tone: 'error', label: 'Bloqueado' },
  deleted: { tone: 'info', label: 'Excluído' },
} as const;

export function StatusBadge({ status }: { status: string }) {
  const s = LABELS[status as keyof typeof LABELS] ?? { tone: 'info' as const, label: status };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
