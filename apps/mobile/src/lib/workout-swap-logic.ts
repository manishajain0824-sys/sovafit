// Swap today's workout (mockup approved 2026-11-29): when the Swap button and "+ Log a workout not on the plan" show,
// and which of today's planned workouts have been swapped. Pure (no React, storage or network), so it is unit tested.
import {
  countExercises,
  logFromCoachPlan,
  logSetCount,
  swapLogEmpty,
  parseWorkoutDocLenient,
  parseWorkoutLogDocLenient,
  swapLogFromPast,
  type ExerciseUsable,
  type LogStatus,
  type LogSwap,
  type PlannedSwapKind,
  type SetRange,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { within, type FinishedNote, type LogSource, type WorkoutStatus } from './active-log-logic';
import { planTotals } from './workouts-plan';

/**
 * The Swap button beside a planned workout's name: only when the coach allows swapping, only for today's workout
 * (never a later or earlier day), and only while it is still open (not started, done or already swapped).
 */
export function swapButtonVisible(p: {
  allowSwap: boolean;
  scheduledOn: string;
  today: string;
  status: WorkoutStatus | null;
  swapped: boolean;
}): boolean {
  return p.allowSwap && p.scheduledOn === p.today && p.status === null && !p.swapped;
}

/**
 * Whether a planned workout has anything to swap to (workout swap, head coach 8 Dec 2026): the coach's switch on (any
 * workout in their program), or at least one alternate the coach added for that day. Feeds swapButtonVisible's
 * allowSwap, so the Swap button shows only when there is a choice.
 */
export function hasSwapChoice(allowSwap: boolean, alternates: readonly unknown[] | undefined): boolean {
  return allowSwap || (alternates?.length ?? 0) > 0;
}

/** An alternate the coach added for the planned workout's program day (swap_alternates): a library workout. */
export type SwapAlternate = { workoutId: string; id: string; name: string; exerciseCount: number };

/** swap_alternates rows as SwapAlternates, grouped by planned workout (in the coach's order); junk rows are dropped. */
export function alternatesByWorkout(rows: readonly unknown[] | null): Record<string, SwapAlternate[]> {
  const out: Record<string, SwapAlternate[]> = {};
  for (const raw of rows ?? []) {
    if (typeof raw !== 'object' || raw === null) continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.workout_id !== 'string' || typeof r.alternate_id !== 'string' || typeof r.name !== 'string') continue;
    const count = typeof r.exercise_count === 'number' ? r.exercise_count : 0;
    (out[r.workout_id] ??= []).push({ workoutId: r.workout_id, id: r.alternate_id, name: r.name, exerciseCount: count });
  }
  return out;
}

/** One workout of the client's program for "From your program" (one per program workout, its copy nearest today). */
export type ProgramChoice = { id: string; name: string; day: number; exerciseCount: number; sourceWorkoutId: string | null };

/** A client copy of a program workout, as read for "From your program". */
export type ProgramCopyRow = {
  id: string;
  name: string;
  source_workout_id: string | null;
  planned_on: string | null;
  scheduled_on: string | null;
  exercise_count: number;
};

/**
 * "From your program" (switch on): one choice per workout of the program (by its library workout), leaving out the
 * planned one itself and every copy of the same program workout. Each uses its copy nearest today (the next one on or
 * after today, else the latest before), and says its program day ("Day 3": the day of the week of the program,
 * counted from the assignment's start). Ordered by program day, then name.
 */
