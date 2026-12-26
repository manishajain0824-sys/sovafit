import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { GroupConversation } from '../../group-conversation';
import { loadGroupDetail } from '../../group-data';

export const metadata = { title: 'Messages' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function GroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const { userId, workspaceId, firstName, lastName } = await requireCoach();
  const { groupId } = await params;
  if (!UUID.test(groupId)) notFound();
  const group = await loadGroupDetail(await createServerSupabase(), workspaceId, groupId);
  if (!group) notFound();
  return <GroupConversation key={group.id} group={group} workspaceId={workspaceId} me={userId} myName={`${firstName} ${lastName}`.trim()} />;
}
