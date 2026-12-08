import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, formatWeight, liftsImprovedListBetween, type Database, type IsoDate, type PrKind, type Units } from '@caltracker/shared';
import { firstPageCount, readAll } from '@/lib/coach-home';
import type { ActivityPr } from './activity';
import { awardPrs, COUNT_CHUNK } from './data';

// What each Client overview number is made of (tap a tile on Home). Read only when the coach opens one, in the
// browser with the coach's own token, so RLS and the coach two-step apply. The rules follow coach_home_overview
// (supabase/migrations/20261203500000_coach_home.sql) so the lists add up to the tiles' numbers: active clients
// only (members, not paused), days in the coach's time zone.

type Supabase = SupabaseClient<Database>;
type Range = { from: IsoDate; to: IsoDate };

export type PlannedRow = { id: string; clientId: string; name: string; scheduledOn: IsoDate; logStatuses: readonly string[] };
export type ClientAdherence = { clientId: string; due: number; done: number; missed: { id: string; name: string; scheduledOn: IsoDate }[] };

/**
 * Due and done planned workouts per active client. Due: from `from` to yesterday (or `to`, if earlier), plus today's
 * when done. Done: a completed log of it, or a swap done instead of it (`swapDone`) while no log of its own is in
 * progress. Every active client is listed (nothing due: 0 of 0), lowest adherence first, nothing due last.
 */
export function adherenceByClient(
  planned: readonly PlannedRow[],
  swapDone: ReadonlySet<string>,
  activeIds: ReadonlySet<string>,
  range: Range,
  today: IsoDate,
): ClientAdherence[] {
  const last = range.to < today ? range.to : today;
  const by = new Map<string, ClientAdherence>([...activeIds].map((id) => [id, { clientId: id, due: 0, done: 0, missed: [] }]));
  for (const w of planned) {
    const row = by.get(w.clientId);
    if (!row || w.scheduledOn < range.from || w.scheduledOn > last) continue;
    const done = w.logStatuses.includes('completed') || (!w.logStatuses.includes('in_progress') && swapDone.has(w.id));
    if (!(w.scheduledOn < today || done)) continue;
    row.due += 1;
    if (done) row.done += 1;
    else row.missed.push({ id: w.id, name: w.name, scheduledOn: w.scheduledOn });
  }
  const rate = (r: ClientAdherence) => (r.due === 0 ? 2 : r.done / r.due);
  return [...by.values()]
    .map((r) => ({ ...r, missed: r.missed.sort((a, b) => (a.scheduledOn < b.scheduledOn ? -1 : a.scheduledOn > b.scheduledOn ? 1 : 0)) }))
    .sort((a, b) => rate(a) - rate(b) || b.due - a.due);
}

export type SentForm = { id: string; clientId: string; name: string; status: string; createdAt: string; submittedAt: string | null };