export function programSwapChoices(
  rows: readonly ProgramCopyRow[],
  planned: { id: string; sourceWorkoutId: string | null },
  startDate: string,
  today: string,
): ProgramChoice[] {
  const best = new Map<string, ProgramCopyRow>();
  const dateOf = (r: ProgramCopyRow) => r.planned_on ?? r.scheduled_on ?? '';
  // Nearer today wins: any copy on or after today (the soonest) over one before it (the latest).
  const nearer = (a: string, b: string) => (a >= today ? b < today || a < b : b < today && a > b);
  for (const r of rows) {
    if (r.id === planned.id) continue;
    if (planned.sourceWorkoutId !== null && r.source_workout_id === planned.sourceWorkoutId) continue;
    if (!dateOf(r)) continue;
    const key = r.source_workout_id ?? r.id;
    const had = best.get(key);
    if (!had || nearer(dateOf(r), dateOf(had))) best.set(key, r);
  }
  const dayOf = (d: string) => {
    const diff = Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000);
    return (((diff % 7) + 7) % 7) + 1;
  };
  return [...best.values()]
    .map((r) => ({ id: r.id, name: r.name, day: dayOf(dateOf(r)), exerciseCount: r.exercise_count, sourceWorkoutId: r.source_workout_id }))
    .sort((a, b) => a.day - b.day || a.name.localeCompare(b.name));
}

/**
 * "From your program" without the workouts already under "Your coach's picks for today" (an alternate is a library
 * workout; a program copy of it has it as its source), so no workout shows twice.
 */
export function withoutAlternates(program: readonly ProgramChoice[], alternates: readonly { id: string }[]): ProgramChoice[] {
  const picked = new Set(alternates.map((a) => a.id));
  return program.filter((p) => p.sourceWorkoutId === null || !picked.has(p.sourceWorkoutId));
}

/** "1 exercise", "6 exercises". */
export const exerciseCountLabel = (n: number): string => `${n} ${n === 1 ? 'exercise' : 'exercises'}`;

/**
 * "+ Log a workout not on the plan" (Workouts) and "+ Add a workout" (today's rest day): this build shows them only
 * when the coach allows swapping. Older builds keep showing them (the server never blocks them).
 */
export const logUnplannedVisible = (allowSwap: boolean): boolean => allowSwap;

/**
 * Where the Workouts tab offers a workout that isn't planned (approved 24 Dec 2026): on today's rest day and on a coming
 * one, "+ Add a workout" on the day's card; on every other day the "Add a Different Workout" pill lower down. Never both,
 * and neither when the coach doesn't allow swapping. `rest`: the day is loaded and has nothing planned, added or logged.
 * `canAdd`: a workout can be put on that coming day (canAddTo); a coming rest day without it has neither. `onlyAdded`: all
 * it has is what the client added to it; a coming one then has neither, as drawn.
 */
export function addWorkoutPlace(day: { selected: string; today: string; rest: boolean; allowSwap: boolean; canAdd?: boolean; onlyAdded?: boolean }): 'card' | 'pill' | null {
  if (!logUnplannedVisible(day.allowSwap)) return null;
  if (day.rest && (day.selected === day.today || day.canAdd)) return 'card';
  return (day.rest || day.onlyAdded) && day.selected > day.today ? null : 'pill';
}

/** A log done instead of a planned workout, as the phone knows it. */
export type SwapLog = { logId: string; name: string; kind: LogSwap['kind']; status: Exclude<LogStatus, 'discarded'> };

/** One of the client's swap logs as read from the server (workout_logs.replaces_workout_id is set). */
export type ServerSwapLog = { id: string; name: string; replacesWorkoutId: string; swapKind: LogSwap['kind']; status: LogStatus };

/**
 * Per planned workout id: the log done instead of it, from the server's logs, the notes of the ones finished on this
 * phone (`finished`: the server's swap logs are never saved on the phone, so after the upload cleared the phone's
 * copy, and after any restart with no signal, the note is what keeps the planned card from offering its workout
 * again), the finished ones still waiting to upload, and
 * the phone's own log (which wins: it may be newer). A discarded swap gives the planned workout back.
 */
export function swapsByWorkout(
  server: readonly ServerSwapLog[],
  local: WorkoutLogDoc | null,
  pending: readonly WorkoutLogDoc[] = [],
  finished: readonly FinishedNote[] = [],
): Record<string, SwapLog> {
  const out: Record<string, SwapLog> = {};
  const put = (workoutId: string, logId: string, name: string, kind: LogSwap['kind'], status: LogStatus) => {
    if (status === 'discarded') {
      if (out[workoutId]?.logId === logId) delete out[workoutId];
      return;
    }
    out[workoutId] = { logId, name, kind, status };
  };
  for (const l of server) put(l.replacesWorkoutId, l.id, l.name, l.swapKind, l.status);
  for (const n of finished) if (n.swap) put(n.swap.replacesWorkoutId, n.logId, n.swap.name, n.swap.kind, 'completed');
  for (const l of [...pending, ...(local ? [local] : [])]) {
    if (l.swap) put(l.swap.replacesWorkoutId, l.id, l.name, l.swap.kind, l.status);
  }
  return out;
}

