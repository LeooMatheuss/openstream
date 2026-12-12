import { Logo } from '@openstream/ui';
import Link from 'next/link';

export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_top,_rgba(109,94,252,0.25),_transparent_55%)]">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Logo className="text-xl" />
        <Link
          href="/entrar"
          className="rounded-lg px-4 py-2 text-sm font-semibold hover:bg-surface-2"
        >
          Entrar
        </Link>
      </header>
      <main
        id="conteudo"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 pb-24 text-center"
      >
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">
          Descubra onde assistir. <span className="text-accent">Assista o que é aberto.</span>
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted">
          Uma plataforma open source que reúne o catálogo de vários serviços e reproduz conteúdos de
          domínio público, Creative Commons e produções licenciadas.
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/cadastro"
            className="rounded-lg bg-accent px-6 py-3 font-semibold text-white hover:bg-accent-hover"
          >
            Criar conta
          </Link>
          <Link
            href="/entrar"
            className="rounded-lg border border-border bg-surface-2 px-6 py-3 font-semibold hover:border-muted"
          >
            Já tenho conta
          </Link>
        </div>
      </main>
    </div>
  );
}
