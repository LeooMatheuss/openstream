import { Logo } from '@openstream/ui';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

export default async function Home() {
  const t = await getTranslations('landing');
  return (
    <div className="flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_top,_rgba(109,94,252,0.25),_transparent_55%)]">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Logo className="text-xl" />
        <Link
          href="/entrar"
          className="rounded-lg px-4 py-2 text-sm font-semibold hover:bg-surface-2"
        >
          {t('signIn')}
        </Link>
      </header>
      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 pb-24 text-center"
      >
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">
          {t('headline')} <span className="text-accent">{t('headlineAccent')}</span>
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted">{t('intro')}</p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/cadastro"
            className="rounded-lg bg-accent px-6 py-3 font-semibold text-white hover:bg-accent-hover"
          >
            {t('createAccount')}
          </Link>
          <Link
            href="/entrar"
            className="rounded-lg border border-border bg-surface-2 px-6 py-3 font-semibold hover:border-muted"
          >
            {t('haveAccount')}
          </Link>
        </div>
      </main>
      <footer className="px-6 pb-6 text-center text-xs text-muted">
        <Link href="/retirada" className="hover:text-fg hover:underline">
          {t('takedown')}
        </Link>
      </footer>
    </div>
  );
}