/** Forms sent to active clients (already read for the period): still waiting first, then newest first. */
export function formsSentList(rows: readonly SentForm[], activeIds: ReadonlySet<string>): SentForm[] {
  const back = (f: SentForm) => (f.status === 'submitted' ? 1 : 0);
  return rows.filter((f) => activeIds.has(f.clientId)).sort((a, b) => back(a) - back(b) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

const KIND_RANK: Record<PrKind, number> = { heaviest: 0, reps_at_weight: 1, e1rm: 2 };

/** The lifts improved in the period by active clients, one per lift (its heaviest record), newest first. */
export function prsList(prs: readonly ActivityPr[], activeIds: ReadonlySet<string>, range: Range, timeZone: string): ActivityPr[] {
  const ranked = prs.filter((p) => activeIds.has(p.clientId)).sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
  return liftsImprovedListBetween(ranked, range.from, range.to, timeZone).sort((a, b) => Date.parse(b.achievedAt) - Date.parse(a.achievedAt));
}

/** One format for every row of the New PRs list: "60 kg × 8", "100 kg", "142.5 kg (est. 1RM)". */
export function prDetailValue(p: Pick<ActivityPr, 'kind' | 'valueKg' | 'reps'>, units: Units): string {
  const w = formatWeight(p.valueKg, units);
  if (p.kind === 'e1rm') return `${w} (est. 1RM)`;
  return p.reps ? `${w} × ${p.reps}` : w;
}

/** The instant a day starts in the browser's time zone (the coach's: the overview reads days in it). */
const dayStart = (d: IsoDate) => new Date(`${d}T00:00:00`).toISOString();
const chunks = <T>(ids: readonly T[]) => Array.from({ length: Math.ceil(ids.length / COUNT_CHUNK) }, (_, i) => ids.slice(i * COUNT_CHUNK, (i + 1) * COUNT_CHUNK));

/** The planned workouts of the period (up to today) and which of them were swapped for a workout done instead. */
export async function loadAdherenceParts(supabase: Supabase, workspaceId: string, range: Range, today: IsoDate): Promise<{ planned: PlannedRow[]; swapDone: Set<string> }> {
  const last = range.to < today ? range.to : today;
  if (last < range.from) return { planned: [], swapDone: new Set() };
  const workouts = await readAll(
    (from, to, withCount) =>
      supabase
        .from('workouts')
        .select('id, client_id, name, scheduled_on, workout_logs(status)', firstPageCount(withCount))
        .eq('workspace_id', workspaceId)
        .not('client_id', 'is', null)
        .gte('scheduled_on', range.from)
        .lte('scheduled_on', last)
        .order('scheduled_on')
        .order('id')
        .range(from, to),
    'planned workouts',
    (w) => w.id,
  );
  const planned = workouts.flatMap((w) =>
    w.client_id && w.scheduled_on ? [{ id: w.id, clientId: w.client_id, name: w.name, scheduledOn: w.scheduled_on, logStatuses: w.workout_logs.map((l) => l.status) }] : [],
  );
  const swaps = await Promise.all(
    chunks(planned.map((w) => w.id)).map(async (ids) => {
      const { data, error } = await supabase
        .from('workout_logs')
        .select('replaces_workout_id')
        .in('replaces_workout_id', ids)
        .eq('status', 'completed')
        .in('swap_kind', ['past', 'own']);
      if (error) throw new Error(`Could not load swapped workouts: ${error.message}`);
      return data;
    }),
  );
  return { planned, swapDone: new Set(swaps.flat().flatMap((l) => (l.replaces_workout_id ? [l.replaces_workout_id] : []))) };
}

/** Forms sent to a client to fill in during the period. */
export async function loadSentForms(supabase: Supabase, workspaceId: string, range: Range): Promise<SentForm[]> {
  const rows = await readAll(
    (from, to, withCount) =>
      supabase
        .from('client_forms')
        .select('id, client_id, name, status, created_at, submitted_at', firstPageCount(withCount))
        .eq('workspace_id', workspaceId)
        .eq('filled_by', 'client')
        .gte('created_at', dayStart(range.from))
        .lt('created_at', dayStart(addDays(range.to, 1)))
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    'forms sent',
    (f) => f.id,
  );
  return rows.flatMap((f) => (f.client_id ? [{ id: f.id, clientId: f.client_id, name: f.name, status: f.status, createdAt: f.created_at, submittedAt: f.submitted_at }] : []));
}

/** The PRs set around the period (prsList keeps the period's own) and the names of their exercises. */
export async function loadPeriodPrs(supabase: Supabase, workspaceId: string, range: Range): Promise<{ prs: ActivityPr[]; exerciseNames: Map<string, string> }> {
  // Awards are written when the workout finishes; a day either side is a safe superset of the period.
  const awards = await readAll(
    (from, to, withCount) =>
      supabase
        .from('awards')
        .select('log_id, client_id, result', firstPageCount(withCount))
        .eq('workspace_id', workspaceId)
        .gte('created_at', dayStart(addDays(range.from, -1)))
        .lt('created_at', dayStart(addDays(range.to, 2)))
        .order('created_at', { ascending: false })
        .order('log_id')
        .range(from, to),
    'personal records',
    (a) => a.log_id,
  );
  const prs = awards.flatMap((a) => awardPrs(a.client_id, a.result));
  const names = await Promise.all(
    chunks([...new Set(prs.map((p) => p.exerciseId))]).map(async (ids) => {
      const { data, error } = await supabase.from('exercises').select('id, name').in('id', ids);
      if (error) throw new Error(`Could not load exercise names: ${error.message}`);
      return data;
    }),
  );
  return { prs, exerciseNames: new Map(names.flat().map((e) => [e.id, e.name])) };
}
