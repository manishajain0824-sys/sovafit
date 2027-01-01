'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

/** "Retry": loads the page's data again, in place. */
export function RetryButton({ className }: { className?: string | undefined }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className={className} disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? 'Retrying…' : 'Retry'}
    </button>
  );
}
