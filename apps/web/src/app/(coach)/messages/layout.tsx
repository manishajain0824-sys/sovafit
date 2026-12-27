import { Suspense } from 'react';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadInbox } from './data';
import { loadClientNames, loadGroupRows, loadOpenChatReportCount } from './group-data';
import { MessagesShell } from './inbox';
import { MessagesLoading } from '../loading-screens';
import { ListRouteOnly } from './loading-pick';

/** The inbox reads its lists here, so the list route shows grey shapes (C7) until they arrive. One layout for every messages route: opening a conversation keeps the inbox (filter, scroll, focus) as it was. */
export default function MessagesLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <ListRouteOnly>
          <MessagesLoading />
        </ListRouteOnly>
      }
    >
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
