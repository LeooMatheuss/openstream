import { Badge } from '@openstream/ui';

export const CATEGORY_LABELS: Record<string, string> = {
  news: 'Notícias',
  sports: 'Esportes',
  kids: 'Infantil',
  education: 'Educação',
  culture: 'Cultura',
  music: 'Música',
  entertainment: 'Entretenimento',
  documentary: 'Documentários',
  religion: 'Religião',
  government: 'Governo e utilidade pública',
  other: 'Outros',
};

const STATUS = {
  draft: { tone: 'info', label: 'Rascunho' },
  published: { tone: 'success', label: 'Publicado' },
  suspended: { tone: 'error', label: 'Suspenso' },
} as const;

const HEALTH = {
  unknown: { tone: 'info', label: 'Sem leitura' },
  online: { tone: 'success', label: 'No ar' },
  unstable: { tone: 'warning', label: 'Instável' },
  offline: { tone: 'error', label: 'Sem sinal' },
} as const;

export function ChannelStatus({ status }: { status: string }) {
  const s = STATUS[status as keyof typeof STATUS] ?? { tone: 'info' as const, label: status };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function ChannelHealth({ health }: { health: string }) {
  const h = HEALTH[health as keyof typeof HEALTH] ?? { tone: 'info' as const, label: health };
  return <Badge tone={h.tone}>{h.label}</Badge>;
}
