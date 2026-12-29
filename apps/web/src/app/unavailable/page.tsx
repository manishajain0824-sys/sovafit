import type { Metadata } from 'next';
import { TryAgainPanel } from './try-again-panel';

export const metadata: Metadata = { title: 'Try again' };

/**
 * What the proxy shows in a page's place, at that page's own address, while Supabase Auth can't be reached
 * (lib/supabase/middleware.ts): nobody knows then whether the visitor is signed in, so the page stays shut.
 */
export default function UnavailablePage() {
  return <TryAgainPanel />;
}
