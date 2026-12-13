'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Button, Checkbox, TextField } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { api } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

const EMPTY = {
  contentUrl: '',
  claimantName: '',
  claimantEmail: '',
  claimantOrganization: '',
  workDescription: '',
  evidenceUrl: '',
  details: '',
  goodFaith: false,
};

/** Pedido de retirada por titular de direitos, sem conta. Só vale depois de confirmar o e-mail. */
export default function TakedownPage() {
  const t = useTranslations('takedown');
  const errorMessage = useErrorMessage();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unwrap(
        api.POST('/v1/takedown-requests', {
          body: {
            ...form,
            claimantOrganization: form.claimantOrganization.trim() || null,
            evidenceUrl: form.evidenceUrl.trim() || null,
            details: form.details.trim() || null,
          },
        }),
      );
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={t('title')} description={t('intro')}>
      {sent ? (
        <Alert tone="success">{t('sent', { email: form.claimantEmail.trim() })}</Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <TextField
            label={t('contentUrl')}
            hint={t('contentUrlHint')}
            type="url"
            value={form.contentUrl}
            onChange={(e) => set({ contentUrl: e.target.value })}
            required
          />
          <TextField
            label={t('name')}
            value={form.claimantName}
            onChange={(e) => set({ claimantName: e.target.value })}
            required
            minLength={2}
            maxLength={200}
            autoComplete="name"
          />
          <TextField
            label={t('email')}
            type="email"
            value={form.claimantEmail}
            onChange={(e) => set({ claimantEmail: e.target.value })}
            required
            autoComplete="email"
          />
          <TextField
            label={t('organization')}
            value={form.claimantOrganization}
            onChange={(e) => set({ claimantOrganization: e.target.value })}
            maxLength={200}
            autoComplete="organization"
          />
          <TextField
            label={t('work')}
            hint={t('workHint')}
            value={form.workDescription}
            onChange={(e) => set({ workDescription: e.target.value })}
            required
            minLength={10}
            maxLength={2000}
          />
          <TextField
            label={t('evidence')}
            hint={t('evidenceHint')}
            type="url"
            value={form.evidenceUrl}
            onChange={(e) => set({ evidenceUrl: e.target.value })}
          />
          <TextField
            label={t('details')}
            value={form.details}
            onChange={(e) => set({ details: e.target.value })}
            maxLength={4000}
          />
          <Checkbox
            label={t('goodFaith')}
            checked={form.goodFaith}
            onChange={(e) => set({ goodFaith: e.target.checked })}
            required
          />
          <p className="text-xs text-muted">{t('privacy')}</p>
          <Button type="submit" disabled={busy} className="w-full">
            {t('submit')}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
