import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MountainPage, PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { coachUnits } from '@/lib/coach-units';
import { requireCoach } from '@/lib/auth';
import { loadDrafts, weekText } from '@/lib/insights';
import { createServerSupabase } from '@/lib/supabase/server';
import { DraftView } from './draft-view';

export const metadata: Metadata = { title: 'Weekly check-in' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The weekly check-in draft (I1-10): a summary only the coach sees, a message to edit, and Send / Save draft / Discard. */
export default async function DraftPage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  if (!UUID.test(draftId)) notFound();
  const { workspaceId, userId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [[draft], me] = await Promise.all([loadDrafts(supabase, workspaceId, { id: draftId }), supabase.from('profiles').select('units').eq('id', userId).maybeSingle()]);
  if (!draft) notFound();
  const first = draft.clientName.split(' ')[0] ?? draft.clientName;
  return (
    <MountainPage>
      <PageHeader
        title={`Weekly check-in: ${draft.clientName}`}
        subtitle={`${weekText(draft.weekStart)}. Made Sunday 18:00. Nothing is sent until you press Send.`}
        back={{ href: '/insights', label: 'Insights and alerts' }}
        action={<NotificationBell placement="phone" />}
      />
      <DraftView draft={draft} firstName={first} units={coachUnits(me.data).units} />
    </MountainPage>
  );
}
