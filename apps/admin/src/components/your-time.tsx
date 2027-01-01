'use client';

import { useSyncExternalStore } from 'react';

const noop = () => () => {};

/** " (5:30 am your time)" after a UTC time, in the admin's own zone. Nothing on the server (it only knows UTC). */
export function YourTime({ iso }: { iso: string }) {
  const onClient = useSyncExternalStore(noop, () => true, () => false);
  if (!onClient) return null;
  const text = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso)).toLowerCase();
  return <> ({text.replace(/\s+/g, ' ')} your time)</>;
}
