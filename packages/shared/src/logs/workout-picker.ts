// The "Log a workout" / "Swap today's workout" picker (approved mock-up, 2026-11-30): "From your coach" lists the coach's
// planned workouts as written (this week up to today and the two before), "Repeat what you did" the client's own finished workouts,
// each dated and tagged "Changed" when it differed from the plan it followed. A workout done exactly as planned is
// offered only under the coach. Pure functions, shared by the phone (the sheet) and the coach website (the tag).
import { addDays, diffDays, localDateOf, startOfWeek, type IsoDate } from '../dates/dates';
import { formatPlainDayInYear } from '../dates/format';
import type { BlockKind, WorkoutDoc } from '../workouts/schema';
import type { WorkoutLogDoc } from './schema';
import { startLogFromWorkout } from './start';
import { PAST_WORKOUT_CHOICES, pastWorkoutChoices } from './workout-swap';

/** How many weeks "From your coach" covers: this week up to today and the two before it. */
export const COACH_CHOICE_WEEKS = 3;

/**
 * The days "From your coach" reads: Monday two weeks before this week's, to today. Never a later day: Live Sync rebuilds
 * future program days (new exercise ids), which would break a copy's links to its plan.
 */
export function coachChoiceRange(today: IsoDate): { from: IsoDate; to: IsoDate } {
  const monday = startOfWeek(today);
  return { from: addDays(monday, -7 * (COACH_CHOICE_WEEKS - 1)), to: today };
}

/** What a plan comparison reads of a planned workout (a WorkoutDoc has it). */
export type PlanShape = {
  id: string;
  name: string;
  blocks: ReadonlyArray<{
    kind: BlockKind;
    exercises: ReadonlyArray<{ id: string; exerciseId: string; exerciseName: string; substitutes: ReadonlyArray<{ exerciseId: string }> }>;
  }>;
};

/** What a plan comparison reads of a log (a WorkoutLogDoc has it). */
export type LogShape = {
  workoutId: string | null;
  /** The workout shared without a day it was started from (the client's Any time list). */
  anyTimeWorkoutId?: string | null | undefined;
  name: string;
  blocks: ReadonlyArray<{
    exercises: ReadonlyArray<{
      exerciseId: string;
      exerciseName: string;
      plannedWorkoutExerciseId: string | null;
      sets: ReadonlyArray<{ completedAt: string | null }>;
    }>;
  }>;
};

/** How a finished log differed from its plan, by exercise (weights, reps and set counts don't count). */
export type PlanChanges = {
  /** Done instead of a planned exercise (not one of the coach's substitutes for it), in the log's order. */
  swaps: Array<{ done: string; planned: string }>;
  /** Exercises done that the plan didn't have. */
  added: number;
  /** Planned exercises not done (removed or skipped). A pick-one group counts once. */
  removed: number;
  /** The added exercises' names, in the log's order (added is their count). */
  addedNames: string[];
  /** The planned exercises not done, in the plan's order ("A / B" for a pick-one group; removed is their count). */
  removedNames: string[];
};

/** A plan's exercise count as the client sees it: a pick-one group is one exercise. */
export function planExerciseCount(plan: Pick<PlanShape, 'blocks'>): number {
  return plan.blocks.reduce((n, b) => n + (b.kind === 'choice' ? 1 : b.exercises.length), 0);
}

type Slot = { ids: Set<string>; allowed: Set<string>; name: string; done: boolean };

/**
 * How `log` differed from `plan`. Each planned exercise (a pick-one group: one) is matched by the log exercise planned
 * for it (plannedWorkoutExerciseId), else by the same exercise (a repeat of a past workout keeps no plan link). Only
 * exercises with a set ticked count as done. A matched exercise that is neither the planned one nor one of its
 * substitutes is a swap; one matching nothing is added; a planned exercise nothing matched is removed.
 */
