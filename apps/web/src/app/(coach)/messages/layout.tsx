import { Suspense } from 'react';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadInbox } from './data';
import { loadClientNames, loadGroupRows, loadOpenChatReportCount } from './group-data';
import { MessagesShell } from './inbox';
import { MessagesLoading } from '../loading-screens';

/** The inbox reads its lists here, so the page's frame shows grey shapes (C7) until they arrive. */
export default function MessagesLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<MessagesLoading />}>
      <Inbox>{children}</Inbox>
    </Suspense>
  );
}

async function Inbox({ children }: { children: React.ReactNode }) {
  const { userId, workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [rows, groups, clients, openReports] = await Promise.all([
    loadInbox(supabase, workspaceId, userId),
    loadGroupRows(supabase, workspaceId, userId),
    loadClientNames(supabase, workspaceId),
    loadOpenChatReportCount(supabase, workspaceId),
  ]);
  return (
    <MessagesShell rows={rows} groups={groups} clients={clients} openReports={openReports} userId={userId} workspaceId={workspaceId}>
      {children}
    </MessagesShell>
  );
}
