import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ListSkeleton } from '../shell-skeleton';
import { LogShell } from './log-shell';

// The tab title names the log once it has loaded (log-shell.tsx); until then, where it sits.
export const metadata: Metadata = { title: 'Clients' };

/**
 * One logged workout (/clients/<id>/logs/<id>, lib/log-shell-paths.ts): planned against actual, comments, and
 * corrections; a workout in progress opens live. A past client's log stays readable. A shell page
 * (app/(coach-shell)/layout.tsx): LogShell reads it in the browser with the coach's own token.
 */
export default function LogPage() {
  return (
    // The address (which log, ?award, ?edit, ?with) is only known in the browser: the skeleton until then.
    <Suspense fallback={<ListSkeleton />}>
      <LogShell />
    </Suspense>
  );
}