export function planChanges(plan: Pick<PlanShape, 'blocks'>, log: Pick<LogShape, 'blocks'>): PlanChanges {
  const slots: Slot[] = plan.blocks.flatMap((b) => {
    const allowedOf = (e: PlanShape['blocks'][number]['exercises'][number]) => [e.exerciseId, ...e.substitutes.map((s) => s.exerciseId)];
    if (b.kind === 'choice') {
      return [
        {
          ids: new Set(b.exercises.map((e) => e.id)),
          allowed: new Set(b.exercises.flatMap(allowedOf)),
          name: b.exercises.map((e) => e.exerciseName).join(' / '),
          done: false,
        },
      ];
    }
    return b.exercises.map((e) => ({ ids: new Set([e.id]), allowed: new Set(allowedOf(e)), name: e.exerciseName, done: false }));
  });
  const done = log.blocks.flatMap((b) => b.exercises.filter((e) => e.sets.some((s) => s.completedAt !== null)));
  const slotOf = new Map<(typeof done)[number], Slot>();
  // Planned links first, so an exercise done twice never takes the slot its planned twin links to.
  for (const e of done) {
    const s = e.plannedWorkoutExerciseId === null ? undefined : slots.find((x) => !x.done && x.ids.has(e.plannedWorkoutExerciseId!));
    if (s) {
      s.done = true;
      slotOf.set(e, s);
    }
  }
  for (const e of done) {
    if (slotOf.has(e)) continue;
    const s = slots.find((x) => !x.done && x.allowed.has(e.exerciseId));
    if (s) {
      s.done = true;
      slotOf.set(e, s);
    }
  }
  const swaps: PlanChanges['swaps'] = [];
  const addedNames: string[] = [];
  for (const e of done) {
    const s = slotOf.get(e);
    if (!s) addedNames.push(e.exerciseName);
    else if (!s.allowed.has(e.exerciseId)) swaps.push({ done: e.exerciseName, planned: s.name });
  }
  const removedNames = slots.filter((s) => !s.done).map((s) => s.name);
  return { swaps, added: addedNames.length, removed: removedNames.length, addedNames, removedNames };
}

/** True when the log swapped, added or removed an exercise compared with the plan. */
export function isChanged(c: PlanChanges): boolean {
  return c.swaps.length > 0 || c.added > 0 || c.removed > 0;
}

const exercises = (n: number) => `${n} ${n === 1 ? 'exercise' : 'exercises'}`;
/** How many swaps the one-line summary names before "N more swapped". */
const SWAPS_NAMED = 2;

/**
 * The one-line summary under a Changed row, in parts: `strong` reads bold, then `text`. Joined with " · " it reads
 * "Push-up instead of Dumbbell Bench Press · +1 exercise". Empty when nothing changed.
 */
export function planChangesParts(c: PlanChanges): Array<{ strong: string; text: string }> {
  const parts = c.swaps.slice(0, SWAPS_NAMED).map((s) => ({ strong: s.done, text: ` instead of ${s.planned}` }));
  const more = c.swaps.length - SWAPS_NAMED;
  if (more > 0) parts.push({ strong: `${more} more`, text: ' swapped' });
  if (c.added > 0) parts.push({ strong: `+${exercises(c.added)}`, text: '' });
  if (c.removed > 0) parts.push({ strong: `−${exercises(c.removed)}`, text: '' });
  return parts;
}

/** planChangesParts as one plain line (screen readers, the coach's tooltip). */
export function planChangesLine(c: PlanChanges): string {
  return planChangesParts(c)
    .map((p) => p.strong + p.text)
    .join(' · ');
}

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** A planned workout of the client's, with its day. */
export type PlannedChoiceInput<P extends PlanShape = PlanShape> = { doc: P; scheduledOn: IsoDate };

/** A finished workout of the client's, with what the comparison reads of it. */
export type PastLogInput = { logId: string; finishedAt: string; log: LogShape };

