import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PresentView } from './present-view';

export const metadata: Metadata = { title: 'Coaching Plans' };

/** The full-screen, read-only presentation. Its own look (no sidebar): ShellLayout skips the coach frame for /plans/present. */
export default function PresentPage() {
  return (
    <Suspense fallback={null}>
      <PresentView />
    </Suspense>
  );
}
