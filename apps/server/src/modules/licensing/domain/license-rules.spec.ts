import { describe, expect, it } from 'vitest';
import {
  addDays,
  effectiveStatus,
  playabilityProblem,
  reviewerProblem,
  submissionProblems,
  todayIn,
  type LicenseTerms,
} from './license-rules.js';

const approved: LicenseTerms = {
  status: 'approved',
  subject: 'title',
  allowsStreaming: true,
  allowsHosting: true,
  validFrom: '2026-01-01',
  validUntil: '2026-12-31',
  territories: ['BR'],
  excludedTerritories: [],
};

describe('playabilityProblem', () => {
  it('autoriza licença aprovada, vigente, no território e com streaming', () => {
    expect(playabilityProblem(approved, '2026-06-15', 'BR')).toBeNull();
  });

  it('inclui o primeiro e o último dia da vigência', () => {
    expect(playabilityProblem(approved, '2026-01-01', 'BR')).toBeNull();
    expect(playabilityProblem(approved, '2026-12-31', 'BR')).toBeNull();
  });

  it.each([
    [{ status: 'in_review' as const }, 'not_approved'],
    [{ status: 'revoked' as const }, 'not_approved'],
    [{ status: 'suspended' as const }, 'suspended'],
    [{ allowsHosting: false }, 'hosting_not_allowed'],
    [{ territories: ['WW'], excludedTerritories: ['BR'] }, 'territory'],
    [{ allowsStreaming: false }, 'streaming_not_allowed'],
    [{ validFrom: '2026-07-01' }, 'not_started'],
    [{ validUntil: '2026-06-14' }, 'expired'],
    [{ territories: ['PT'] }, 'territory'],
  ])('recusa %o', (change, problem) => {
    expect(playabilityProblem({ ...approved, ...change }, '2026-06-15', 'BR')).toBe(problem);
  });

  it('canal ao vivo não depende da permissão de hospedagem', () => {
    const live = { ...approved, subject: 'channel' as const, allowsHosting: false };
    expect(playabilityProblem(live, '2026-06-15', 'BR')).toBeNull();
  });

  it('aceita vigência sem fim e território mundial', () => {
    const forever = { ...approved, validUntil: null, territories: ['WW'] };
    expect(playabilityProblem(forever, '2090-01-01', 'BR')).toBeNull();
  });
});

describe('effectiveStatus', () => {
  const base = { status: 'approved' as const, validUntil: '2026-12-31', restrictions: null };
  it.each([
    [base, 'approved'],
    [{ ...base, restrictions: 'Sem exibição em escolas.' }, 'approved_with_restrictions'],
    [{ ...base, validUntil: '2026-01-01' }, 'expired'],
    [{ ...base, status: 'revoked' as const }, 'removed'],
    [{ ...base, status: 'suspended' as const }, 'suspended'],
    [{ ...base, status: 'draft' as const }, 'draft'],
  ])('%o → %s', (license, expected) => {
    expect(effectiveStatus(license, '2026-06-15')).toBe(expected);
  });

  it('soma dias atravessando meses', () => {
    expect(addDays('2026-12-12', 30)).toBe('2027-01-11');
  });
});

describe('submissionProblems', () => {
  const base = {
    kind: 'public_domain' as const,
    ccVariant: null,
    sourceUrl: null,
    attribution: null,
    documentCount: 0,
  };

  it('exige fonte ou documento', () => {
    expect(submissionProblems(base)).toHaveLength(1);
    expect(submissionProblems({ ...base, sourceUrl: 'https://archive.org/details/x' })).toEqual([]);
    expect(submissionProblems({ ...base, documentCount: 1 })).toEqual([]);
  });

  it('contrato exige documento, mesmo com URL', () => {
    const contract = { ...base, kind: 'contract' as const, sourceUrl: 'https://exemplo.org' };
    expect(submissionProblems(contract)).toHaveLength(1);
    expect(submissionProblems({ ...contract, documentCount: 1 })).toEqual([]);
  });

  it('Creative Commons exige atribuição, exceto CC0', () => {
    const cc = {
      ...base,
      kind: 'creative_commons' as const,
      ccVariant: 'by-sa' as const,
      sourceUrl: 'https://exemplo.org',
    };
    expect(submissionProblems(cc)).toEqual([
      'Licenças Creative Commons exigem o texto de atribuição.',
    ]);
    expect(submissionProblems({ ...cc, attribution: 'Fulana, 2020' })).toEqual([]);
    expect(submissionProblems({ ...cc, ccVariant: 'cc0' })).toEqual([]);
  });
});

describe('reviewerProblem', () => {
  const license = { createdBy: 'a', submittedBy: 'b' };

  it('impede quem cadastrou ou enviou de aprovar', () => {
    expect(reviewerProblem(license, 'a', true)).not.toBeNull();
    expect(reviewerProblem(license, 'b', true)).not.toBeNull();
    expect(reviewerProblem(license, 'c', true)).toBeNull();
  });

  it('permite a mesma pessoa quando a regra está desligada', () => {
    expect(reviewerProblem(license, 'a', false)).toBeNull();
  });
});

describe('todayIn', () => {
  it('usa o fuso informado', () => {
    // 02:00 UTC ainda é o dia anterior em São Paulo (UTC-3).
    const now = new Date('2026-03-10T02:00:00Z');
    expect(todayIn('America/Sao_Paulo', now)).toBe('2026-03-09');
    expect(todayIn('UTC', now)).toBe('2026-03-10');
  });
});
