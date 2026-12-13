import { Logo } from '@openstream/ui';
import { getTranslations } from 'next-intl/server';

/** Mostrada pelo service worker quando o app instalado abre sem conexão. */
export default async function OfflinePage() {
  const t = await getTranslations('pwa');
  return (
    <main
      id="conteudo"
      className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center"
    >
      <Logo className="text-2xl" />
      <h1 className="text-2xl font-bold">{t('offlineTitle')}</h1>
      <p className="max-w-md text-muted">{t('offlineText')}</p>
      {/* Recarregar sem JavaScript: o link leva de volta ao app. */}
      <a
        href="/perfis"
        className="rounded-lg bg-accent px-6 py-3 font-semibold text-white hover:bg-accent-hover"
      >
        {t('retry')}
      </a>
    </main>
  );
}
