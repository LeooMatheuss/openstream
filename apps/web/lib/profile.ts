'use client';

const KEY = 'openstream.profile';
const CONSENT_KEY = 'openstream.browseSignals';

/** Perfil escolhido neste navegador. A API valida a posse em cada uso. */
export const selectedProfile = {
  get: () => (typeof window === 'undefined' ? null : window.localStorage.getItem(KEY)),
  set: (id: string) => window.localStorage.setItem(KEY, id),
  clear: () => {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(CONSENT_KEY);
  },
};