/**
 * The swap logs on the phone that have ended (finished or discarded), and whether one that was here last time has
 * left it: its upload has cleared it, so the server's swap logs are read again. Without that read the planned card
 * waited for the next visit to the screen to learn what the server now has.
 */
export function endedSwapLogs(was: readonly string[], local: WorkoutLogDoc | null, pending: readonly WorkoutLogDoc[]): { ended: string[]; left: boolean } {
  const here = [...pending, ...(local ? [local] : [])];
  const ids = new Set(here.map((l) => l.id));
  return { ended: here.filter((l) => l.swap && l.status !== 'in_progress').map((l) => l.id), left: was.some((id) => !ids.has(id)) };
}

/** The planned card's line once swapped: "Swapped for Monday Upper" or "You built your own: Hotel gym". */
export function swappedLine(swap: SwapLog): string {
  return swap.kind === 'own' ? `You built your own: ${swap.name}` : `Swapped for ${swap.name}`;
}

/**
 * The sheet's line under its title. With swap-without-start on (#168), a pick only changes today's card and starts on
 * Start; with it off (every non-internal client for now, #169), a pick starts at once, so the line is the one from
 * before #168.
 */
export function swapSheetIntro(plannedName: string, withoutStart = true): string {
  return withoutStart
    ? `Pick a workout to do instead of ${plannedName}. It starts when you tap Start workout.`
    : `${plannedName} stays on today as “Swapped”, and your coach can see what you did instead.`;
}

/**
 * The sheet's title and line under it. With a planned workout it swaps that one; with none (null: a rest day's "+ Add a
 * workout", or Workouts' "+ Log a workout not on the plan") the same choices log an extra workout and nothing is
 * marked "Swapped".
 */
export function swapSheetCopy(
  plannedName: string | null,
  withoutStart = true,
): { title: string; intro: string; back: string } {
  return plannedName === null
    ? { title: 'Log a workout', intro: 'Start one from your coach or repeat one you did. Your coach can see what you did.', back: 'Back to choices' }
    : { title: 'Swap today’s workout', intro: swapSheetIntro(plannedName, withoutStart), back: 'Back to swap choices' };
}

/**
 * What "Build my own" starts from, and its analytics variant: a blank log named `name`, instead of the planned workout
 * `replacesWorkoutId` (Swap), or with null an ordinary unplanned log (nothing replaced, nothing marked Swapped).
 */
export function blankStart(name: string, replacesWorkoutId: string | null): { source: LogSource; variant: 'empty' | 'swap_own' } {
  return replacesWorkoutId === null
    ? { source: name, variant: 'empty' }
    : { source: { build: (makeId, at) => swapLogEmpty(name, replacesWorkoutId, makeId, at) }, variant: 'swap_own' };
}

/** Same for "Do a past workout": `past` done again, instead of `replacesWorkoutId` (Swap) or, with null, as an extra. */
export function pastStart(
  past: WorkoutLogDoc,
  replacesWorkoutId: string | null,
  usable: ExerciseUsable,
): { source: LogSource; variant: 'repeat_past' | 'swap_past' } {
  return {
    source: { build: (makeId, at) => swapLogFromPast(past, replacesWorkoutId, makeId, at, usable) },
    variant: replacesWorkoutId === null ? 'repeat_past' : 'swap_past',
  };
}

/**
 * Same for "From your coach" / "Coach’s version": the coach's `plan` as written, done today, instead of `replacesWorkoutId`
 * (Swap) or, with null, as an extra.
 */
