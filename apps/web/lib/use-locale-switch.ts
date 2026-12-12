'use client';

import { useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { LOCALE_COOKIE, toLocale } from './locale';

/** Grava o idioma da interface; devolve o idioma aplicado ou `null` se não for suportado. */
export function writeLocaleCookie(value: string | null | undefined) {
  const locale = toLocale(value);
  if (locale)
    document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  return locale;
}

/**
 * Aplica o idioma do perfil ou da conta à interface: grava o cookie e, se mudou, recarrega as
 * mensagens do servidor.
 */
export function useApplyLocale() {
  const current = useLocale();
  const router = useRouter();
  return useCallback(
    (value: string | null | undefined) => {
      const locale = writeLocaleCookie(value);
      if (!locale) return false;
      if (locale === current) return false;
      router.refresh();
      return true;
    },
    [current, router],
  );
}