/** A "From your coach" row. */
export type CoachChoice<P extends PlanShape = PlanShape> = {
  plan: P;
  scheduledOn: IsoDate;
  exerciseCount: number;
  /** "This week’s plan", "Last week’s plan" or "2 weeks ago". */
  when: string;
};

/** A "Repeat what you did" row. */
export type RepeatChoice<P extends PlanShape = PlanShape> = {
  logId: string;
  name: string;
  finishedAt: string;
  /** The plan the log followed, when one is known: "Coach’s version" starts it. */
  plan: P | null;
  /** How it differed from that plan; null when it followed none (built their own) or matched it. */
  changes: PlanChanges | null;
};

/** "This week’s plan" / "Last week’s plan" / "2 weeks ago" for a planned day. */
export function coachChoiceWhen(scheduledOn: IsoDate, today: IsoDate): string {
  const weeks = Math.round(diffDays(startOfWeek(scheduledOn), startOfWeek(today)) / 7);
  if (weeks <= 0) return 'This week’s plan';
  if (weeks === 1) return 'Last week’s plan';
  return `${weeks} weeks ago`;
}

/** "You did it today" / "yesterday" / "Mon 30 Nov" (with the year when it isn't this year). */
export function didItLabel(finishedAt: string, now: string | Date, timeZone?: string): string {
  const day = localDateOf(finishedAt, timeZone);
  const today = localDateOf(now, timeZone);
  const ago = diffDays(day, today);
  if (ago <= 0) return 'You did it today';
  if (ago === 1) return 'You did it yesterday';
  return `You did it ${formatPlainDayInYear(day, today)}`;
}

/**
 * The plan a log followed, by its links only, never by name: its own planned workout (workoutId), else the planned
 * workout its exercises were copied from (plannedWorkoutExerciseId: a coach's workout started from this picker keeps
 * them), found among `plans`. Null when it has no link that resolves (built their own, a repeat of a past workout, or a
 * plan not read): such a log is never compared with anything. Nor is a session of a workout shared without a day: the
 * coach edits that workout in place, so what it says now is not what the client was asked to do then.
 */
export function followedPlan<P extends PlanShape>(log: LogShape, plans: ReadonlyMap<string, P>): P | null {
  const own = log.workoutId === null ? undefined : plans.get(log.workoutId);
  if (own) return own;
  if (log.workoutId === null && log.anyTimeWorkoutId) return null;
  const linked = new Set(log.blocks.flatMap((b) => b.exercises.flatMap((e) => (e.plannedWorkoutExerciseId ? [e.plannedWorkoutExerciseId] : []))));
  if (linked.size === 0) return null;
  for (const p of plans.values()) {
    if (p.blocks.some((b) => b.exercises.some((e) => linked.has(e.id)))) return p;
  }
  return null;
}

/** The plan-exercise ids a log links to (plannedWorkoutExerciseId), for reading the plans followedPlan needs. */
export function linkedPlanExerciseIds(log: Pick<LogShape, 'blocks'>): string[] {
  return [...new Set(log.blocks.flatMap((b) => b.exercises.flatMap((e) => (e.plannedWorkoutExerciseId ? [e.plannedWorkoutExerciseId] : []))))];
}

/** True when two plans list the same exercises in the same order (names, sets and targets aside). */
function sameExercises(a: Pick<PlanShape, 'blocks'>, b: Pick<PlanShape, 'blocks'>): boolean {
  const ids = (p: Pick<PlanShape, 'blocks'>) => p.blocks.flatMap((x) => [x.kind, ...x.exercises.map((e) => e.exerciseId)]).join(',');
  return ids(a) === ids(b);
}

/**
 * The picker's two groups. "From your coach": the planned workouts in `planned` (coachChoiceRange's days, up to today; `excludeId`,
 * today's workout being swapped, left out), one per name (the latest), this week's first, each week in day order.
 * "Repeat what you did": the client's finished workouts, newest first, one per name (pastWorkoutChoices), each with how
 * it differed from the plan it followed (followedPlan, by link only). One done exactly as planned is left out when that
 * plan is offered under the coach: the same planned workout, or the coach's offered one of its name with the very same
 * exercises (another week's copy of it). `plans` holds every planned workout read (the logs' own ones too), by id.
 */
