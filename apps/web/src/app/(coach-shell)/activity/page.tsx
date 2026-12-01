import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ListSkeleton } from '../shell-skeleton';
import { ActivityView } from './activity-view';

export const metadata: Metadata = { title: 'Activity' };

/**
 * Activity: every finished workout in the workspace, newest first. A shell page (app/(coach-shell)/layout.tsx): built
 * once and the same for everyone; ActivityView reads the feed in the browser with the coach's own token.
 */
export default function ActivityPage() {
  return (
    // useSearchParams (?client, ?page) is only known in the browser: the skeleton until then.
    <Suspense fallback={<ListSkeleton />}>
      <ActivityView />
    </Suspense>
  );
}
