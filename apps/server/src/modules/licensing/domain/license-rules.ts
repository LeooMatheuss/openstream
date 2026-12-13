import type {
  CcVariant,
  License,
  LicenseKind,
  LicenseStatus,
} from '../../../platform/database/schema.js';

/** Campos de uma licença que decidem se ela autoriza reprodução. */
export interface LicenseTerms {
  status: LicenseStatus;
  /** Vídeo hospedado aqui (título) ou retransmissão (canal ao vivo). */
  subject: 'title' | 'channel';
  allowsStreaming: boolean;
  allowsHosting: boolean;
  validFrom: string;
  validUntil: string | null;
  territories: string[];
  excludedTerritories: string[];
}

export function termsOf(row: License): LicenseTerms {
  return {
    status: row.status,
    subject: row.channel_id ? 'channel' : 'title',
    allowsStreaming: row.allows_streaming,
    allowsHosting: row.allows_hosting,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    territories: row.territories,
    excludedTerritories: row.excluded_territories,
  };
}

/** Data de hoje (AAAA-MM-DD) no fuso da instância. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
}

export type PlayabilityProblem =
  | 'not_approved'
  | 'suspended'
  | 'streaming_not_allowed'
  | 'hosting_not_allowed'
  | 'not_started'
  | 'expired'
  | 'territory';

/**
 * Por que a licença não autoriza reprodução agora (ou `null` se autoriza).
 * Regra central da Fase 3: aprovada, dentro da vigência, válida no território e com streaming. Na
 * Fase 6 (ADR 0024): vídeos exigem também a permissão de hospedagem, e territórios excluídos valem
 * mesmo com `WW`.
 */
export function playabilityProblem(
  license: LicenseTerms,
  today: string,
  region: string,
): PlayabilityProblem | null {
  if (license.status === 'suspended') return 'suspended';
  if (license.status !== 'approved') return 'not_approved';
  if (!license.allowsStreaming) return 'streaming_not_allowed';
  if (license.subject === 'title' && !license.allowsHosting) return 'hosting_not_allowed';
  if (license.validFrom > today) return 'not_started';
  if (license.validUntil !== null && license.validUntil < today) return 'expired';
  if (license.excludedTerritories.includes(region)) return 'territory';
  if (!license.territories.includes('WW') && !license.territories.includes(region)) {
    return 'territory';
  }
  return null;
}

/**
 * Estado mostrado no painel, nos termos do briefing. Só `suspended` é guardado como estado novo:
 * "aprovada com restrições", "vencida" e "removida" são leituras dos dados (ADR 0024).
 */
export type EffectiveStatus =
  | 'draft'
  | 'in_review'
  | 'approved'
  | 'approved_with_restrictions'
  | 'expired'
  | 'suspended'
  | 'rejected'
  | 'removed';

export function effectiveStatus(
  license: { status: LicenseStatus; validUntil: string | null; restrictions: string | null },
  today: string,
): EffectiveStatus {
  if (license.status === 'revoked') return 'removed';
  if (license.status === 'approved') {
    if (license.validUntil !== null && license.validUntil < today) return 'expired';
    if (license.restrictions?.trim()) return 'approved_with_restrictions';
  }
  return license.status as EffectiveStatus;
}

/** Soma dias a uma data AAAA-MM-DD. */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const isPlayable = (license: LicenseTerms, today: string, region: string) =>
  playabilityProblem(license, today, region) === null;

/** Licenças só são editadas antes da revisão (ou depois de recusadas, para corrigir). */
export const isEditable = (status: LicenseStatus) => status === 'draft' || status === 'rejected';

/** O que falta para enviar à revisão (lista vazia = pode enviar). */
export function submissionProblems(license: {
  kind: LicenseKind;
  ccVariant: CcVariant | null;
  sourceUrl: string | null;
  attribution: string | null;
  documentCount: number;
}): string[] {
  const problems: string[] = [];
  if (license.kind === 'contract' && license.documentCount === 0) {
    problems.push('Contratos exigem ao menos um documento anexado.');
  }
  if (license.kind !== 'contract' && !license.sourceUrl && license.documentCount === 0) {
    problems.push('Informe a fonte (URL) ou anexe um documento que comprove a licença.');
  }
  if (license.kind === 'creative_commons') {
    if (!license.ccVariant) problems.push('Informe a variante Creative Commons.');
    // Todas as variantes CC, exceto CC0, exigem crédito ao autor.
    if (license.ccVariant !== 'cc0' && !license.attribution?.trim()) {
      problems.push('Licenças Creative Commons exigem o texto de atribuição.');
    }
  }
  return problems;
}

/** Quem pode revisar: com a regra de quatro olhos, nem quem cadastrou nem quem enviou. */
export function reviewerProblem(
  license: { createdBy: string | null; submittedBy: string | null },
  reviewerId: string,
  requireSecondReviewer: boolean,
): string | null {
  if (!requireSecondReviewer) return null;
  if (license.createdBy === reviewerId || license.submittedBy === reviewerId) {
    return 'A revisão precisa ser feita por outra pessoa (regra de quatro olhos).';
  }
  return null;
}

export const CC_LABELS: Record<CcVariant, string> = {
  cc0: 'CC0 (domínio público dedicado)',
  by: 'CC BY',
  'by-sa': 'CC BY-SA',
  'by-nd': 'CC BY-ND',
  'by-nc': 'CC BY-NC',
  'by-nc-sa': 'CC BY-NC-SA',
  'by-nc-nd': 'CC BY-NC-ND',
};
