'use client';

import { useRouter } from 'next/navigation';
import { createContext, useContext } from 'react';

// "Show the latest data" for components on the client page. On the client page's shell
// (app/(coach-shell)/client-shell) the data lives in the browser, so it re-reads it there; elsewhere a server page
// re-renders (router.refresh()), as before.

const Reload = createContext<(() => void) | null>(null);
export const ClientPageRefreshProvider = Reload.Provider;

export function useClientPageRefresh(): () => void {
  const reload = useContext(Reload);
  const router = useRouter();
  return reload ?? (() => router.refresh());
}
