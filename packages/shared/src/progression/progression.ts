// Automatic progression (docs/superpowers/specs/2026-11-07-auto-progression-design.md). Progression never rewrites
// a workout plan: it only changes the SUGGESTED weight (the phone's pre-fill and what the coach sees), worked out here
// from the client's last completed sessions of an exercise.
import type { TrackingType } from '../exercises/tracking';
import type { ResultSet } from '../logs/format';
import type { LogExerciseDoc, WorkoutLogDoc } from '../logs/schema';
import { loadStyleOf, type LoadStyle } from '../awards/load-style';
import { kgToInput, toKg, type Units } from '../units/units';
import type { SetType, WorkoutDoc, WorkoutExerciseDoc } from '../workouts/schema';
import { countsWeightTimesReps } from '../workouts/targets';
import { flagHoldHint, type HoldFlag } from './flag-hold';

/** Which step an exercise progresses by: see STEP. 'isolation' is a small-muscle lift, 'upper'/'lower' the big ones. */
export type BodyRegion = 'upper' | 'lower' | 'isolation';

/** free-exercise-db muscle names that make an exercise lower body (+10 lb / +5 kg). */
const LOWER_BODY_MUSCLES = new Set(['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'lower back']);

/** Small muscles whose lifts are mostly isolation work (curls, pushdowns, wrist work, crunches, neck): smaller steps. */
const ISOLATION_MUSCLES = new Set(['biceps', 'triceps', 'forearms', 'abdominals', 'neck']);

/**
 * Lower body when any primary muscle is a leg or hip muscle; isolation when every primary muscle is a small one
 * (arms, forearms, abs, neck); everything else, unknown included, is upper body. The history carries only the primary
 * muscles, so they stand in for the exercise category.
 */
export function exerciseRegion(primaryMuscles: readonly string[]): BodyRegion {
  const names = primaryMuscles.map((m) => m.trim().toLowerCase());
  if (names.some((m) => LOWER_BODY_MUSCLES.has(m))) return 'lower';
  return names.length > 0 && names.every((m) => ISOLATION_MUSCLES.has(m)) ? 'isolation' : 'upper';
}

export type ProgressionSet = { setType: SetType; completed: boolean; reps: number | null; weightKg: number | null };
/** One completed log's sets of an exercise, in order (done and not done). */
export type ProgressionSession = {
  sets: readonly ProgressionSet[];
  /** When the session ended (ISO), when known: used for the re-entry check. */
  endedAt?: string | null;
};
/** An exercise's recent sessions, most recent first, and its body region. */
export type ExerciseHistory = {
  region: BodyRegion;
  sessions: readonly ProgressionSession[];
  /** What the open-flag hold (flag-hold.ts) reads. Required, so no loader can leave the hold out. */
  primaryMuscles: readonly string[];
  flags: readonly HoldFlag[];
};
export type ProgressionHistory = Record<string, ExerciseHistory>;

export type PrescribedSet = { setType: SetType; repsMin: number | null; repsMax: number | null; weightKg: number | null };
export type Prescription = {
  trackingType: TrackingType;
  sets: readonly PrescribedSet[];
  /** The weights are the plates on each side. */
  weightPerSide?: boolean | undefined;
  /** The load style when known; else it is read from `exerciseName`. An assisted lift gets no suggestion (less help is better). */
  loadStyle?: LoadStyle | undefined;
  exerciseName?: string | undefined;
};

export type Suggestion = {
  change: 'up' | 'down';
  /** The heaviest working weight of the last session. */
  fromWeightKg: number;
  weightKg: number;
  /** The real change from the last weight in the client's units (+5, −15), for the hint. */
  delta: number;
  /** The weights are the plates on each side, so the hint says so. */
  perSide?: true;
};

/** The step up as a share of the last weight (owner approved 14 Dec): about 2.5% upper and isolation, 5% lower. */
const STEP_SHARE: Record<BodyRegion, number> = { isolation: 0.025, upper: 0.025, lower: 0.05 };
export const PLATE: Record<Units, number> = { lb: 5, kg: 2.5 };

/**
 * The share of `from`, to the nearest plate step and never less than one. Isolation lifts and per-side weights step in
 * half plates (2.5 lb / 1.25 kg). On a very light weight one step is more than the share: the step is still one.
 */
export function stepUp(from: number, units: Units, region: BodyRegion, perSide = false): number {
  const plate = PLATE[units] / (region === 'isolation' || perSide ? 2 : 1);
  return Math.max(1, Math.round((from * STEP_SHARE[region]) / plate)) * plate;
}
const DELOAD = 0.9;

type Range = { bottom: number; top: number };

export const working = <T extends { setType: SetType }>(sets: readonly T[]): T[] => sets.filter((s) => s.setType === 'normal');

/** Each planned working set's rep range, or null when any has no rep target. */
function ranges(p: Prescription): Range[] | null {
  const out: Range[] = [];
  for (const s of working(p.sets)) {
    const bottom = s.repsMin ?? s.repsMax;
    const top = s.repsMax ?? s.repsMin;
    if (bottom === null || top === null) return null;
    out.push({ bottom, top });
  }
  return out.length > 0 ? out : null;
}

/** The nth working set's range; extra sets the client added use the last planned one. */
const rangeAt = (r: Range[], n: number): Range => r[Math.min(n, r.length - 1)]!;

function allAtTop(s: ProgressionSession, r: Range[]): boolean {
  const sets = working(s.sets);
  return sets.length > 0 && sets.every((x, n) => x.completed && x.reps !== null && x.reps >= rangeAt(r, n).top);
}

/** The heaviest working weight done in a session (above 0), or null. */
export function heaviest(s: ProgressionSession): number | null {
  const lifted = working(s.sets).filter((x) => x.completed && x.weightKg !== null && x.weightKg > 0);
  return lifted.length > 0 ? Math.max(...lifted.map((x) => x.weightKg!)) : null;
}

/**
 * The last session's weight in the client's units, on the plate grid: an exact kg value (kgToInput, so 61.25 stays
 * 61.25) or whole pounds, kept when it is on a half plate (61.25 kg, 102.5 lb: typed on purpose), otherwise snapped
 * to the nearest plate step (a converted 45 kg = 99 lb becomes 100 lb).
 */
export function onPlates(kg: number, units: Units): number {
  const shown = kgToInput(kg, units);
  const half = PLATE[units] / 2;
  const onHalf = Math.abs(shown / half - Math.round(shown / half)) < 1e-6;
  return onHalf ? shown : Math.round(shown / PLATE[units]) * PLATE[units];
}

/** A drop set's share of the set before it (approved Superset board SS3). */
const DROP_SHARE = 0.75;

/**
 * The weight a new drop set starts at: 75% of the set just done (or its planned weight), rounded DOWN to the plate
 * step in the client's units (5 lb / 2.5 kg). 60 lb → 45 lb, 15 lb → 10 lb, 30 kg → 22.5 kg. Always lighter than the
 * set before it: null when 75% is below one step (nothing lighter to drop to), or there is no weight to start from.
 */
export function dropSetWeightKg(baseKg: number | null, units: Units): number | null {
  if (baseKg === null || !(baseKg > 0)) return null;
  const plate = PLATE[units];
  const shown = kgToInput(baseKg, units) * DROP_SHARE;
  // A hair of tolerance so 45.000000001 (float maths from a kg round trip) stays 45, not 40.
  const steps = Math.floor(shown / plate + 1e-9);
  return steps >= 1 ? toKg(steps * plate, units) : null;
}

function missedBottom(s: ProgressionSession, r: Range[]): boolean {
  return working(s.sets).some((x, n) => x.completed && x.reps !== null && x.reps < rangeAt(r, n).bottom);
}

/**
 * The next suggested weight for one exercise, or null to keep today's pre-fill (hold, or nothing to go on).
 * - Up: every working set of the last session done at (or above) the top of its range: stepUp on the last session's
 *   heaviest working weight.
 * - Down: the last two sessions, both at the same heaviest weight, each had a done working set below the bottom of its
 *   range: −10%, rounded to the nearest 5 lb / 2.5 kg.
 * The last weight is first put on the plate grid (onPlates), so a weight logged in other units snaps to plates; the
 * rise from what was actually lifted is never more than the step (4 kg goes to 6.25, not 7.5).
 * Only weight-and-reps exercises with a rep range on every working set and a weight lifted last time qualify, and a
 * weight the coach typed on any working set always wins (no suggestion).
 */
export function nextSuggestion(
  history: readonly ProgressionSession[],
  prescription: Prescription,
  region: BodyRegion,
  units: Units,
  /** True when an open flag holds increases (flag-hold.ts). */
  holdUp = false,
): Suggestion | null {
  if (!countsWeightTimesReps(prescription.trackingType)) return null;
  // Assisted lifts (assisted pull-up, band-assisted): the weight is help, and more help is easier, so "+5" or "-10%" would
  // move the wrong way.
  const style = prescription.loadStyle ?? (prescription.exerciseName ? loadStyleOf(prescription.exerciseName) : 'weight');
  if (style === 'assisted') return null;
  if (working(prescription.sets).some((s) => s.weightKg !== null)) return null;
  const r = ranges(prescription);
  const last = history[0];
  if (!r || !last) return null;
  const fromWeightKg = heaviest(last);
  if (fromWeightKg === null) return null;
  const from = onPlates(fromWeightKg, units);

  if (allAtTop(last, r)) {
    if (holdUp) return null;
    const step = stepUp(from, units, region, prescription.weightPerSide);
    const actual = liftedWeight(fromWeightKg, units);
    const half = PLATE[units] / 2;
    let to = from + step;
    if (to - actual > step + 1e-9) to = Math.floor((actual + step) / half + 1e-9) * half;
    return to > actual ? suggestion('up', fromWeightKg, to, units, prescription) : null;
  }
  const before = history[1];
  // Two misses in a row at the same weight: a miss just after a drop (at the new weight) doesn't count twice.
  if (before && heaviest(before) === fromWeightKg && missedBottom(last, r) && missedBottom(before, r)) {
    const plate = PLATE[units];
    const to = Math.round((from * DELOAD) / plate) * plate;
    if (to <= 0 || to >= from || to >= liftedWeight(fromWeightKg, units)) return null;
    return suggestion('down', fromWeightKg, to, units, prescription);
  }
  return null;
}

/** How far a snap may move a weight and still be the same load (45 kg reads 99 lb, loaded as 100). */
const SAME_LOAD = 0.011;

/**
 * The weight last lifted, in the client's units, for measuring the change: the plate weight when the snap is only unit
 * conversion rounding, else what was really lifted.
 */
export function liftedWeight(fromWeightKg: number, units: Units): number {
  const shown = kgToInput(fromWeightKg, units);
  const snapped = onPlates(fromWeightKg, units);
  return Math.abs(snapped - shown) <= shown * SAME_LOAD ? snapped : shown;
}

/** A suggestion of `to` (in the client's units) after lifting `fromWeightKg`, with the real change for the hint. */
export function suggestion(change: 'up' | 'down', fromWeightKg: number, to: number, units: Units, p: Prescription): Suggestion {
  const delta = Math.round((to - liftedWeight(fromWeightKg, units)) * 100) / 100;
  return { change, fromWeightKg, weightKg: toKg(to, units), delta, ...(p.weightPerSide ? { perSide: true as const } : {}) };
}

/** "↑ +5 lb", "↓ −15 lb", "↑ +2.5 lb per side". */
export function progressionHint(s: Suggestion, units: Units): string {
  const side = s.perSide ? ' per side' : '';
  return s.delta >= 0 ? `↑ +${s.delta} ${units}${side}` : `↓ −${-s.delta} ${units}${side}`;
}

/** A lighter working set scaled with the heaviest: on plates (half plates when a full one would be more than the step). */
function scaledSetKg(kg: number, rawKg: number, s: Suggestion, units: Units): number {
  const half = PLATE[units] / 2;
  const was = kgToInput(kg, units);
  const up = s.change === 'up';
  let to = onPlates(rawKg, units);
  if (to <= 0) return kg;
  const tooFar = () => up && to - was > s.delta + 1e-9;
  const wrongWay = () => (up ? to < was : to > was);
  if (tooFar() || wrongWay()) to = Math.round(kgToInput(rawKg, units) / half) * half;
  if (tooFar()) to = Math.floor((was + s.delta) / half + 1e-9) * half;
  return to > 0 && !wrongWay() ? toKg(to, units) : kg;
}

/**
 * Last time with the suggestion applied, for the shared pre-fill (resolveSetValues rule 6): the heaviest working set
 * gets the suggested weight and every other working set is scaled by the same share, so a pyramid keeps its shape
 * (reps stay what was done). A set that would round to zero keeps its weight; working sets with no weight
 * get the suggested weight. With units, the scaled lighter sets are put back on the plate grid (half plates when a full one would jump further
 * than the step). Warm-ups and drops are untouched. The coach's numbers and the client's own changes still
 * come first.
 */
export function withSuggestion(lastTime: readonly ResultSet[], s: Suggestion | null, units?: Units): readonly ResultSet[] {
  if (!s) return lastTime;
  const weights = lastTime.filter((r) => r.setType === 'normal' && (r.actualWeightKg ?? 0) > 0).map((r) => r.actualWeightKg!);
  const heaviestKg = weights.length > 0 ? Math.max(...weights) : 0;
  const scale = heaviestKg > 0 ? s.weightKg / heaviestKg : 1;
  const out = lastTime.map((r) => {
    if (r.setType !== 'normal') return r;
    const w = r.actualWeightKg;
    if (w === null || !(w > 0)) return { ...r, actualWeightKg: s.weightKg };
    const raw = w === heaviestKg ? s.weightKg : Math.round(w * scale * 1e6) / 1e6;
    if (!(raw > 0)) return r;
    if (w === heaviestKg || !units) return { ...r, actualWeightKg: raw };
    return { ...r, actualWeightKg: scaledSetKg(w, raw, s, units) };
  });
  if (!out.some((r) => r.setType === 'normal')) {
    out.push({ setType: 'normal', actualReps: null, actualWeightKg: s.weightKg, actualDurationS: null, actualDistanceM: null });
  }
  return out;
}

export function prescriptionOfLogExercise(ex: Pick<LogExerciseDoc, 'trackingType' | 'sets' | 'weightPerSide'> & { exerciseName?: string }): Prescription {
  return {
    trackingType: ex.trackingType,
    exerciseName: ex.exerciseName,
    weightPerSide: ex.weightPerSide,
    sets: ex.sets.map((s) => ({ setType: s.setType, repsMin: s.target.repsMin, repsMax: s.target.repsMax, weightKg: s.target.weightKg })),
  };
}

export function prescriptionOfWorkoutExercise(ex: Pick<WorkoutExerciseDoc, 'trackingType' | 'sets' | 'weightPerSide'> & { exerciseName?: string }): Prescription {
  return {
    trackingType: ex.trackingType,
    exerciseName: ex.exerciseName,
    weightPerSide: ex.weightPerSide,
    sets: ex.sets.map((s) => ({ setType: s.setType, repsMin: s.targetRepsMin, repsMax: s.targetRepsMax, weightKg: s.targetWeightKg })),
  };
}

const SET_TYPE_VALUES: readonly SetType[] = ['normal', 'warmup', 'drop'];
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

/**
 * The rows of the progression_history database function, grouped per exercise id. Rows arrive ordered by exercise,
 * session (1 = most recent) and set; numbers may arrive as text.
 */
export function progressionHistoryFromRows(rows: unknown, flags: readonly HoldFlag[]): ProgressionHistory {
  const out: Record<string, Omit<ExerciseHistory, 'sessions'> & { sessions: Array<{ sets: ProgressionSet[] }> }> = {};
  if (!Array.isArray(rows)) return out;
  for (const raw of rows as Array<Record<string, unknown>>) {
    const id = raw.exercise_id;
    const session = num(raw.session);
    const setType = raw.set_type as SetType;
    if (typeof id !== 'string' || session === null || session < 1 || !SET_TYPE_VALUES.includes(setType)) continue;
    const muscles = Array.isArray(raw.primary_muscles) ? raw.primary_muscles.filter((m): m is string => typeof m === 'string') : [];
    const entry = (out[id] ??= { region: exerciseRegion(muscles), primaryMuscles: muscles, flags, sessions: [] });
    while (entry.sessions.length < session) entry.sessions.push({ sets: [] });
    entry.sessions[session - 1]!.sets.push({
      setType,
      completed: raw.completed === true,
      reps: num(raw.actual_reps),
      weightKg: num(raw.actual_weight_kg),
    });
  }
  return out;
}

type ExerciseLike = Pick<LogExerciseDoc, 'exerciseId' | 'exerciseName'>;
type LogExerciseLike = ExerciseLike & Pick<LogExerciseDoc, 'trackingType' | 'sets' | 'weightPerSide'>;

/** The open-flag hold's coach hint for this exercise, or null when nothing holds it. */
const holdOf = (ex: ExerciseLike, h: ExerciseHistory, clientFirstName: string): string | null =>
  flagHoldHint({ name: ex.exerciseName, primaryMuscles: h.primaryMuscles }, h.flags, clientFirstName);

/** The hint when an increase was due and an open flag holds it, else null. */
function heldHint(ex: ExerciseLike, h: ExerciseHistory, p: Prescription, units: Units, clientFirstName: string): string | null {
  return nextSuggestion(h.sessions, p, h.region, units)?.change === 'up' ? holdOf(ex, h, clientFirstName) : null;
}

/** The one place a history becomes a suggestion, so every caller passes the open-flag hold. */
function heldSuggestion(ex: ExerciseLike, h: ExerciseHistory, p: Prescription, units: Units): Suggestion | null {
  return nextSuggestion(h.sessions, p, h.region, units, holdOf(ex, h, '') !== null);
}

/** What a client reads when their increase is held: no reason, swap or coach wording. */
export const CLIENT_HOLD_NOTE = 'Weight held: you have an open injury or pain note. Check with your coach before adding weight.';

/** The suggestion for one log exercise (the exercise actually being done), or null. */
export function suggestionForLogExercise(ex: LogExerciseLike, history: ProgressionHistory, units: Units): Suggestion | null {
  const h = history[ex.exerciseId];
  return h ? heldSuggestion(ex, h, prescriptionOfLogExercise(ex), units) : null;
}

/** The coach's line when this log exercise's increase is held by an open flag, else null. */
export function heldHintForLogExercise(ex: LogExerciseLike, history: ProgressionHistory, units: Units, clientFirstName: string): string | null {
  const h = history[ex.exerciseId];
  return h ? heldHint(ex, h, prescriptionOfLogExercise(ex), units, clientFirstName) : null;
}

/** Last time as the pre-fill should read it for this log exercise: withSuggestion of its suggestion. */
export function prefillLastTime(
  ex: LogExerciseLike,
  lastTime: readonly ResultSet[],
  history: ProgressionHistory,
  units: Units,
): readonly ResultSet[] {
  return withSuggestion(lastTime, suggestionForLogExercise(ex, history, units), units);
}

/** Suggestions for every exercise of a log (pick-one options included), keyed by log exercise id. */
export function suggestionsForLog(log: Pick<WorkoutLogDoc, 'blocks'>, history: ProgressionHistory, units: Units): Record<string, Suggestion> {
  const out: Record<string, Suggestion> = {};
  for (const ex of log.blocks.flatMap((b) => b.exercises)) {
    const s = suggestionForLogExercise(ex, history, units);
    if (s) out[ex.id] = s;
  }
  return out;
}

/** Suggestions for every exercise of a planned workout, keyed by workout exercise id (for the coach's views). */
export function suggestionsForWorkout(doc: Pick<WorkoutDoc, 'blocks'>, history: ProgressionHistory, units: Units): Record<string, Suggestion> {
  const out: Record<string, Suggestion> = {};
  for (const ex of doc.blocks.flatMap((b) => b.exercises)) {
    const h = history[ex.exerciseId];
    const s = h ? heldSuggestion(ex, h, prescriptionOfWorkoutExercise(ex), units) : null;
    if (s) out[ex.id] = s;
  }
  return out;
}

/** The coach's held lines for a planned workout, keyed by workout exercise id. */
export function heldHintsForWorkout(
  doc: Pick<WorkoutDoc, 'blocks'>,
  history: ProgressionHistory,
  units: Units,
  clientFirstName: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ex of doc.blocks.flatMap((b) => b.exercises)) {
    const h = history[ex.exerciseId];
    const hint = h ? heldHint(ex, h, prescriptionOfWorkoutExercise(ex), units, clientFirstName) : null;
    if (hint) out[ex.id] = hint;
  }
  return out;
}
