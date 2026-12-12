'use client';

import { ApiError } from '@openstream/api-client';
import { useEffect, useState } from 'react';
import { errorMessage } from './api';

export type Loadable<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string; notFound: boolean }
  | { status: 'ready'; data: T };

/**
 * Carrega dados do catálogo. Sem perfil ativo na sessão (409 PROFILE_NOT_SELECTED), leva à
 * escolha de perfil e volta para a página atual depois.
 */
export function useCatalog<T>(load: () => Promise<T>, deps: unknown[]): Loadable<T> {
  const [state, setState] = useState<Loadable<T>>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    load().then(
      (data) => active && setState({ status: 'ready', data }),
      (error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.code === 'PROFILE_NOT_SELECTED') {
          const next = window.location.pathname + window.location.search;
          window.location.assign(`/perfis?next=${encodeURIComponent(next)}`);
          return;
        }
        setState({
          status: 'error',
          message: errorMessage(error),
          notFound: error instanceof ApiError && error.status === 404,
        });
      },
    );
    return () => {
      active = false;
    };
  }, deps);

  return state;
}

export function formatRuntime(minutes: number | null | undefined): string | null {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

export const OFFER_LABELS: Record<string, string> = {
  flatrate: 'Assinatura',
  free: 'Grátis',
  ads: 'Grátis com anúncios',
  rent: 'Aluguel',
  buy: 'Compra',
};
