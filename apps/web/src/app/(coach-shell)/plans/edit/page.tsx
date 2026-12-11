import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ListSkeleton } from '../../shell-skeleton';
import { EditView } from './edit-view';

export const metadata: Metadata = { title: 'Edit Coaching Plans' };

/** The coach-only editor for the saved presentation. A shell page: the data is read in the browser. */
export default function EditPlansPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={3} />}>
      <EditView />
    </Suspense>
  );
}
