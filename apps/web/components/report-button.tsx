'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Button, SelectField, TextField } from '@openstream/ui';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useErrorMessage } from '@/lib/use-error-message';

const REASONS = ['copyright', 'inappropriate', 'wrong_rating', 'broken', 'other'] as const;
type Reason = (typeof REASONS)[number];

/** Denúncia de um título ou canal pelo perfil escolhido. Vai para a fila da moderação. */
export function ReportButton({ titleId, channelId }: { titleId?: string; channelId?: string }) {
  const t = useTranslations('report');
  const errorMessage = useErrorMessage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState<Reason | ''>('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!reason) return;
    setBusy(true);
    setResult(null);
    try {
      const created = await unwrap(
        api.POST('/v1/reports', {
          body: {
            reason,
            ...(titleId ? { titleId } : { channelId }),
            details: details.trim() || null,
          },
        }),
      );
      setResult({ tone: 'success', text: created.duplicate ? t('duplicate') : t('sent') });
      setReason('');
      setDetails('');
    } catch (e) {
      setResult({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        onClick={() => {
          setResult(null);
          dialog.current?.showModal();
        }}
      >
        {t('button')}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="report-title"
        className="m-auto w-full max-w-md rounded-card border border-border bg-surface p-6 text-fg backdrop:bg-black/60"
      >
        <h2 id="report-title" className="text-lg font-semibold">
          {t('title')}
        </h2>
        <p className="mt-1 text-sm text-muted">{t('intro')}</p>
        {result ? (
          <div className="mt-4 space-y-4">
            <Alert tone={result.tone}>{result.text}</Alert>
            <Button variant="secondary" onClick={() => dialog.current?.close()}>
              {t('close')}
            </Button>
          </div>
        ) : (
          <form onSubmit={send} className="mt-4 space-y-4">
            <SelectField
              label={t('reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value as Reason)}
              required
            >
              <option value="">{t('choose')}</option>
              {REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`reasons.${r}`)}
                </option>
              ))}
            </SelectField>
            {reason === 'copyright' && (
              <p className="text-sm text-muted">
                {t.rich('rightsHolder', {
                  link: (c) => (
                    <Link href="/retirada" className="font-semibold text-fg underline">
                      {c}
                    </Link>
                  ),
                })}
              </p>
            )}
            <TextField
              label={t('details')}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={2000}
            />
            <div className="flex gap-3">
              <Button type="submit" disabled={busy || !reason}>
                {t('send')}
              </Button>
              <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>
                {t('cancel')}
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
