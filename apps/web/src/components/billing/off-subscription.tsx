'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/** Settings › Subscription says everything about the plan itself, so the banner on top of the other pages isn't shown there. */
export function OffSubscription({ children }: { children: ReactNode }) {
  return usePathname() === '/subscription' ? null : <>{children}</>;
}
