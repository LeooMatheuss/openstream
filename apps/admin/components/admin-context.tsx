'use client';

import type { Schemas } from '@openstream/api-client';
import { createContext, useContext } from 'react';

export type Me = Schemas['MeDto'];
export const AdminContext = createContext<Me | null>(null);

export function useAdmin(): Me & { can: (permission: string) => boolean } {
  const me = useContext(AdminContext);
  if (!me) throw new Error('useAdmin fora do painel');
  return { ...me, can: (p) => me.permissions.includes(p) };
}
