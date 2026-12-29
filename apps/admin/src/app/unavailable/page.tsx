import type { Metadata } from 'next';
import { TryAgain } from './try-again';

export const metadata: Metadata = { title: 'Try again' };

/** What the proxy shows in a page's place, at that page's own address, while Supabase Auth can't be reached. */
export default function UnavailablePage() {
  return <TryAgain />;
}
