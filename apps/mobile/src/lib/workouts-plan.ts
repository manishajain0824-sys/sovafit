// Pure helpers for the Workouts tab and its Preview: the week strip, the plan's totals and time estimate, muscle
// tags and the exercise lines. No network or React, so they are unit tested. Units, PRs and results are worded by
// @caltracker/shared.
import type { UnitsLike } from '@caltracker/shared';
import {
  amrapLabel,
  isAmrap,
  addDays,
  countExercises,
  diffDays,
  formatLastResult,
  formatSetTarget,
  formatSetsSummary,
  MONTHS_SHORT,
  muscleChipsOf,
  MUSCLE_CHIPS,
  formatClock,
  formatDuration,
  formatSideWeight,
  openPick,
  planWeightPerSide,
  showsWeightPerSide,
  groupDropSets,
  planSetRange,
  setRangeText,
  startOfWeek,
  type SetRange,
  type IsoDate,
  type MuscleChip,
  type WorkoutDoc,
  type WorkoutBlockDoc,
  type WorkoutExerciseDoc,
} from '@caltracker/shared';
import type { WorkoutStatus } from './active-log-logic';
import type { ExerciseDetail } from './exercise-detail';
import type { LastResults } from './log-api';
import { formatDayLabel, weekdayShort } from './workouts';
import './weight-wording';

/** Week and day of the program a workout was copied for (both from 1). */
export type ProgramDay = { week: number; day: number };

/** One planned workout as the Workouts tab shows it. */
export type PlannedWorkout = {
  doc: WorkoutDoc;
  scheduledOn: IsoDate;
  programName: string | null;
  /** Only when the workout comes from a program. */
  programDay: ProgramDay | null;
  /** A workout the coach shared with no day (workouts.any_time). It has no `scheduledOn` (''): never print it as a date. */
  anyTime?: boolean;
  /** Set on a planned copy made by "Give it a day": the shared workout it came from. */
  fromAnyTimeId?: string | null;
};

/** The program week and day of `plannedOn`, counted from the assignment's start; null without a program. */
export function programDayOf(startDate: IsoDate | null, plannedOn: IsoDate | null): ProgramDay | null {
  if (!startDate || !plannedOn) return null;
  const d = diffDays(startDate, plannedOn);
  if (d < 0) return null;
  return { week: Math.floor(d / 7) + 1, day: (d % 7) + 1 };
}

export type PlanTotals = { exercises: number; sets: SetRange };

/**
 * Exercises (a pick-one group counts once) and sets (the shared rule: every tickable row, warm-ups and drops too; a
 * pick-one group as a range). No time estimate: the PO dropped it in build 13.
 */
export function planTotals(doc: Pick<WorkoutDoc, 'blocks'>): PlanTotals {
  const exercises = countExercises(doc.blocks.map((b) => ({ kind: b.kind, exercises: b.exercises.length })));
  return { exercises, sets: planSetRange(doc.blocks) };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "6 exercises · 18–19 sets" (the day card) or "5 exercises" (Coming up). */
export function planMeta(t: PlanTotals, withSets: boolean): string {
  return [plural(t.exercises, 'exercise'), withSets && t.sets.max > 0 ? setRangeText(t.sets) : null]
    .filter(Boolean)
    .join(' · ');
}

/** The muscle chips of these exercises' primary muscles, once each, in the pickers' order. Unknown ids are skipped. */
export function muscleTags(exerciseIds: readonly string[], details: Readonly<Record<string, ExerciseDetail>>): MuscleChip[] {
  const found = new Set<MuscleChip>();
  for (const id of exerciseIds) for (const c of muscleChipsOf(details[id]?.primaryMuscles ?? [])) found.add(c);
  return MUSCLE_CHIPS.filter((c) => found.has(c));
}

export type StripDay = {
  date: IsoDate;
  dow: string;
  num: number;
  isToday: boolean;
  selected: boolean;
  hasWorkout: boolean;
  /** Every workout that day is done. */
  done: boolean;
  /** What a screen reader says for the day's button. */
  label: string;
};

const dayNum = (d: IsoDate) => Number(d.slice(8, 10));

/** The seven days from `weekStart` (a Monday) for the week strip. */
export function weekStrip(
  weekStart: IsoDate,
  today: IsoDate,
  selected: IsoDate | null,
  workouts: ReadonlyArray<{ id: string; scheduledOn: IsoDate }>,
  statuses: Readonly<Record<string, WorkoutStatus>>,
  /** Extra workouts (not on the plan) by the day they belong to (extraLogDay): they mark their day too. */
  extras: ReadonlyArray<{ day: IsoDate; status: 'in_progress' | 'completed' }> = [],
  /** The log done instead of a planned workout (Swap), by planned workout id: a finished one counts as that day done. */
  swapped: Readonly<Record<string, { status: string }>> = {},
): StripDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    const mine = workouts.filter((w) => w.scheduledOn === date);
    const extra = extras.filter((x) => x.day === date);
    const hasWorkout = mine.length > 0 || extra.length > 0;
    // Planned workouts decide a planned day: once they're all done it keeps its ✓ while an extra one is still going
    // (Fable review of #99). A day with only extras is done once every extra is finished.
    const done =
      hasWorkout &&
      mine.every((w) => statuses[w.id]?.kind === 'done' || (!statuses[w.id] && swapped[w.id]?.status === 'completed')) &&
      (mine.length > 0 || extra.every((x) => x.status === 'completed'));
    const isToday = date === today;
    const label = [formatDayLabel(date), hasWorkout ? 'workout' : 'rest day', done ? 'done' : null, isToday ? 'today' : null]
      .filter(Boolean)
      .join(', ');
    return { date, dow: weekdayShort(date), num: dayNum(date), isToday, selected: date === selected, hasWorkout, done, label };
  });
}

