'use client';

import { unwrap } from '@openstream/api-client';
import { Alert, Button, Spinner } from '@openstream/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ChannelLogo, useTimeFormat } from '@/components/live-channel';
import { api } from '@/lib/api';
import { useCatalog } from '@/lib/use-catalog';

const HOURS = 6;
const HOUR = 3_600_000;

/** Grade de programação: canais nas linhas, janela de 6 horas nas colunas. */
export default function GuidePage() {
  const t = useTranslations('live');
  const locale = useLocale();
  const time = useTimeFormat();
  const day = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }),
    [locale],
  );
  const [start, setStart] = useState(() => Math.floor(Date.now() / HOUR) * HOUR);
  const guide = useCatalog(
    () =>
      unwrap(
        api.GET('/v1/live/guide', {
          params: { query: { from: new Date(start).toISOString(), hours: HOURS } },
        }),
      ),
    [start],
  );
  const end = start + HOURS * HOUR;
  const pct = (ms: number) => ((Math.min(Math.max(ms, start), end) - start) / (end - start)) * 100;
  const now = Date.now();

  return (
    <div className="space-y-6">
      <Link href="/ao-vivo" className="text-sm text-muted hover:text-fg">
        ← {t('back')}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">{t('guideTitle')}</h1>
        <div className="flex items-center gap-2 text-sm">
          <Button variant="secondary" onClick={() => setStart((s) => s - HOURS * HOUR)}>
            ← {t('earlier')}
          </Button>
          <span className="px-2 text-muted">
            {day.format(new Date(start))} · {time.format(new Date(start))}–
            {time.format(new Date(end))}
          </span>
          <Button variant="secondary" onClick={() => setStart((s) => s + HOURS * HOUR)}>
            {t('later')} →
          </Button>
        </div>
      </div>
      {guide.status === 'loading' ? (
        <Spinner />
      ) : guide.status === 'error' ? (
        <Alert tone="error">{guide.message}</Alert>
      ) : guide.data.channels.length === 0 ? (
        <p className="py-10 text-center text-muted">{t('empty')}</p>
      ) : (
        <div className="overflow-x-auto rounded-card border border-border">
          <div className="min-w-[56rem]">
            <div className="flex border-b border-border bg-surface text-xs text-muted">
              <div className="w-48 shrink-0 px-3 py-2">{t('channel')}</div>
              <div className="relative flex-1">
                {Array.from({ length: HOURS }, (_, i) => (
                  <span
                    key={i}
                    className="absolute top-2 border-l border-border pl-1"
                    style={{ left: `${(i / HOURS) * 100}%` }}
                  >
                    {time.format(new Date(start + i * HOUR))}
                  </span>
                ))}
              </div>
            </div>
            <ul className="divide-y divide-border">
              {guide.data.channels.map((c) => (
                <li key={c.id} className="flex">
                  <Link
                    href={`/ao-vivo/${c.id}`}
                    className="flex w-48 shrink-0 items-center gap-2 px-3 py-2 text-sm font-medium hover:underline"
                  >
                    <ChannelLogo channel={c} size="sm" />
                    <span className="truncate">{c.name}</span>
                  </Link>
                  <div className="relative h-16 flex-1">
                    {now >= start && now < end && (
                      <span
                        aria-hidden
                        className="absolute inset-y-0 z-10 w-px bg-danger"
                        style={{ left: `${pct(now)}%` }}
                      />
                    )}
                    {c.programs.length === 0 && (
                      <p className="px-3 py-5 text-xs text-muted">{t('noGuide')}</p>
                    )}
                    {c.programs.map((p) => {
                      const s = new Date(p.startsAt).getTime();
                      const e = new Date(p.endsAt).getTime();
                      const airing = now >= s && now < e;
                      return (
                        <div
                          key={p.startsAt}
                          className={`absolute inset-y-1 overflow-hidden rounded border px-2 py-1 text-xs ${airing ? 'border-accent bg-accent/15' : 'border-border bg-surface'}`}
                          style={{ left: `${pct(s)}%`, width: `calc(${pct(e) - pct(s)}% - 2px)` }}
                          title={`${time.format(new Date(s))}–${time.format(new Date(e))} · ${p.title}`}
                        >
                          <p className="truncate font-medium">{p.title}</p>
                          <p className="truncate text-muted">
                            {time.format(new Date(s))}–{time.format(new Date(e))}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
