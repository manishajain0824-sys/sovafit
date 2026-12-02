import type { SupabaseClient } from '@supabase/supabase-js';
import { assessmentStatus, errorSummary, formOutline, localDateOf, localToday, type Database } from '@caltracker/shared';
import type { AssessmentTemplate, LibraryTest } from '@/app/(coach)/clients/[clientId]/assessments/load';
import { loadLibrary, loadTemplates } from '@/app/(coach)/clients/[clientId]/assessments/load';
import { heroClients } from '@/app/(coach)/assessments/hero-clients';
import type { HeroClient } from '@/app/(coach)/assessments/run-hero';
import type { PinForm } from '@/app/(coach-shell)/home/pinned-forms';
import type { PickClient } from '@/components/forms/client-pick';
import { readClientAssessments, readUnlinkedAssessments } from '@/lib/assessment-reads';
import { loadHomeData, type HomeData } from '@/lib/coach-home';
import { loadFlagChanges, type FlagChangeRow } from '@/lib/flag-changes';
import { loadFormPins } from '@/lib/form-pins';
import { loadFormTemplates, loadFormsToReview, type SubmittedForm } from '@/lib/forms';
import { assessmentReasons, type HomeReason } from '@/lib/home-attention';
import { loadLiveLogs, type LiveLog } from '@/lib/home-live';

// Home's data (app/(coach-shell)/home), read in the browser with the coach's own token: row-level security limits
// every query to the coach's workspace, and the database refuses the token until the session has been vouched for
// (two-step, lib/coach-gate). The same queries and rules the page ran on the server before it became a shell.

export type HomeLoad = {
  data: HomeData;
  live: LiveLog[];
  formsToReview: SubmittedForm[];
  flagChanges: FlagChangeRow[];
  assessments: { clientId: string; reason: HomeReason }[];
  /** "Run an assessment": null when its reads failed (the box shows Retry instead of Home an error page). */
  hero: { clients: HeroClient[]; library: LibraryTest[]; templates: AssessmentTemplate[] } | null;
  forms: PinForm[];
  pins: string[];
  clients: PickClient[];
  formsFailed: boolean;
};

export async function loadHome(
  supabase: SupabaseClient<Database>,
  { workspaceId, userId }: { workspaceId: string; userId: string },
): Promise<HomeLoad> {
  // As on the server: UTC's day for the reads' window and the assessment reasons (the lists use the browser's day).
  const today = localToday('UTC');
  const [data, live, formsToReview, flagChanges, assessmentClients, unlinked, templates, pins, heroParts] = await Promise.all([
    loadHomeData(supabase, workspaceId, today),
    loadLiveLogs(supabase, workspaceId),
    loadFormsToReview(supabase, workspaceId),
    // A failed read is not worth an error page: Home shows without them.
    loadFlagChanges(supabase, workspaceId).catch((e: unknown) => {
      console.warn(`[home] could not load injury updates: ${errorSummary(e)}`);
      return [];
    }),
    readClientAssessments(supabase, workspaceId),
    readUnlinkedAssessments(supabase, workspaceId),
    // A failed read leaves the card with a Retry line rather than Home an error page.
    loadFormTemplates(supabase, workspaceId).catch((e: unknown) => {
      console.warn(`[home] could not load forms: ${errorSummary(e)}`);
      return null;
    }),
    // Like the injury updates: a failed read leaves the card empty rather than Home an error page.
    loadFormPins(supabase, workspaceId, userId).catch((e: unknown) => {
      console.warn(`[home] could not load pinned forms: ${errorSummary(e)}`);
      return [];
    }),
    Promise.all([loadLibrary(supabase), loadTemplates(supabase, workspaceId)]).catch((e: unknown) => {
      console.warn(`[home] could not load Run an assessment: ${errorSummary(e)}`);
      return null;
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
  const hero = heroParts ? { clients: heroClients(assessmentClients, today), library: heroParts[0], templates: heroParts[1] } : null;
  return { data, live, formsToReview, flagChanges, assessments, hero, forms, pins, clients, formsFailed: templates === null };
}
