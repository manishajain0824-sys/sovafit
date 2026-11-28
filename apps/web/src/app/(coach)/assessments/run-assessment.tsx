import { assessmentStatus, assessmentStatusLabel, cycleView, localToday, nextAssessment } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadLibrary, loadTemplates } from '../clients/[clientId]/assessments/load';
import { loadClientAssessments } from './data';
import { RunHero, type HeroClient } from './run-hero';

/**
 * "Run an assessment" with its data (AS1, AS2): the box at the top of every Assessments tab and on Home (2026-11-28,
 * pinned forms). A server component, so both places load and show it the same way. The reads are cached per request,
 * so a page that also lists the clients' assessments (Home's Needs attention, the Clients tab) reads them once.
 */
export async function RunAssessment() {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [clients, library, templates] = await Promise.all([loadClientAssessments(), loadLibrary(supabase), loadTemplates(supabase, workspaceId)]);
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
  return <RunHero clients={hero} library={library} templates={templates} />;
}
