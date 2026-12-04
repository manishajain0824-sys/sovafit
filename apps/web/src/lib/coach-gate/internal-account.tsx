'use client';

import { createContext, useContext } from 'react';

/**
 * Whether the signed-in coach is an internal account (public.analytics_internal(), read with the shell's chrome data in
 * app/(coach-shell)/shell-layout.tsx); null until known. Pages use it for features shown to the team first.
 */
export const InternalAccountContext = createContext<boolean | null>(null);

export function useInternalAccount(): boolean | null {
  return useContext(InternalAccountContext);
}
