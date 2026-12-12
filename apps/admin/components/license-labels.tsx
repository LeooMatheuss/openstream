import { Badge } from '@openstream/ui';

export const KIND_LABELS: Record<string, string> = {
  public_domain: 'Domínio público',
  creative_commons: 'Creative Commons',
  contract: 'Contrato',
  own_production: 'Produção própria',
};

export const CC_LABELS: Record<string, string> = {
  cc0: 'CC0 (sem direitos reservados)',
  by: 'CC BY',
  'by-sa': 'CC BY-SA',
  'by-nd': 'CC BY-ND',
  'by-nc': 'CC BY-NC',
  'by-nc-sa': 'CC BY-NC-SA',
  'by-nc-nd': 'CC BY-NC-ND',
};

export const PROBLEM_LABELS: Record<string, string> = {
  not_approved: 'ainda não aprovada',
  streaming_not_allowed: 'não autoriza streaming',
  not_started: 'vigência ainda não começou',
  expired: 'vigência encerrada',
  territory: 'não cobre a região desta instância',
};

const STATUS = {
  draft: { tone: 'info', label: 'Rascunho' },
  in_review: { tone: 'warning', label: 'Em revisão' },
  approved: { tone: 'success', label: 'Aprovada' },
  rejected: { tone: 'error', label: 'Recusada' },
  revoked: { tone: 'error', label: 'Revogada' },
} as const;

export function LicenseStatus({ status }: { status: string }) {
  const s = STATUS[status as keyof typeof STATUS] ?? { tone: 'info' as const, label: status };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const formatDay = (value: string | null | undefined) =>
  value ? new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR') : '—';
