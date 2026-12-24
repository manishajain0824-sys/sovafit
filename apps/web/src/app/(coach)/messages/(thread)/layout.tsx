import { Inbox } from '../inbox-frame';

export default function MessagesThreadLayout({ children }: { children: React.ReactNode }) {
  return <Inbox>{children}</Inbox>;
}
