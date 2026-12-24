import { requireCoach } from '@/lib/auth';
import { InboxEmptyPane } from '../empty-pane';

export const metadata = { title: 'Messages' };

/** Beside the inbox on iPad and desktop before a conversation is picked (a phone shows the inbox alone). */
export default async function MessagesPage() {
  await requireCoach();
  return <InboxEmptyPane />;
}
