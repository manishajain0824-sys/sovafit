import type { Metadata } from 'next';
import { Suspense } from 'react';
import { HomeShell } from './home-shell';
import { HomeSkeleton } from './home-skeleton';

export const metadata: Metadata = { title: 'Home' };

/**
 * The coach's Home. A shell page (app/(coach-shell)/layout.tsx): built once and the same for everyone; HomeShell reads
 * the data in the browser with the coach's own token.
 */
export default function HomePage() {
  return (
    // useSearchParams (?needs=) is only known in the browser: the skeleton until then.
    <Suspense fallback={<HomeSkeleton />}>
      <HomeShell />
    </Suspense>
  );
}
