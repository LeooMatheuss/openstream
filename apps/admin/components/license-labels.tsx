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
  suspended: 'suspensa',
  streaming_not_allowed: 'não autoriza streaming',
  hosting_not_allowed: 'não autoriza hospedar o arquivo aqui',
  not_started: 'vigência ainda não começou',
  expired: 'vigência encerrada',
  territory: 'não cobre a região desta instância',
};

const STATUS = {
  draft: { tone: 'info', label: 'Rascunho' },
  in_review: { tone: 'warning', label: 'Em revisão' },
  approved: { tone: 'success', label: 'Aprovada' },
  suspended: { tone: 'warning', label: 'Suspensa' },
  rejected: { tone: 'error', label: 'Recusada' },
  revoked: { tone: 'error', label: 'Revogada' },
} as const;

/** Estados nos termos do briefing: derivados da situação, da vigência e das restrições. */
const EFFECTIVE = {
  draft: { tone: 'info', label: 'Rascunho' },
  in_review: { tone: 'warning', label: 'Pendente de verificação' },
  approved: { tone: 'success', label: 'Aprovada' },
  approved_with_restrictions: { tone: 'success', label: 'Aprovada com restrições' },
  expired: { tone: 'error', label: 'Expirada' },
  suspended: { tone: 'warning', label: 'Suspensa' },
  rejected: { tone: 'error', label: 'Recusada' },
  removed: { tone: 'error', label: 'Removida' },
} as const;

export function LicenseStatus({ status }: { status: string }) {
  const s = STATUS[status as keyof typeof STATUS] ?? { tone: 'info' as const, label: status };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function EffectiveStatus({ status }: { status: string }) {
  const s = EFFECTIVE[status as keyof typeof EFFECTIVE] ?? { tone: 'info' as const, label: status };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const PERMISSION_LABELS = {
  allowsStreaming: 'Streaming nesta plataforma',
  allowsHosting: 'Hospedar o arquivo aqui',
  allowsRedistribution: 'Redistribuição',
  allowsPublicPerformance: 'Exibição ou transmissão pública',
  allowsCommercialUse: 'Uso comercial',
} as const;

export const formatDay = (value: string | null | undefined) =>
  value ? new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR') : '—';
