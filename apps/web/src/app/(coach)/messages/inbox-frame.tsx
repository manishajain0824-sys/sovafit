import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadInbox } from './data';
import { loadClientNames, loadGroupRows, loadOpenChatReportCount } from './group-data';
import { MessagesShell } from './inbox';

/** The inbox frame: the lists it needs are read here. Each route group's layout puts it round its pages. */
export async function Inbox({ children }: { children: React.ReactNode }) {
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
