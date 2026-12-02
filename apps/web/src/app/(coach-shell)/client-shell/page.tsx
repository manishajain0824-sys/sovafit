import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ClientPageSkeleton } from './client-skeleton';
import { ClientShell } from './client-shell';

export const metadata: Metadata = { title: 'Clients' };

/**
 * The client page: /clients/<id> and its tabs (next.config.ts rewrites, worker.ts SHELL_PAGES) all show this one page,
 * built once and the same for everyone; ClientShell reads the address and the client's data in the browser with the
 * coach's own token. (Its own address, /client-shell, names no client: "not found".)
 */
export default function ClientShellPage() {
  return (
    // useSearchParams is only known in the browser: the placeholder until then.
    <Suspense fallback={<ClientPageSkeleton />}>
      {/* A new object each time Next.js renders this page again (router.refresh, a server action that revalidated). */}
      <ClientShell stamp={{}} />
    </Suspense>
  );
}