export function coachPlanStart(plan: WorkoutDoc, replacesWorkoutId: string | null): { source: LogSource; variant: 'coach_plan' | 'swap_coach_plan' } {
  return {
    source: { build: (makeId, at) => logFromCoachPlan(plan, replacesWorkoutId, makeId, at) },
    variant: replacesWorkoutId === null ? 'coach_plan' : 'swap_coach_plan',
  };
}

/** Reads the client_settings row (or its absence) as the switch: off unless the coach turned it on. */
export function allowSwapFrom(row: { allow_workout_swap?: unknown } | null): boolean {
  return row?.allow_workout_swap === true;
}

/** The saved copy of the switch, for reading without signal: true / false, or null when there is none (or it's junk). */
export function parseCachedAllowSwap(raw: string | null): boolean | null {
  return raw === 'true' ? true : raw === 'false' ? false : null;
}

/**
 * The save's exercise rule (exercise_usable_in), from the exercises the client can read: a built-in (no workspace) or a
 * custom exercise of the workspace they are a client of now. Anything else (deleted, or an earlier coach's) is not.
 */
export function usableFrom(rows: readonly { id: string; workspace_id: string | null }[], workspaceId: string): (id: string) => boolean {
  const ok = new Set(rows.filter((e) => e.workspace_id === null || e.workspace_id === workspaceId).map((e) => e.id));
  return (id) => ok.has(id);
}

// Swap without starting it (spec 2026-12-02): the workout picked in the sheet is stored on the server (planned_swaps)
// and today's card shows it, with Undo on the Swap page until it closes.

/** The workout chosen for a planned workout, not started yet: a past log ('past') or a coach workout ('coach'). */
export type PlannedSwap = { workoutId: string; sourceKind: PlannedSwapKind; sourceId: string; name: string };

export type PreviewRoute = { pathname: '/plan/[id]'; params: { id: string; swapFor: string; source?: 'past' } };

/**
 * Where a card showing the workout chosen instead opens: the preview of a coach's workout, or of the past one (its
 * log's plan, source=past). Never the finished summary (that is View summary); an alternate has no preview (null).
 */