/** The day picked when a week opens: today in this week, else its first workout day, else Monday. */
export function firstSelectedDay(
  weekStart: IsoDate,
  today: IsoDate,
  workouts: ReadonlyArray<{ scheduledOn: IsoDate }>,
): IsoDate {
  const end = addDays(weekStart, 6);
  if (today >= weekStart && today <= end) return today;
  const first = workouts
    .map((w) => w.scheduledOn)
    .filter((d) => d >= weekStart && d <= end)
    .sort()[0];
  return first ?? weekStart;
}

const monthOf = (d: IsoDate) => MONTHS_SHORT[Number(d.slice(5, 7)) - 1] ?? '';

/** "This week · Nov 9–15", "Next week · Nov 30 – Dec 6", or just the range for other weeks. */
export function weekTitle(weekStart: IsoDate, today: IsoDate): string {
  const end = addDays(weekStart, 6);
  const range =
    monthOf(weekStart) === monthOf(end)
      ? `${monthOf(weekStart)} ${dayNum(weekStart)}–${dayNum(end)}`
      : `${monthOf(weekStart)} ${dayNum(weekStart)} – ${monthOf(end)} ${dayNum(end)}`;
  const weeks = Math.round(diffDays(startOfWeek(today), weekStart) / 7);
  const name = weeks === 0 ? 'This week' : weeks === -1 ? 'Last week' : weeks === 1 ? 'Next week' : null;
  return name ? `${name} · ${range}` : range;
}

/** The selected day's card heading: "Today · Mon 9", else "Wed 11 Nov". */
export function selectedHeading(date: IsoDate, today: IsoDate): string {
  return date === today ? `Today · ${weekdayShort(date)} ${dayNum(date)}` : formatDayLabel(date);
}

/** The day card's eyebrow (Today card info): "Today's workout · Week 2 · Day 1", other days "Thu 17 Dec · Week 2 · Day 3". */
export function cardEyebrow(date: IsoDate, today: IsoDate, programDay: ProgramDay | null): string {
  const day = date === today ? "Today's workout" : formatDayLabel(date);
  return programDay ? `${day} · Week ${programDay.week} · Day ${programDay.day}` : day;
}

/**
 * cardEyebrow over a photo (MJ, 24 Dec 2026): it breaks after its first part, "Today's workout" / "Week 2 · Day 1", so
 * both lines stay on the shaded left of the photo. `spoken`: the same words as one sentence for a screen reader.
 */
export function eyebrowOnPhoto(eyebrow: string): { shown: string; spoken: string } {
  return { shown: eyebrow.replace(' · ', '\n'), spoken: eyebrow.split(' · ').join(', ') };
}

