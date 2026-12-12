import type { Metadata } from 'next';
import { ListSkeleton } from '../shell-skeleton';
import { ScheduleView } from './schedule-view';
import { Suspense } from 'react';

export const metadata: Metadata = { title: 'Schedule' };

/**
 * Schedule: every client's planned workouts for the next 7 days (Home's Upcoming workouts › View schedule). A shell
 * page (app/(coach-shell)/layout.tsx): built once and the same for everyone; the data is read in the browser.
 */
export default function SchedulePage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <ScheduleView />
    </Suspense>
  );
}
