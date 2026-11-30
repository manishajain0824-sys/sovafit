import { unstable_rethrow } from 'next/navigation';
import { assessmentStatus, assessmentStatusLabel, cycleView, localToday, nextAssessment } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { ErrorText } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { loadLibrary, loadTemplates } from '../clients/[clientId]/assessments/load';
import { loadClientAssessments } from './data';
import { RunHero, type HeroClient } from './run-hero';
import styles from './assessments.module.css';
import { errorSummary } from '@/lib/error-summary';

/**
 * "Run an assessment" with its data (AS1, AS2): the box at the top of every Assessments tab and on Home (2026-11-28,
 * pinned forms). A server component, so both places load and show it the same way. The reads are cached per request,
 * so a page that also lists the clients' assessments (Home's Needs attention, the Clients tab) reads them once.
 *
 * On Home (`onHome`) it is a plain card (Training now keeps the screen's one gradient), and a failed read shows a line
 * with Retry in its place instead of taking the whole Home down.
 */
export async function RunAssessment({ onHome = false }: { onHome?: boolean }) {
  let loaded: [Awaited<ReturnType<typeof loadClientAssessments>>, Awaited<ReturnType<typeof loadLibrary>>, Awaited<ReturnType<typeof loadTemplates>>];
  try {
    const { workspaceId } = await requireCoach();
    const supabase = await createServerSupabase();
    loaded = await Promise.all([loadClientAssessments(), loadLibrary(supabase), loadTemplates(supabase, workspaceId)]);
  } catch (e) {
    // Next's own signals (redirect to sign-in, notFound, dynamic rendering) must go through untouched.
    unstable_rethrow(e);
    if (!onHome) throw e;
    console.warn(`[home] could not load Run an assessment: ${errorSummary(e)}`);
    return (
      <section className={cx(styles.hero, styles.heroPlain)} aria-labelledby="run-hero-error-title" data-testid="run-hero">
        <h2 id="run-hero-error-title" className={styles.heroTitle}>
          Run an assessment
        </h2>
        <ErrorText code="assessment_box_load_failed" />
        <a href="/home" className={cx('tap-inline', styles.heroError)}>
          Retry
        </a>
      </section>
    );
  }
  const [clients, library, templates] = loaded;
  // The server has no time zone for the coach: UTC's day (the lists below use the browser's own day).
  const today = localToday('UTC');
  const hero: HeroClient[] = clients.map((c) => ({
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    status: assessmentStatusLabel(assessmentStatus(c.cycles, today)),
    next: nextAssessment(c.cycles),
    currentCycleId: cycleView(c.cycles).current?.id ?? null,
  }));
  return <RunHero clients={hero} library={library} templates={templates} plain={onHome} />;
}