export function chosenPreviewRoute(plannedId: string, s: Pick<PlannedSwap, 'sourceKind' | 'sourceId'>): PreviewRoute | null {
  if (s.sourceKind === 'coach') return { pathname: '/plan/[id]', params: { id: s.sourceId, swapFor: plannedId } };
  if (s.sourceKind === 'past') return { pathname: '/plan/[id]', params: { id: s.sourceId, swapFor: plannedId, source: 'past' } };
  return null;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** A planned_swaps row (or set_planned_swap's answer) as a PlannedSwap; anything malformed is null. */
export function plannedSwapFromRow(row: unknown): PlannedSwap | null {
  if (typeof row !== 'object' || row === null) return null;
  const r = row as Record<string, unknown>;
  const kind = r.source_kind;
  if (!isText(r.workout_id) || !isText(r.source_id) || typeof r.name !== 'string') return null;
  if (kind !== 'past' && kind !== 'coach' && kind !== 'alternate') return null;
  return { workoutId: r.workout_id, sourceKind: kind, sourceId: r.source_id, name: r.name };
}

/**
 * What a planned workout's card shows: its own log ('own': started or done), else a log done instead of it
 * ('swap-log', which always wins over a stored swap), else the workout chosen for it, only on its own day ('planned').
 */
export function cardSwapState(p: {
  status: WorkoutStatus | null;
  swapLog: SwapLog | null;
  planned: PlannedSwap | null;
  scheduledOn: string;
  today: string;
}): 'own' | 'swap-log' | 'planned' {
  if (p.status !== null) return 'own';
  if (p.swapLog !== null) return 'swap-log';
  return p.planned !== null && p.scheduledOn === p.today ? 'planned' : 'own';
}

/** Whether the server said the workout to swap in is gone (set_planned_swap's own words), rather than any other failure. */
export function pickedWorkoutGone(e: unknown): boolean {
  const { code, message } = (typeof e === 'object' && e !== null ? e : {}) as { code?: unknown; message?: unknown };
  return code === '42501' && typeof message === 'string' && message.endsWith("That workout isn't yours to swap in");
}

/** MJ's words, 24 Dec 2026. */
export const PICK_GONE = 'That workout isn’t available any more.';

/** What a failed pick, or its Undo, says: gone for good, or worth another try. */
export function pickFailure(e: unknown, undoing: boolean): string {
  if (pickedWorkoutGone(e)) return PICK_GONE;
  return undoing ? 'Couldn’t undo. Check your connection and try again.' : 'Couldn’t swap. Check your connection and try again.';
}

/** Stores each pick; one that fails doesn't stop the others. Throws a failure worth another try before a workout that is gone. */
export async function storePicks(picks: readonly PlannedSwap[], store: (s: PlannedSwap) => Promise<void>): Promise<void> {
  const failures: unknown[] = [];
  for (const s of picks) await store(s).catch((e: unknown) => failures.push(e));
  if (failures.length > 0) throw failures.find((e) => !pickedWorkoutGone(e)) ?? failures[0];
}

/** What Undo does: put the swap that was there before back, or with none clear the stored swap. */
export function undoTarget(previous: PlannedSwap | null): { kind: 'clear' } | { kind: 'set'; swap: PlannedSwap } {
  return previous === null ? { kind: 'clear' } : { kind: 'set', swap: previous };
}

/** A pick in the sheet: the planned workout itself (going back to it) clears the stored swap; anything else stores it. */
export function swapPickAction(plannedId: string, pick: { kind: 'coach' | 'past' | 'alternate'; id: string }): 'clear' | 'set' {
  return pick.kind === 'coach' && pick.id === plannedId ? 'clear' : 'set';
}

/**
 * The coach workout the sheet leaves out: the planned one while nothing is chosen; once something is, the chosen coach
 * workout (none for a past one), so the original planned workout shows to go back to.
 */
export function pickerExcludeId(plannedId: string, current: PlannedSwap | null): string | null {
  if (current === null) return plannedId;
  return current.sourceKind === 'coach' ? current.sourceId : null;
}

/**
 * The workout the Swap page swaps: the one it was opened for, or, once that moved to another day, today's new one (null:
 * today became a rest day). `todayIds` are the planned workouts on today now.
 */
export function swapTargetId(todayIds: readonly string[], openedFor: string): string | null {
  return todayIds.includes(openedFor) ? openedFor : (todayIds[0] ?? null);
}

/**
 * The Swap page's bottom button and the line under it. Something picked: that swap. Nothing: what to pick, or Done once a
 * swap was made. The coach isn't told of a day trade, so that line shows for a workout only.
 */
export function swapPageFooter(p: {
  /** The words of the picked day (dayTradeWords), or null. */
  day: { button: string; line: string } | null;
  /** The picked workout's name, or null. */
  workout: string | null;
  /** Swaps made since the page opened. */
  swaps: number;
  /** Some day can trade places with another. */
  daysOffered: boolean;
  withoutStart: boolean;
}): { button: string; line: string; enabled: boolean; done: boolean } {
  const coach = 'Your coach will see that you swapped.';
  if (p.day) return { ...p.day, enabled: true, done: false };
  if (p.workout !== null) return { button: `Swap to ${p.workout}`, line: coach, enabled: true, done: false };
  const done = p.swaps > 0;
  return {
    button: done ? 'Done' : p.daysOffered ? 'Pick a day or a workout' : 'Pick a workout above',
    line: p.withoutStart && (done || p.daysOffered) ? 'Nothing starts until you tap Start workout.' : coach,
    enabled: done,
    done,
  };
}

/** What today's card shows for a chosen workout: its name, and its counts once its source is read (else null / []). */
export type SwapCardView = { name: string; exercises: number | null; sets: SetRange | null; exerciseIds: string[] };

/** The chosen workout as read: the coach's workout, or the past log with the exercises the client can still log. */
export type SwapSource = { kind: 'coach'; doc: WorkoutDoc } | { kind: 'past'; log: WorkoutLogDoc; usable: ExerciseUsable };

/**
 * The card for a chosen workout. A coach workout counts as its plan does (planTotals); a past one as it would start
 * (swapLogFromPast: exercises that can no longer be logged are dropped). Not read yet, or gone: the name only.
 */
export function swapCardView(swap: PlannedSwap, source: SwapSource | null): SwapCardView {
  if (source === null) return { name: swap.name, exercises: null, sets: null, exerciseIds: [] };
  if (source.kind === 'coach') {
    const t = planTotals(source.doc);
    return { name: swap.name, exercises: t.exercises, sets: t.sets, exerciseIds: source.doc.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)) };
  }
  // Ids and time are throwaway: only the shape is counted.
  let n = 0;
  const log = swapLogFromPast(source.log, null, () => `swap-card-${++n}`, source.log.finishedAt ?? source.log.startedAt, source.usable);
  return {
    name: swap.name,
    exercises: countExercises(log.blocks.map((b) => ({ kind: b.kind, exercises: b.exercises.length }))),
    sets: logSetCount(log).total,
    exerciseIds: log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)),
  };
}

