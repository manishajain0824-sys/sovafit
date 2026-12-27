'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/** The inbox shapes only on the list route (/messages); a thread, a group or the reports page shows nothing while the inbox loads. */
export function ListRouteOnly({ children }: { children: ReactNode }) {
  return usePathname() === '/messages' ? children : null;
}