/** "Wed 11 Nov · Strength Block · Week 2 · Day 2", leaving out what isn't known. */
export function previewSubtitle(date: IsoDate, programName: string | null, programDay: ProgramDay | null): string {
  // No day (a shared Any time workout): nothing to print, never "undefined".
  return [date ? formatDayLabel(date) : null, programName, programDay ? `Week ${programDay.week} · Day ${programDay.day}` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The compact preview's one line under the title (head coach, 9 Dec): the date (and program) with the totals,
 * "Tue 8 Dec · 10 exercises · 24 sets".
 */
export function previewMetaLine(date: IsoDate, programName: string | null, programDay: ProgramDay | null, totals: PlanTotals): string {
  // Non-breaking spaces in the totals: on a narrow phone the line breaks before "10 exercises", never before "sets".
  const counts = planMeta(totals, true).replace(/ /g, '\u00A0');
  const subtitle = previewSubtitle(date, programName, programDay);
  return subtitle ? `${subtitle} · ${counts}` : counts;
}

/**
 * What the compact preview row adds after its plan line, in place of the badge chips: "each side", "tempo 3-1-1-0",
 * then the row's own rest ("rest 1:30") when it differs from the usual one, all lower case.
 */
export function compactPlanExtras(badges: readonly string[], rest: string | null): string[] {
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  return [...badges, ...(rest ? [rest] : [])].map(lower);
}

/** "Last time: 10 reps" shortened to "Last: 10 reps" for the compact preview row (screen readers keep the long one). */
export function shortLastLine(line: string | null): string | null {
  return line ? line.replace(/^Last time: /, 'Last: ') : null;
}

/** The preview's per-exercise line: "Last time 70 lb × 8", or "First time" when history was read and has none; null while unread. */
export function lastTimeText(line: string | null, historyRead: boolean): string | null {
  if (line) return line.replace(/^Last time: /, 'Last time ');
  return historyRead ? 'First time' : null;
}

/** A planned set's targets in the shape openPick reads. */
const targetOf = (s: WorkoutExerciseDoc['sets'][number]) => ({
  repsMin: s.targetRepsMin,
  repsMax: s.targetRepsMax,
  weightKg: s.targetWeightKg,
  durationS: s.targetDurationS,
  distanceM: s.targetDistanceM,
  toFailure: s.toFailure,
});

/** One piece of an exercise's plan line: a warm-up (shown with a W tag), the working sets, or a drop (↓ Drop tag). */
export type PlanPart = { kind: 'warmup' | 'work' | 'drop'; text: string };

type Side = { weightPerSide: boolean };

/** "3 × 8 at 60 kg" (weight and reps), "3 × 30 s at 12 lb" (weight and time), "3 × 30 s"; null when the working sets don't share one target. */
function sharedTarget(sets: readonly WorkoutExerciseDoc['sets'][number][], trackingType: WorkoutExerciseDoc['trackingType'], units: UnitsLike, side: Side): string | null {
  const first = sets[0];
  if (!first) return null;
  const text = formatSetTarget(first, trackingType, units, side);
  if (text === '—' || !sets.every((s) => formatSetTarget(s, trackingType, units, side) === text)) return null;
  const min = first.targetRepsMin ?? first.targetRepsMax;
  const max = first.targetRepsMax ?? first.targetRepsMin;
  if (trackingType === 'weight_reps' && !first.toFailure && first.targetWeightKg !== null && min !== null && max !== null) {
    return `${sets.length} × ${min === max ? min : `${min}–${max}`} at ${formatSideWeight(first.targetWeightKg, units, side.weightPerSide)}`;
  }
  if (trackingType === 'weight_time' && !first.toFailure && first.targetWeightKg !== null && first.targetDurationS !== null) {
    return `${sets.length} × ${formatDuration(first.targetDurationS)} at ${formatSideWeight(first.targetWeightKg, units, side.weightPerSide)}`;
  }
  return `${sets.length} × ${text}`;
}

/**
 * Working sets with each run of equal sets said once (head coach feedback, 8 Dec): "65 lb × 5, then 4 × 65 lb to
 * failure", "60 kg × 10, then 2 × 8 at 70 kg, 80 kg × 6". Every run keeps its weight; a single set reads as before.
 * All sets equal: "3 × 8 at 60 kg".
 */
function groupedTargets(sets: readonly WorkoutExerciseDoc['sets'][number][], trackingType: WorkoutExerciseDoc['trackingType'], units: UnitsLike, side: Side): string {
  const runs: Array<WorkoutExerciseDoc['sets'][number][]> = [];
  let key: string | null = null;
  for (const s of sets) {
    const k = formatSetsSummary([s], trackingType, units, side).text;
    if (k === key && k !== '—') runs[runs.length - 1].push(s);
    else runs.push([s]);
    key = k;
  }
  const out: string[] = [];
  for (const run of runs) {
    const text =
      run.length === 1
        ? formatSetsSummary(run, trackingType, units, side).text
        : (sharedTarget(run, trackingType, units, side) ?? formatSetsSummary(run, trackingType, units, side).text);
    out.push(run.length > 1 && out.length > 0 ? `then ${text}` : text);
  }
  return out.join(', ');
}

/** A drop's target: "25 kg to failure", "25 kg × 8". */
function dropText(s: WorkoutExerciseDoc['sets'][number], trackingType: WorkoutExerciseDoc['trackingType'], units: UnitsLike, side: Side): string {
  if (s.toFailure) return s.targetWeightKg !== null ? `${formatSideWeight(s.targetWeightKg, units, side.weightPerSide)} to failure` : 'to failure';
  return formatSetsSummary([{ ...s, setType: 'normal' }], trackingType, units, side).text;
}

/**
 * "each" beside a dumbbell or kettlebell exercise's name on the preview (next build, PO-approved "lb on every set,
 * each once"): its weights are per dumbbell. Null for anything else (barbells and machines show plain lb). Per side
 * as the log it starts will have it (shared planWeightPerSide), so a goblet squat saved "each" before B5 reads plain.
 */
export function weightUnitNote(
  e: Pick<WorkoutExerciseDoc, 'trackingType' | 'weightPerSide' | 'exerciseName'> & Partial<Pick<WorkoutExerciseDoc, 'equipment'>>,
): 'each' | null {
  return showsWeightPerSide({ trackingType: e.trackingType, weightPerSide: planWeightPerSide(e) }) ? 'each' : null;
}

/**
 * The preview's line for an exercise, in pieces so warm-ups and drops can carry their tags: "[W] 20 lb × 10 · then 3 ×
 * 8 at 60 lb [↓ Drop] 25 lb to failure". Every set shows, so the line agrees with the set count and the logger. Every
 * weight keeps its unit; a dumbbell's "each" is said once beside the name (weightUnitNote), so the line leaves it out.
 * In an AMRAP there is no weight per exercise (owner, APPROVED.md), so it is the reps alone.
 */
export function planLineParts(e: Pick<WorkoutExerciseDoc, 'sets' | 'trackingType'>, units: UnitsLike, { amrap = false } = {}): PlanPart[] {
  const side = { weightPerSide: false };
  // Board WB3: an exercise the coach left open reads "3 sets · your pick" (the last time follows on its own line).
  const pick = openPick(e.sets.map(targetOf), e.trackingType);
  const count = e.sets.filter((s) => s.setType === 'normal').length;
  if (pick === 'all' && count > 0) return [{ kind: 'work', text: `${count} ${count === 1 ? 'set' : 'sets'} · your pick` }];
  const parts: PlanPart[] = [];
  for (const s of e.sets.filter((x) => x.setType === 'warmup')) {
    parts.push({ kind: 'warmup', text: formatSetsSummary([{ ...s, setType: 'normal' }], e.trackingType, units, side).text });
  }
  const working = e.sets.filter((s) => s.setType === 'normal');
  if (working.length > 0) {
    const text = groupedTargets(working, e.trackingType, units, side);
    parts.push({ kind: 'work', text: parts.length > 0 ? `then ${text}` : text });
  }
  for (const s of e.sets.filter((x) => x.setType === 'drop')) parts.push({ kind: 'drop', text: dropText(s, e.trackingType, units, side) });
  // Reps but no weight: the client picks the weight.
  const work = parts.find((p) => p.kind === 'work');
  if (pick === 'weight' && work && !amrap) work.text = `${work.text} · weight your pick`;
  return parts;
}

/** The same line as words, for screen readers: "warm-up 20 kg × 10, then 3 × 8 at 60 kg, drop 25 kg to failure". */
export function planLineSpoken(parts: readonly PlanPart[]): string {
  return parts.map((p) => (p.kind === 'warmup' ? `warm-up ${p.text}` : p.kind === 'drop' ? `drop ${p.text}` : p.text)).join(', ');
}

/** How the preview groups a block: an AMRAP is one group under "AMRAP · 20 min"; every other block is drawn by its kind. */
export function previewGroup(block: Pick<WorkoutBlockDoc, 'kind' | 'amrap'>): { kind: WorkoutBlockDoc['kind'] | 'amrap'; heading: string | null } {
  return isAmrap(block) ? { kind: 'amrap', heading: amrapLabel(block) } : { kind: block.kind, heading: null };
}

/**
 * "Last time: 180 lb × 8" from the client's last finished log of this exercise; null when there is none, when history
 * couldn't be read (`last` null) or there is nothing worth showing. A first time gets no line at all (less to read).
 */
export function lastTimeLine(
  e: Pick<WorkoutExerciseDoc, 'exerciseId' | 'trackingType'>,
  last: LastResults | null,
  units: UnitsLike,
): string | null {
  if (last === null) return null;
  const entry = last[e.exerciseId];
  if (!entry) return null;
  // "Last time: 35 lb × 12": a dumbbell's "each" is said once beside the name.
  return formatLastResult(entry.sets, e.trackingType, units);
}

/** "SUPERSET · 3 ROUNDS" and "Back to back, then rest 1:00" for a planned superset (rest: the last exercise's rest). */
export function supersetPlanInfo(exercises: ReadonlyArray<Pick<WorkoutExerciseDoc, 'sets'>>): { heading: string; rest: string | null } {
  const rounds = Math.max(0, ...exercises.map((e) => groupDropSets(e.sets).length));
  const last = exercises[exercises.length - 1];
  const rest = Math.max(0, ...(last?.sets.filter((s) => s.setType !== 'drop').map((s) => s.restSeconds) ?? []));
  return {
    heading: `Superset · ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`,
    rest: rest > 0 ? `Back to back, then rest ${formatClock(rest)}` : null,
  };
}

/** "Rest 1:30": the longest rest between an exercise's working sets, or null. */
export function exerciseRest(e: Pick<WorkoutExerciseDoc, 'sets'>): string | null {
  const secs = Math.max(0, ...e.sets.filter((s) => s.setType !== 'drop').map((s) => s.restSeconds));
  return secs > 0 ? `Rest ${formatClock(secs)}` : null;
}

/**
 * The rest most straight exercises share ("Rest 1:30"), said once under the workout's totals so each row only names a
 * rest that differs (head coach review, 8 Dec). Ties go to the first; null when no straight exercise rests.
 */
export function usualRest(blocks: ReadonlyArray<Pick<WorkoutBlockDoc, 'kind' | 'exercises'>>): string | null {
  const counts = new Map<string, number>();
  for (const b of blocks) {
    if (b.kind !== 'straight') continue;
    for (const e of b.exercises) {
      const r = exerciseRest(e);
      if (r) counts.set(r, (counts.get(r) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  let most = 0;
  for (const [r, c] of counts) {
    if (c > most) {
      best = r;
      most = c;
    }
  }
  return best;
}

/**
 * A preview row's screen-reader label: "A1, Bench Press, Each side, 3 × 8 at 60 kg, <help>, Last time: …". The row
 * shows only the chips, but the label keeps the superset tag and the help line that explains them.
 */
export function planRowLabel(row: {
  tag: string | null;
  name: string;
  badges: readonly string[];
  spokenLine: string;
  help: string | null;
  sub: string | null;
}): string {
  return [row.tag, row.name, ...row.badges, row.spokenLine, row.help, row.sub].filter(Boolean).join(', ');
}

/** The coach's first name for "Note from Luca"; null when there is no name. */
export function coachFirstName(name: string | null | undefined): string | null {
  return name?.trim().split(/\s+/)[0] || null;
}

/** Finished workouts go below the open ones, each group keeping its own order (Luis #55). */
export function doneLast<T>(items: readonly T[], isDone: (item: T) => boolean): T[] {
  return [...items.filter((i) => !isDone(i)), ...items.filter(isDone)];
}

/** Joins the last two words with a no-break space, so a lone "2" never wraps onto its own line (Luis #69). */
export function keepTailTogether(name: string): string {
  const i = name.lastIndexOf(' ');
  return i <= 0 ? name : `${name.slice(0, i)}\u00a0${name.slice(i + 1)}`;
}

export type SwapCalendarDay = { date: IsoDate; label: string; names: string[]; swapping: boolean };

/** The swap sheet's calendar (Luis #49): the 7 days from today with their workouts; the one being swapped is marked. */
export function swapCalendarDays(
  today: IsoDate,
  planned: ReadonlyArray<{ id: string; name: string; scheduledOn: IsoDate }>,
  swappingId: string | null,
  dow: (d: IsoDate) => string,
): SwapCalendarDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const own = planned.filter((w) => w.scheduledOn === date);
    return { date, label: i === 0 ? 'Today' : dow(date), names: own.map((w) => w.name), swapping: swappingId !== null && own.some((w) => w.id === swappingId) };
  });
}