export function workoutPickerGroups<P extends PlanShape>(input: {
  planned: ReadonlyArray<PlannedChoiceInput<P>>;
  past: readonly PastLogInput[];
  plans: ReadonlyMap<string, P>;
  today: IsoDate;
  excludeId?: string | null;
  limit?: number;
}): { coach: Array<CoachChoice<P>>; repeat: Array<RepeatChoice<P>> } {
  const { from, to } = coachChoiceRange(input.today);
  const latest = new Map<string, PlannedChoiceInput<P>>();
  for (const w of input.planned) {
    if (w.doc.id === input.excludeId || w.scheduledOn < from || w.scheduledOn > to || planExerciseCount(w.doc) === 0) continue;
    const key = nameKey(w.doc.name);
    if (key === '') continue;
    const seen = latest.get(key);
    if (!seen || w.scheduledOn > seen.scheduledOn) latest.set(key, w);
  }
  const thisMonday = startOfWeek(input.today);
  const coach = [...latest.values()]
    .sort((a, b) => {
      const wa = startOfWeek(a.scheduledOn);
      const wb = startOfWeek(b.scheduledOn);
      return wa === wb ? a.scheduledOn.localeCompare(b.scheduledOn) : wb.localeCompare(wa);
    })
    .map((w) => ({
      plan: w.doc,
      scheduledOn: w.scheduledOn,
      exerciseCount: planExerciseCount(w.doc),
      when: coachChoiceWhen(w.scheduledOn, thisMonday),
    }));
  const offered = new Map(coach.map((c) => [c.plan.id, c.plan]));
  const offeredByName = new Map(coach.map((c) => [nameKey(c.plan.name), c.plan]));
  const isOffered = (plan: P) => {
    if (offered.has(plan.id)) return true;
    const twin = offeredByName.get(nameKey(plan.name));
    return twin !== undefined && sameExercises(twin, plan);
  };

  const byLog = new Map(input.past.map((p) => [p.logId, p]));
  const newest = pastWorkoutChoices(
    input.past.map((p) => ({ logId: p.logId, name: p.log.name, finishedAt: p.finishedAt })),
    input.past.length,
  );
  const repeat: Array<RepeatChoice<P>> = [];
  for (const row of newest) {
    const log = byLog.get(row.logId)!.log;
    const plan = followedPlan(log, input.plans);
    const changes = plan ? planChanges(plan, log) : null;
    const changed = changes !== null && isChanged(changes);
    if (plan && !changed && isOffered(plan)) continue;
    repeat.push({ ...row, plan, changes: changed ? changes : null });
    if (repeat.length >= (input.limit ?? PAST_WORKOUT_CHOICES)) break;
  }
  return { coach, repeat };
}

/**
 * "From your coach" / "Coach’s version": a new log of `plan` as the coach wrote it, done today. It is unplanned (no
 * workoutId: the planned workout stays on its own day, never marked done by it) but keeps the plan's exercise links
 * (plannedWorkoutExerciseId, a hint with no foreign key), so followedPlan finds the exact plan later, through renames
 * and same-name workouts, and the logger shows the plan's targets. The coach website lists it as a workout the client
 * added while its links still resolve. With `replacesWorkoutId` it is done instead of today's planned workout (Swap
 * today's workout, as a past workout: kind 'past'); with null it is an extra workout, nothing swapped.
 */
export function logFromCoachPlan(plan: WorkoutDoc, replacesWorkoutId: string | null, makeId: () => string, nowIso: string): WorkoutLogDoc {
  const log: WorkoutLogDoc = { ...startLogFromWorkout(plan, makeId, nowIso), workoutId: null };
  return replacesWorkoutId === null ? log : { ...log, swap: { replacesWorkoutId, kind: 'past' } };
}