/**
 * The key of a chosen workout's source (one read, and one saved copy, per source): `coach:<id>` or `past:<id>`. An
 * alternate is read as a coach workout (a library workout's tree), so it shares the `coach:` key: workout ids never clash.
 */
export const swapSourceKey = (s: Pick<PlannedSwap, 'sourceKind' | 'sourceId'>): string =>
  `${s.sourceKind === 'past' ? 'past' : 'coach'}:${s.sourceId}`;

const exerciseIdsOf = (log: Pick<WorkoutLogDoc, 'blocks'>): string[] => log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId));

/**
 * A chosen workout's source as saved on the phone (JSON), so its card and Start work offline: a past log keeps the ids of
 * its exercises that could still be logged when read, instead of the check itself.
 */
export type StoredSwapSource =
  | { key: string; kind: 'coach'; doc: WorkoutDoc }
  | { key: string; kind: 'past'; log: WorkoutLogDoc; usableIds: string[] };

/** How many chosen workouts' sources the phone keeps (only those of planned swaps; a few days' worth). */
export const SWAP_SOURCE_CACHE_MAX = 8;

export function toStoredSwapSource(source: SwapSource): StoredSwapSource {
  if (source.kind === 'coach') return { key: swapSourceKey({ sourceKind: 'coach', sourceId: source.doc.id }), kind: 'coach', doc: source.doc };
  return {
    key: swapSourceKey({ sourceKind: 'past', sourceId: source.log.id }),
    kind: 'past',
    log: source.log,
    usableIds: [...new Set(exerciseIdsOf(source.log).filter((id) => source.usable(id)))],
  };
}

/** A saved source read back (re-checked, leniently as the phone's other copies: the doc or log must parse and the key must name it), or null when it is junk. */
export function fromStoredSwapSource(raw: unknown): { key: string; source: SwapSource } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string') return null;
  if (r.kind === 'coach') {
    const doc = parseWorkoutDocLenient(r.doc);
    if (!doc.success || r.key !== swapSourceKey({ sourceKind: 'coach', sourceId: doc.data.id })) return null;
    return { key: r.key, source: { kind: 'coach', doc: doc.data } };
  }
  if (r.kind === 'past') {
    const log = parseWorkoutLogDocLenient(r.log);
    if (!log.success || r.key !== swapSourceKey({ sourceKind: 'past', sourceId: log.data.id })) return null;
    if (!Array.isArray(r.usableIds) || !r.usableIds.every((id) => typeof id === 'string')) return null;
    const ok = new Set<string>(r.usableIds);
    return { key: r.key, source: { kind: 'past', log: log.data, usable: (id) => ok.has(id) } };
  }
  return null;
}

/**
 * The saved sources after `key` was read as `source` (null: gone, so removed): only those of planned swaps (`keep`)
 * stay, plus the one just read (its planned swap may not be in the phone's copy yet), newest last, at most a few.
 */
