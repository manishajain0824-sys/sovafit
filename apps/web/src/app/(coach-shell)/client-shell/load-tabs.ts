import type { SupabaseClient } from '@supabase/supabase-js';
import {
  cycleView,
  type AssessmentSlot,
  formMinutes,
  formOutline,
  localToday,
  observedFindings,
  strengthExerciseRows,
  thumbPathOf,
  type BillingState,
  type ClientFlag,
  type CycleSummary,
  type Database,
  type IsoDate,
  type StrengthExerciseRow,
  type UnitPrefs,
  type Units,
} from '@caltracker/shared';
import { loadClientWithDetails, type ClientDetails, type ClientRef } from '@/app/(coach)/clients/[clientId]/client';
import type { DocumentRow } from '@/app/(coach)/clients/[clientId]/documents-tab/documents-view';
import { loadFoodWeek, type FoodWeek } from '@/app/(coach)/clients/[clientId]/food-tab/load';
import { validTimeZone, weekFromParam } from '@/app/(coach)/clients/[clientId]/food-tab/week';
import { loadMetricEntries, loadMetricLayouts, loadRequiredMetrics, type MetricLayouts } from '@/app/(coach)/clients/[clientId]/metrics/load';
import { loadProgress, type ProgressData } from '@/app/(coach)/clients/[clientId]/progress/load';
import { loadProgressPhotos, type ProgressPhotosData } from '@/app/(coach)/clients/[clientId]/photos/load';
import {
  loadAssessment,
  loadCycles,
  loadInitialKeys,
  loadLibrary,
  loadTemplates,
  type AssessmentTemplate,
  type LibraryTest,
} from '@/app/(coach)/clients/[clientId]/assessments/load';
import { held } from '@/lib/after-gate';
import { withVersion } from '@/lib/avatar-version';
import { isClientPaused, loadBilling } from '@/lib/billing-read';
import { loadClientFlags } from '@/lib/client-flag-rows';
import { loadClientOverview, type ClientOverview } from '@/lib/client-overview';
import { loadClientStrengthIn } from '@/lib/client-strength';
import { loadEnergy } from '@/lib/energy';
import { loadNutritionTab, type NutritionTabData } from '@/lib/nutrition';
import { loadAutomationRuns, loadCheckinSchedule, pickClientZone, type RunRow, type ScheduleRow } from '@/lib/automations';
import { loadClientForm, loadClientForms, loadFormTemplates, type ClientFormDetail, type ClientFormSummary } from '@/lib/forms';

// The client page's reads (what its server layout and tab pages read), in the browser with the coach's own token: the
// same queries, so RLS and the two-step check (coach_secure_sessions) limit them exactly as before. The workspace is
// the gate's (lib/coach-gate), never the address. Each tab's reads go out alongside the client check rather than
// after it (held: a non-client is "not found", never an error from reads it would not have made).

type Db = SupabaseClient<Database>;
export type ShellCoach = { workspaceId: string; userId: string; units: Units; unitPrefs: UnitPrefs };
export type ClientCheck = Promise<{ client: ClientRef; details: ClientDetails } | null>;

/** The client check: a current or past client of the coach's workspace, or null (lib: loadClientWithDetails). */
export const checkClient = (supabase: Db, coach: ShellCoach, clientId: string): ClientCheck => loadClientWithDetails(supabase, coach.workspaceId, clientId);

/** The bar's photo and the paused notice (the server layout's reads). Each fails soft: initials, no notice. */
export type ClientFrame = { avatarUrl: string | null; billing: BillingState | null; paused: boolean; notificationsOff: boolean; aiOff: boolean };

/**
 * True only when the database says this current client has push notifications off (no phone registered, or every type
 * switched off). Unknown (an error, or null for a non-client) shows no tag: a missing tag is safer than a wrong one.
 */
export async function loadNotificationsOff(supabase: Db, workspaceId: string, clientId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('client_notifications_on', { p_workspace: workspaceId, p_client: clientId });
  return !error && data === false;
}

/** True only when the database says this current client switched Sova off for their data; unknown shows no tag (Sova itself still refuses). */
export async function loadAiOff(supabase: Db, workspaceId: string, clientId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('assistant_client_allowed', { p_workspace: workspaceId, p_client: clientId });
  return !error && data === false;
}

export async function loadClientFrame(supabase: Db, coach: ShellCoach, client: ClientRef): Promise<ClientFrame> {
  const [avatarUrl, billing, notificationsOff, aiOff] = await Promise.all([
    client.avatarPath
      ? supabase.storage
          .from('avatars')
          .createSignedUrl(thumbPathOf(client.avatarPath), 60 * 60)
          .then(({ data, error }) => (error || !data ? null : withVersion(data.signedUrl, client.avatarUpdatedAt)))
          .catch(() => null)
      : Promise.resolve(null),
    // Coach billing step 4: a paused client's page says so (nothing while billing is not enforced).
    client.removedAt === null ? loadBilling(supabase, coach.workspaceId).catch(() => null) : Promise.resolve(null),
    // "Notifications off" tag by the name: a current client only; fails soft (no tag).
    client.removedAt === null ? loadNotificationsOff(supabase, coach.workspaceId, client.id).catch(() => false) : Promise.resolve(false),
    // "Turned off AI" tag by the name: a current client only; fails soft (no tag).
    client.removedAt === null ? loadAiOff(supabase, coach.workspaceId, client.id).catch(() => false) : Promise.resolve(false),
  ]);
  const paused = billing ? await isClientPaused(supabase, coach.workspaceId, client.id, billing).catch(() => false) : false;
  return { avatarUrl, billing, paused, notificationsOff, aiOff };
}

