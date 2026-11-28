import type { Metadata } from 'next';
import { Suspense } from 'react';
import { assessmentStatus, formOutline, localDateOf, localToday } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { LiveRefresh } from '@/components/live-refresh';
import { renderTime } from '@/lib/live-refresh';
import { loadHomeData } from '@/lib/coach-home';
import { loadFlagChanges } from '@/lib/flag-changes';
import { loadFormPins } from '@/lib/form-pins';
import { loadFormTemplates, loadFormsToReview } from '@/lib/forms';
import { loadLiveLogs } from '@/lib/home-live';
import { createServerSupabase } from '@/lib/supabase/server';
import { assessmentReasons } from '@/lib/home-attention';
import { loadClientAssessments, loadUnlinkedAssessments } from '../assessments/data';
import { RunAssessment } from '../assessments/run-assessment';
import { HomeView } from './home-view';
import { PinnedForms } from './pinned-forms';
import styles from './home.module.css';

export const metadata: Metadata = { title: 'Home' };

export default async function HomePage() {
  const { workspaceId, firstName, userId } = await requireCoach();
  const supabase = await createServerSupabase();
  const today = localToday('UTC');
  const [data, live, formsToReview, flagChanges, assessmentClients, unlinked, templates, pins] = await Promise.all([
    loadHomeData(supabase, workspaceId, today),
    loadLiveLogs(supabase, workspaceId),
    loadFormsToReview(supabase, workspaceId),
    // A failed read is not worth an error page: Home shows without them.
    loadFlagChanges(supabase, workspaceId).catch((e: unknown) => {
      console.warn(`[home] ${e instanceof Error ? e.message : 'could not load injury updates'}`);
      return [];
    }),
    loadClientAssessments(),
    loadUnlinkedAssessments(),
    // A failed read leaves the card with a Retry line rather than Home an error page.
    loadFormTemplates(supabase, workspaceId).catch((e: unknown) => {
      console.warn(`[home] ${e instanceof Error ? e.message : 'could not load forms'}`);
      return null;
    }),
    // Like the injury updates: a failed read leaves the card empty rather than Home an error page.
    loadFormPins(supabase, workspaceId, userId).catch((e: unknown) => {
      console.warn(`[home] ${e instanceof Error ? e.message : 'could not load pinned forms'}`);
      return [];
    }),
  ]);
  // Pinned forms (2026-11-28): every form of the workspace (the Edit sheet lists them all), light enough for the page.
  const forms = (templates ?? []).map((t) => ({ id: t.id, name: t.name, outline: t.doc ? formOutline(t.doc) : null }));
  const clients = assessmentClients.map((c) => ({ id: c.id, firstName: c.firstName, lastName: c.lastName, joinedAt: c.joinedAt }));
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
      <HomeView coachFirstName={firstName} coachId={userId} data={data} live={live} formsToReview={formsToReview} flagChanges={flagChanges} assessments={assessments}
        top={
          <div className={styles.topWrap}>
            <div className={styles.top}>
              <Suspense fallback={<div className={styles.heroSkeleton} aria-hidden="true" />}>
                <RunAssessment onHome />
              </Suspense>
              <PinnedForms forms={forms} pins={pins} clients={clients} loadFailed={templates === null} />
            </div>
          </div>
        }
      />
    </>
  );
}
