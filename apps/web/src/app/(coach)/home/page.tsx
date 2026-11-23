import type { Metadata } from 'next';
import { assessmentStatus, localDateOf, localToday } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { LiveRefresh } from '@/components/live-refresh';
import { renderTime } from '@/lib/live-refresh';
import { loadHomeData } from '@/lib/coach-home';
import { loadFormsToReview } from '@/lib/forms';
import { loadLiveLogs } from '@/lib/home-live';
import { createServerSupabase } from '@/lib/supabase/server';
import { assessmentReasons } from '@/lib/home-attention';
import { loadClientAssessments, loadUnlinkedAssessments } from '../assessments/data';
import { HomeView } from './home-view';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const { workspaceId, firstName, userId } = await requireCoach();
  const supabase = await createServerSupabase();
  const today = localToday('UTC');
  const [data, live, formsToReview, assessmentClients, unlinked] = await Promise.all([
    loadHomeData(supabase, workspaceId, today),
    loadLiveLogs(supabase, workspaceId),
    loadFormsToReview(supabase, workspaceId),
    loadClientAssessments(),
    loadUnlinkedAssessments(),
  ]);
  // Assessments in Needs attention (AS6): Initial not done, Retest 1 due, an in-person one not linked.
  const assessments = assessmentReasons(
    assessmentClients.map((c) => ({
      id: c.id,
      name: `${c.firstName} ${c.lastName}`.trim(),
      joinedOn: c.joinedAt ? localDateOf(c.joinedAt) : null,
      status: assessmentStatus(c.cycles, today),
    })),
    unlinked,
    today,
  );
  return (
    <>
      <LiveRefresh on={[{ table: 'workout_logs', filter: `workspace_id=eq.${workspaceId}` }, { table: 'awards', filter: `workspace_id=eq.${workspaceId}` }, { table: 'client_forms', filter: `workspace_id=eq.${workspaceId}` }]} renderedAt={renderTime()} maxWaitMs={8000} />
      <HomeView coachFirstName={firstName} coachId={userId} data={data} live={live} formsToReview={formsToReview} assessments={assessments} />
    </>
  );
}