/** Waits for the client check and the reads; null for a non-client (the reads' error is then dropped). */
async function afterCheck<T>(check: ClientCheck, reads: Promise<T>): Promise<{ client: ClientRef; value: T } | null> {
  const [found, value] = await Promise.all([check, held(reads)]);
  return found ? { client: found.client, value: value() } : null;
}

export async function loadOverview(supabase: Db, coach: ShellCoach, clientId: string, check: ClientCheck): Promise<ClientOverview | null> {
  return loadClientOverview(supabase, coach.workspaceId, clientId, check, localToday('UTC'));
}

export async function loadDocuments(supabase: Db, coach: ShellCoach, clientId: string, check: ClientCheck): Promise<DocumentRow[] | null> {
  const read = Promise.resolve(
    supabase
      .from('client_documents')
      .select('id, name, content_type, size_bytes, shared_with_client, created_at')
      .eq('workspace_id', coach.workspaceId)
      .eq('client_id', clientId)
      .order('created_at', { ascending: false }),
  ).then(({ data, error }) => {
    if (error) throw new Error(`Could not load documents: ${error.message}`);
    return data;
  });
  const done = await afterCheck(check, read);
  if (!done) return null;
  return done.value.map((d) => ({
    id: d.id,
    name: d.name,
    kind: d.content_type === 'application/pdf' ? 'PDF' : 'Image',
    sizeBytes: d.size_bytes,
    shared: d.shared_with_client,
    createdAt: d.created_at,
  }));
}

export type FoodData = { monday: IsoDate; week: FoodWeek; clientZone: string | null };

/**
 * Food: one week, "this week" being the coach's own (their browser's zone, which is what the server read from the
 * ct-tz cookie the page saves). Breakfast / Lunch / Dinner / Snack follow the client's own clock.
 */
export async function loadFood(
  supabase: Db,
  coach: ShellCoach,
  clientId: string,
  check: ClientCheck,
  week: string | null,
  zone: string,
): Promise<FoodData | null> {
  const monday = weekFromParam(week ?? undefined, localToday(zone));
  const done = await afterCheck(
    check,
    Promise.all([loadFoodWeek(supabase, coach.workspaceId, clientId, monday), supabase.from('profiles').select('time_zone').eq('id', clientId).maybeSingle()]),
  );
  if (!done) return null;
  const [foodWeek, profile] = done.value;
  return { monday, week: foodWeek, clientZone: validTimeZone(profile.data?.time_zone) };
}

/** Nutrition: the active goal against the coach's numbers, and the goal history. */
export async function loadNutrition(supabase: Db, coach: ShellCoach, clientId: string, check: ClientCheck): Promise<NutritionTabData | null> {
  // The Energy card (E4) must never take the tab down: if its reads fail the rest of the tab still shows.
  const energy = loadEnergy(supabase, coach.workspaceId, clientId).catch(() => null);
  const done = await afterCheck(check, Promise.all([loadNutritionTab(supabase, coach.workspaceId, clientId), energy]));
  return done ? { ...done.value[0], energy: done.value[1] } : null;
}

async function loadCheckinZone(supabase: Db, workspaceId: string, clientId: string): Promise<string | null> {
  const members = await supabase.from('workspace_members').select('user_id, role').eq('workspace_id', workspaceId).in('role', ['owner', 'staff']);
  const ids = [clientId, ...(members.data ?? []).map((m) => m.user_id)];
  const { data } = await supabase.from('profiles').select('id, time_zone').in('id', ids);
  const zone = (id: string) => data?.find((p) => p.id === id)?.time_zone ?? null;
  const of = (role: string) => (members.data ?? []).filter((m) => m.role === role).map((m) => zone(m.user_id));
  return pickClientZone(zone(clientId), of('owner'), of('staff'));
}

export type FormsData = {
  forms: ClientFormSummary[];
  templates: { id: string; name: string; outline: string | null }[];
  /** One form's answers (/forms/<id>), else null. */
  detail: ClientFormDetail | null;
  /** A1: the weekly check-in schedule (null: none yet), the client's time zone and what the automations did for them. */
  checkin: { schedule: ScheduleRow | null; zone: string | null; runs: RunRow[] };
};

