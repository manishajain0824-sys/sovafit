'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext } from 'react';

// A coach shell page (app/(coach-shell)) reads its data in the browser, so router.refresh() (which re-renders the
// server components) only fetches the same empty shell again. A shell page provides its own reload here instead; the
// components it shares with server-rendered pages ask for whichever applies.

const ShellReload = createContext<(() => void) | null>(null);

/** Wraps a shell page's content: `reload` reads the page's data again. */
export const ShellReloadProvider = ShellReload.Provider;

/** Load the page's data again: the shell page's own reload, else router.refresh() (a server-rendered page). */
export function usePageRefresh(): () => void {
  const router = useRouter();
  const own = useContext(ShellReload);
  return useCallback(() => (own ? own() : router.refresh()), [own, router]);
}

/**
 * After a server action that revalidates its page: a server-rendered page already gets its fresh render with the
 * action's answer, so nothing more is needed (no-op); a shell page reloads its data.
 */
export function useAfterAction(): () => void {
  const own = useContext(ShellReload);
  return useCallback(() => own?.(), [own]);
}
