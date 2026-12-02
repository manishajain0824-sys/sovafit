import { localToday } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadLibrary, loadTemplates } from '../clients/[clientId]/assessments/load';
import { loadClientAssessments } from './data';
import { heroClients } from './hero-clients';
import { RunHero } from './run-hero';

/**
 * "Run an assessment" with its data (AS1, AS2): the box at the top of every Assessments tab. The reads are cached per
 * request, so a page that also lists the clients' assessments (the Clients tab) reads them once. Home shows the same
 * box from its own browser reads (app/(coach-shell)/home, lib/home-data.ts).
 */
export async function RunAssessment() {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [clients, library, templates] = await Promise.all([loadClientAssessments(), loadLibrary(supabase), loadTemplates(supabase, workspaceId)]);
  // The server has no time zone for the coach: UTC's day (the lists below use the browser's own day).
  return <RunHero clients={heroClients(clients, localToday('UTC'))} library={library} templates={templates} />;
}
