import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ListSkeleton } from '../shell-skeleton';
import { PlansView } from './plans-view';

export const metadata: Metadata = { title: 'Coaching Plans' };

/** Coaching Plans: the coach's saved presentation (or "Start from sample") and the way into the full-screen view. A shell page: the data is read in the browser. */
export default function PlansPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={2} />}>
      <PlansView />
    </Suspense>
  );
}
