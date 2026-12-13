'use client';

import { Button } from '@openstream/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

/** Registra o service worker (só em produção: em desenvolvimento ele atrapalharia o HMR). */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
  }, []);
  return null;
}

/**
 * Botão "Instalar no computador". Aparece só quando o navegador oferece a instalação
 * (Chrome, Edge e derivados); some quando o app já está instalado ou aberto como app.
 */
export function InstallAppButton() {
  const t = useTranslations('pwa');
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    const update = () =>
      setAvailable(deferred !== null && !window.matchMedia('(display-mode: standalone)').matches);
    update();
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);

  if (!available) return null;
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        const prompt = deferred;
        if (!prompt) return;
        await prompt.prompt();
        await prompt.userChoice;
        deferred = null;
        setAvailable(false);
      }}
    >
      {t('install')}
    </Button>
  );
}