export function nextStoredSwapSources<T extends { key: string }>(
  stored: readonly T[],
  key: string,
  source: SwapSource | null,
  keep: ReadonlySet<string>,
  max: number = SWAP_SOURCE_CACHE_MAX,
): Array<T | { key: string; source: SwapSource }> {
  const kept: Array<T | { key: string; source: SwapSource }> = stored.filter((s) => s.key !== key && keep.has(s.key));
  if (source !== null) kept.push({ key, source });
  return kept.slice(-max);
}

/** Start on a swapped card: its source read ('start'), not read yet (read it first, not an error), or gone. */
export function swappedStartStep(source: SwapSource | null | undefined): 'start' | 'read' | 'gone' {
  if (source === undefined) return 'read';
  return source === null ? 'gone' : 'start';
}

/** The footer of a Preview opened from a swapped card (`swapFor`). */
export type SwapPreviewAction = { kind: 'continue'; logId: string } | { kind: 'summary'; logId: string } | { kind: 'start' } | { kind: 'none' };

/**
 * What a Preview opened from a swapped card offers, as today's card would (cardSwapState): the planned workout's own log,
 * else its swap log (Continue, or View summary once done), else Start only while this workout (`sourceId`, a coach
 * workout) is still the one chosen; otherwise nothing (the swap was undone or changed elsewhere), so no second swap log.
 */
export function swapPreviewAction(p: {
  ownStatus: WorkoutStatus | null;
  swapLog: SwapLog | null;
  planned: PlannedSwap | null;
  sourceId: string;
}): SwapPreviewAction {
  if (p.ownStatus) return p.ownStatus.kind === 'done' ? { kind: 'summary', logId: p.ownStatus.logId } : { kind: 'continue', logId: p.ownStatus.logId };
  if (p.swapLog) return p.swapLog.status === 'completed' ? { kind: 'summary', logId: p.swapLog.logId } : { kind: 'continue', logId: p.swapLog.logId };
  return p.planned?.sourceKind === 'coach' && p.planned.sourceId === p.sourceId ? { kind: 'start' } : { kind: 'none' };
}

/**
 * A planned workout's own preview (not opened from a swapped card): what its footer offers. Its own log wins; then the
 * log done instead of it (Swap), so a workout whose day was already done as a swap is never started again as itself
 * (#68: that log landed on the swapped day while the day it was done still offered Start); else Start when its day
 * has come.
 */
export function plannedPreviewAction(p: {
  status: WorkoutStatus | null;
  swapLog: SwapLog | null;
  canStart: boolean;
  /** Whether its swap logs have been read: until then (or offline) Start waits ('checking'), so it can't be tapped. */
  swapLogsRead: boolean;
}): { kind: 'summary' | 'continue'; logId: string } | { kind: 'start' } | { kind: 'checking' } | { kind: 'later' } {
  if (p.status?.kind === 'done') return { kind: 'summary', logId: p.status.logId };
  if (p.status?.kind === 'in_progress') return { kind: 'continue', logId: p.status.logId };
  if (p.swapLog) return { kind: p.swapLog.status === 'in_progress' ? 'continue' : 'summary', logId: p.swapLog.logId };
  if (!p.canStart) return { kind: 'later' };
  return p.swapLogsRead ? { kind: 'start' } : { kind: 'checking' };
}

/** How long the preview waits for its swap logs before Start comes back anyway (offline at the gym). */
export const SWAP_READ_WAIT_MS = 4500;

/**
 * Resolves when the swap-log read has settled for the preview's Start: answered, failed (offline), or still going after
 * `ms`. Never rejects. A late answer still updates the swaps; only the wait ends.
 */
export function swapReadSettled(read: Promise<unknown>, ms: number = SWAP_READ_WAIT_MS): Promise<void> {
  return within(read, ms).then(() => undefined);
}

/**
 * Swapping: whether the sheet shows the "Swap to …" button, and so whether a row only selects. Every list that can be
 * swapped to uses it: the coach's picks, "From your program", and "Your program" (the coach's workouts, shown when the
 * client has no program).
 */
export function swapConfirmShown(p: { swapping: boolean; picks: number; program: number; coachRows: number }): boolean {
  return p.swapping && (p.picks > 0 || p.program > 0 || p.coachRows > 0);
}
