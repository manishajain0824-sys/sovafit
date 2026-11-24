import { assessmentNeedsSomething, assessmentStatus, assessmentStatusLabel, cycleView, localToday, nextAssessment } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadLibrary, loadTemplates } from '../clients/[clientId]/assessments/load';
import { loadClientAssessments, loadInPersonGroups } from './data';
import { RunHero, type HeroClient } from './run-hero';
import { AssessmentsTabs, type AssessmentsTab } from './tabs';

/**
 * The top of every Assessments tab (AS2, AS3 note: "it stays on top of every tab"): "Run an assessment", then the tab
 * row. A server component, so each tab page (and the Corrective and Forms views that render it in their `tabs` slot)
 * gets it the same way.
 */
export async function AssessmentsTop({ current }: { current: AssessmentsTab }) {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [clients, people, library, templates] = await Promise.all([loadClientAssessments(), loadInPersonGroups(), loadLibrary(supabase), loadTemplates(supabase, workspaceId)]);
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
  const needs = clients.filter((c) => assessmentNeedsSomething(assessmentStatus(c.cycles, today))).length;
  return (
    <>
      <RunHero clients={hero} library={library} templates={templates} />
      <AssessmentsTabs current={current} counts={{ clients: needs, inPerson: people.length }} />
    </>
  );
}
