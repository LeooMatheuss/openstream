'use client';

import { ApiError } from '@openstream/api-client';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';

/**
 * Mensagem de erro no idioma da interface. A API responde em português com um `code` estável:
 * em outro idioma, traduz pelo código; sem tradução, usa uma mensagem genérica.
 */
export function useErrorMessage() {
  const t = useTranslations('errors');
  const locale = useLocale();
  return useCallback(
    (error: unknown): string => {
      if (error instanceof ApiError) {
        if (error.code !== 'NETWORK_ERROR' && t.has(`codes.${error.code}`))
          return t(`codes.${error.code}`);
        if (error.code === 'NETWORK_ERROR') return t('network');
        return locale.startsWith('pt') ? error.message : t('generic');
      }
      return t('network');
    },
    [t, locale],
  );
}
