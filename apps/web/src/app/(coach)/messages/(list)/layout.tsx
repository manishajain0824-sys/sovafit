import { Suspense } from 'react';
import { MessagesLoading } from '../../loading-screens';
import { Inbox } from '../inbox-frame';

/** The inbox list route: grey shapes (C7) while its lists load. Thread routes wait for their data instead, so a missing conversation still answers 404. */
export default function MessagesListLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<MessagesLoading />}>
      <Inbox>{children}</Inbox>
    </Suspense>
  );
}
