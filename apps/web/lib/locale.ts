/** Idiomas da interface do app. O painel administrativo continua só em pt-BR. */
export const LOCALES = ['pt-BR', 'en-US'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'pt-BR';
/** Cookie com o idioma escolhido; não é dado pessoal sensível e não identifica ninguém. */
export const LOCALE_COOKIE = 'os_locale';

export const LOCALE_NAMES: Record<Locale, string> = {
  'pt-BR': 'Português (Brasil)',
  'en-US': 'English',
};

/** Converte um idioma qualquer (pt-BR, pt, en-GB…) em um dos idiomas da interface. */
export function toLocale(value: string | null | undefined): Locale | null {
  const language = value?.trim().split(/[-_]/)[0]?.toLowerCase();
  if (language === 'pt') return 'pt-BR';
  if (language === 'en') return 'en-US';
  return null;
}

/** Cookie primeiro; sem ele, o primeiro idioma suportado do navegador; por fim pt-BR. */
export function resolveLocale(cookie: string | undefined, acceptLanguage: string | null): Locale {
  const fromCookie = toLocale(cookie);
  if (fromCookie) return fromCookie;
  for (const part of acceptLanguage?.split(',') ?? []) {
    const locale = toLocale(part.split(';')[0]);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}
