import type { ReactNode } from 'react';
import { AppHeader } from '@/components/app-header';
import { Attribution } from '@/components/attribution';

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppHeader />
      <main id="conteudo" className="mx-auto max-w-6xl px-6 py-10">
        {children}
      </main>
      <Attribution />
    </>
  );
}