/** Forms: the client's forms and the coach's templates (for Send form); with `formId`, that form (null: not found). */
export async function loadForms(supabase: Db, coach: ShellCoach, clientId: string, check: ClientCheck, formId: string | null): Promise<FormsData | null> {
  const done = await afterCheck(
    check,
    Promise.all([
      loadClientForms(supabase, coach.workspaceId, clientId),
      loadFormTemplates(supabase, coach.workspaceId),
      formId ? loadClientForm(supabase, coach.workspaceId, clientId, formId) : Promise.resolve(null),
      loadCheckinSchedule(supabase, coach.workspaceId, clientId),
      loadAutomationRuns(supabase, coach.workspaceId, clientId, 15),
      // Like client_zone() in the database: the client's own zone, else the owner's, else staff's (the next run is scheduled in it).
      loadCheckinZone(supabase, coach.workspaceId, clientId),
    ]),
  );
  if (!done) return null;
  const [forms, templates, detail, schedule, runs, zone] = done.value;
  if (formId && !detail) return null;
  const sendable = templates
    .filter((t) => t.doc)
    .map((t) => ({ id: t.id, name: t.name, outline: t.doc ? `${formOutline(t.doc)} · about ${formMinutes(t.doc)} min` : null }));
  return { forms, templates: sendable, detail, checkin: { schedule, zone, runs } };
}

export type LimitationsData = {
  cycles: CycleSummary[];
  library: LibraryTest[];
  templates: AssessmentTemplate[];
  initialKeys: string[];
  latest: { id: string; slot: AssessmentSlot; assessedOn: string } | null;
  findings: ReturnType<typeof observedFindings>;
  flags: ClientFlag[];
};

/** "Limitations & injuries": the cycle card, the newest finished assessment's findings and the client's flags. */
export async function loadLimitations(supabase: Db, coach: ShellCoach, clientId: string, check: ClientCheck): Promise<LimitationsData | null> {
  const { workspaceId } = coach;
  const done = await afterCheck(
    check,
    Promise.all([loadCycles(supabase, workspaceId, clientId), loadLibrary(supabase), loadTemplates(supabase, workspaceId), loadClientFlags(supabase, workspaceId, [clientId])]),
  );
  if (!done) return null;
  const [cycles, library, templates, flags] = done.value;
  const view = cycleView(cycles);
  const [latest, initialKeys] = await Promise.all([
    // The tab doesn't show who did it, so no second read for the coach's name.
    view.latestDone ? loadAssessment(supabase, workspaceId, clientId, view.latestDone.id, { coachName: false }) : null,
    view.current ? loadInitialKeys(supabase, workspaceId, view.current.id) : [],
  ]);
  const findings = latest ? observedFindings(latest.tests.map((t) => ({ definition: t.definition, status: t.entry.status, results: t.entry.results }))) : [];
  return {
    cycles,
    library,
    templates,
    initialKeys,
    latest: latest ? { id: latest.id, slot: latest.slot, assessedOn: latest.assessedOn } : null,
    findings,
    flags: flags.get(clientId) ?? [],
  };
}

export type MetricsData = {
  entries: Awaited<ReturnType<typeof loadMetricEntries>>;
  layouts: MetricLayouts;
  /** The metrics the coach requires for this client (Client's metrics). */
  required: string[];
  progress: ProgressData;
  photos: ProgressPhotosData;
  strengthRows: StrengthExerciseRow[];
};

/** Metrics: Body (the metric cards), the InBody scan history, then Strength. */
export async function loadMetrics(supabase: Db, coach: ShellCoach, clientId: string, check: ClientCheck): Promise<MetricsData | null> {
  const { workspaceId, units } = coach;
  const done = await afterCheck(
    check,
    Promise.all([
      loadMetricEntries(supabase, workspaceId, clientId),
      loadMetricLayouts(supabase, workspaceId, clientId),
      loadRequiredMetrics(supabase, workspaceId, clientId),
      loadProgress(supabase, workspaceId, clientId),
      loadProgressPhotos(supabase, workspaceId, clientId),
      loadClientStrengthIn(supabase, workspaceId, clientId),
    ]),
  );
  if (!done) return null;
  const [entries, layouts, required, progress, photos, strength] = done.value;
  return { entries, layouts, required, progress, photos, strengthRows: strengthExerciseRows(strength.exercises, units, localToday(strength.timeZone)) };
}

/** Settings: whether the client may swap today's workout (no row yet means off). A past client has none to read. */
export async function loadSettings(supabase: Db, coach: ShellCoach, clientId: string, check: ClientCheck): Promise<{ allowSwap: boolean } | null> {
  const read = Promise.resolve(
    supabase.from('client_settings').select('allow_workout_swap').eq('workspace_id', coach.workspaceId).eq('user_id', clientId).maybeSingle(),
  ).then(({ data, error }) => {
    if (error) throw new Error(`Could not load the client's settings: ${error.message}`);
    return data?.allow_workout_swap ?? false;
  });
  const done = await afterCheck(check, read);
  if (!done) return null;
  return { allowSwap: done.client.removedAt ? false : done.value };
}
