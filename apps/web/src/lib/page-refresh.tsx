'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext } from 'react';

// A coach shell page (app/(coach-shell)) reads its data in the browser, so router.refresh() (which re-renders the
// server components) only fetches the same empty shell again. A shell page provides its own reload here instead; the
// components it shares with server-rendered pages ask for whichever applies.

/** Reads the shell page's data again; settles once the new data is on screen (or the read failed). */
type Reload = () => Promise<void>;
const ShellReload = createContext<Reload | null>(null);

/** Wraps a shell page's content. */
export const ShellReloadProvider = ShellReload.Provider;

/** Load the page's data again: the shell page's own reload, else router.refresh() (a server-rendered page). */
export function usePageRefresh(): () => void {
  const router = useRouter();
  const own = useContext(ShellReload);
  return useCallback(() => (own ? void own() : router.refresh()), [own, router]);
}

/**
 * After a server action that revalidates its page, or a router.replace() to the address already open: a
 * server-rendered page already gets its fresh render that way, so this does nothing there; a shell page reads its data
 * again. Await it to keep a button busy until the new data is on screen.
 */
export function useAfterAction(): () => Promise<void> {
  const own = useContext(ShellReload);
  return useCallback(() => (own ? own() : Promise.resolve()), [own]);
}
