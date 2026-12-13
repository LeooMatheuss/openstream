import type { MetadataRoute } from 'next';
import { getTranslations } from 'next-intl/server';

/**
 * Manifesto do app instalável (PWA, ADR 0026): no computador, o Open Stream abre em janela própria,
 * com ícone no menu do sistema e atalhos. Segue o idioma escolhido (cookie de idioma).
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const t = await getTranslations('pwa');
  const nav = await getTranslations('nav');
  return {
    id: '/',
    name: 'Open Stream',
    short_name: 'Open Stream',
    description: t('description'),
    start_url: '/perfis',
    scope: '/',
    display: 'standalone',
    display_override: ['window-controls-overlay', 'standalone'],
    orientation: 'any',
    background_color: '#0e0f14',
    theme_color: '#0e0f14',
    categories: ['entertainment'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: nav('home'), url: '/navegar' },
      { name: nav('live'), url: '/ao-vivo' },
      { name: nav('myList'), url: '/minha-lista' },
      { name: nav('search'), url: '/buscar' },
    ],
  };
}
