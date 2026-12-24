import { flagHeadline, type ClientFlag } from '../anatomy/flags';
import { exerciseCautions } from '../safety/contraindications';
import { isMuscleId, type MuscleId } from '../anatomy/muscles';
import type { TrackingType } from '../exercises/tracking';
import type { WorkoutBlockDoc, WorkoutDoc, WorkoutExerciseDoc } from '../workouts/schema';
import { targetFieldsFor } from '../workouts/targets';
import { DOSE_LIMITS, type CorrectiveDirection, type CorrectiveDose } from './correctives';
import type { ConfirmedGroup, MarkSide } from './marks';
import { findingRule, type EvidenceLevel } from './rules';

/**
 * Exercises per confirmed muscle (board AS5) and the suggested corrective workout they make (AS5b).
 *
 * Options for a group (one confirmed muscle and status): the coach's own corrective exercises tagged to that muscle,
 * a side the group has, and the matching direction (under → strengthen, over → release / stretch) come first, marked
 * "Yours"; then built-in defaults, the ones the group's findings recommend first, with their evidence. 2–4 options:
 * built-ins fill up to four (at least one is always offered when there is one).
 */

/** A muscle tag of a corrective exercise: a muscle group on one side ('none' for abs). */
export type MuscleTag = { muscleId: MuscleId; side: MarkSide };

/** A corrective exercise ready to offer: the coach's own (corrective_exercises) or a built-in found in the library. */
export type CorrectiveChoice = {
  exerciseId: string;
  name: string;
  trackingType: TrackingType;
  imageUrl: string | null;
  direction: CorrectiveDirection;
  muscles: readonly MuscleTag[];
  dose: CorrectiveDose;
  /** The coach's own (corrective_exercises.id), or null for a built-in. */
  correctiveId: string | null;
  /** Built-ins only. */
  builtinKey: string | null;
  /** The library's muscle words, for the flag cautions. */
  primaryMuscles?: readonly string[];
  evidence: EvidenceLevel | null;
};

export type ExerciseOption = CorrectiveChoice & {
  yours: boolean;
  /** For a recommended built-in, the finding it is for ("knees cave in"). */
  forLabel: string | null;
  /** The open flag that calls for a look at this exercise, or null. */
  caution: CautionFlag | null;
  /** An open flag this exercise could not be checked against (unrecognised, or only a draft rule), or null. */
  unchecked: CautionFlag | null;
  /** The safety rules know this exercise. False: they cannot check it, whatever the flags. */
  known: boolean;
};

type CautionFlag = Pick<ClientFlag, 'region' | 'side' | 'type' | 'status' | 'note'>;

export type OptionGroup = ConfirmedGroup & { options: ExerciseOption[] };

export const MAX_OPTIONS = 4;

/**
 * Built-ins the safety rules recognise only by a word in the name ("extension"), so their answer can't be trusted for
 * these open flags: treated as not checked. A hold until the head coach signs off the stretch rules (24 Dec 2026).
 */
const HELD_FOR: Readonly<Record<string, readonly CautionFlag['region'][]>> = {
  thoracic_extension_foam_roller: ['neck', 'lower_back', 'shoulders', 'rotator_cuff'],
};

const lowerFirst = (s: string) => (/^[A-Z]{2,}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

function tagged(choice: CorrectiveChoice, g: ConfirmedGroup): boolean {
  return choice.direction === g.status && choice.muscles.some((t) => t.muscleId === g.muscleId && g.sides.includes(t.side));
}

/**
 * The options of each group. `coach` are the coach's own (any order: kept as given), `builtins` the built-ins found in
 * the library (BUILTIN_CORRECTIVES order); `labels` names each checkpoint ("Knees cave in"). A built-in whose exercise
 * the coach also tagged shows once, as theirs.
 */
export function exerciseOptions(
  groups: readonly ConfirmedGroup[],
  coach: readonly CorrectiveChoice[],
  builtins: readonly CorrectiveChoice[],
  labels: Readonly<Record<string, string>> = {},
  /** The client's flags: built-ins that are cautioned or unchecked go after the others and are always listed. */
  flags: readonly CautionFlag[] = [],
): OptionGroup[] {
  const regional = flags.find((f) => f.status === 'open' && f.region !== null) ?? null;
  const checkOf = (c: CorrectiveChoice): Pick<ExerciseOption, 'caution' | 'unchecked' | 'known'> => {
    const { checked, cautions } = exerciseCautions({ name: c.name, primaryMuscles: c.primaryMuscles ?? [] }, flags);
    const caution = cautions.find((x) => x.signedOff)?.flag ?? null;
    const draft = cautions[0]?.flag ?? null;
    const heldFor = HELD_FOR[c.builtinKey ?? ''] ?? [];
    const held = flags.find((f) => f.status === 'open' && heldFor.includes(f.region)) ?? null;
    return { known: checked, caution, unchecked: caution ? null : (draft ?? held ?? (checked ? null : regional)) };
  };
  const order = (o: Pick<ExerciseOption, 'caution' | 'unchecked'>) => (o.caution ? 2 : o.unchecked ? 1 : 0);
  return groups.map((g) => {
    const yours = coach.filter((c) => tagged(c, g)).map((c): ExerciseOption => ({ ...c, yours: true, forLabel: null, ...checkOf(c) }));
    const taken = new Set(yours.map((o) => o.exerciseId));
    // Rank a built-in by where the group's findings recommend it (best first); not recommended = after, list order.
    const rank = (key: string | null): { at: number; source: string | null } => {
      let best = { at: Number.POSITIVE_INFINITY, source: null as string | null };
      for (const s of g.sources) {
        const i = key ? (findingRule(s)?.exercises.indexOf(key) ?? -1) : -1;
        if (i >= 0 && i < best.at) best = { at: i, source: s };
      }
      return best;
    };
    const ranked = builtins
      .filter((b) => tagged(b, g) && !taken.has(b.exerciseId))
      .map((b, i) => ({ b, i, r: rank(b.builtinKey), check: checkOf(b) }))
      .sort((x, y) => order(x.check) - order(y.check) || x.r.at - y.r.at || x.i - y.i);
    const room = Math.max(1, MAX_OPTIONS - yours.length);
    const builtinOptions = [
      ...ranked.filter((x) => order(x.check) === 0).slice(0, room),
      ...ranked.filter((x) => order(x.check) > 0),
    ].map(({ b, r, check }): ExerciseOption => ({
      ...check,
      ...b,
      yours: false,
      forLabel: r.source ? lowerFirst(labels[r.source] ?? '') || null : null,
    }));
    return { ...g, options: [...yours, ...builtinOptions] };
  });
}

/**
 * A pick: an exercise chosen for one muscle and status, in the order picked within the group. `byCoach`: the coach added
 * it or swapped it in; otherwise the app picked it (also one saved before this was kept).
 */
export type CorrectivePick = { muscleId: MuscleId; status: 'over' | 'under'; exerciseId: string; byCoach?: boolean };

/** The app may pick it by itself: never a cautioned one, nor a built-in the safety rules cannot check. */
const pickable = (o: ExerciseOption) => o.caution === null && (o.yours || (o.unchecked === null && o.known));

/**
 * Before the coach picks: their own options, or the top built-in (board AS5 note 2); never a cautioned one, nor a
 * built-in the safety rules cannot check, open flag or not (owner's safety rule, 23 Dec 2026): those are only offered.
 */
export function defaultPicks(groups: readonly OptionGroup[]): CorrectivePick[] {
  return groups.flatMap((g) => {
    const yours = g.options.filter((o) => o.yours && pickable(o));
    const chosen = yours.length > 0 ? yours : g.options.filter((o) => !o.yours && pickable(o)).slice(0, 1);
    return chosen.map((o) => ({ muscleId: g.muscleId, status: g.status, exerciseId: o.exerciseId }));
  });
}

/** The picks that still fit the options (a mark un-confirmed or a tag removed drops its picks), in group order. */
export function livePicks(groups: readonly OptionGroup[], picks: readonly CorrectivePick[]): CorrectivePick[] {
  return groups.flatMap((g) =>
    picks.filter((p) => p.muscleId === g.muscleId && p.status === g.status && g.options.some((o) => o.exerciseId === p.exerciseId)),
  );
}

/**
 * A draft's saved picks, opened again: what the coach chose stays (with its caution line); what the app picked goes when
 * it may no longer pick it, such as after a new flag. Not for a finished assessment.
 */
export function reopenedPicks(groups: readonly OptionGroup[], saved: readonly CorrectivePick[]): CorrectivePick[] {
  return livePicks(groups, saved).filter(
    (p) => p.byCoach || groups.some((g) => g.muscleId === p.muscleId && g.status === p.status && g.options.some((o) => o.exerciseId === p.exerciseId && pickable(o))),
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_PICKS = 60;

/** The picks a save sends, checked (the database checks again), or null. */
export function checkPicks(input: unknown): CorrectivePick[] | null {
  if (!Array.isArray(input) || input.length > MAX_PICKS) return null;
  const seen = new Set<string>();
  const out: CorrectivePick[] = [];
  for (const raw of input as unknown[]) {
    if (typeof raw !== 'object' || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (!isMuscleId(p.muscleId) || (p.status !== 'over' && p.status !== 'under') || typeof p.exerciseId !== 'string' || !UUID.test(p.exerciseId)) return null;
    if (p.byCoach !== undefined && typeof p.byCoach !== 'boolean') return null;
    const key = `${p.muscleId}|${p.status}|${p.exerciseId}`;
    if (seen.has(key)) return null;
    seen.add(key);
    out.push({ muscleId: p.muscleId, status: p.status, exerciseId: p.exerciseId, ...(p.byCoach ? { byCoach: true } : {}) });
  }
  return out;
}

/** Rest between sets of a corrective exercise in the suggested workout (board AS5b: 0:45). */
export const CORRECTIVE_REST_S = 45;
/** The most exercises a suggested workout holds. */
export const MAX_WORKOUT_EXERCISES = 30;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));

/** One exercise of the workout, its sets filled in from the dose where the exercise's measurements allow it. */
function exerciseFor(choice: CorrectiveChoice, makeId: () => string): WorkoutExerciseDoc {
  const fields = targetFieldsFor(choice.trackingType);
  const sets = clamp(choice.dose.sets, 1, DOSE_LIMITS.sets);
  const reps = fields.includes('reps') && choice.dose.reps !== null ? clamp(choice.dose.reps, 1, DOSE_LIMITS.reps) : null;
  const duration = fields.includes('duration') && choice.dose.seconds !== null ? clamp(choice.dose.seconds, 1, DOSE_LIMITS.seconds) : null;
  return {
    id: makeId(),
    exerciseId: choice.exerciseId,
    exerciseName: choice.name,
    trackingType: choice.trackingType,
    note: null,
    eachSide: choice.dose.eachSide,
    tempo: null,
    substitutes: [],
    sets: Array.from({ length: sets }, () => ({
      id: makeId(),
      setType: 'normal' as const,
      targetRepsMin: reps,
      targetRepsMax: reps,
      targetWeightKg: null,
      targetDurationS: duration,
      targetDistanceM: null,
      toFailure: false,
      restSeconds: CORRECTIVE_REST_S,
      note: null,
    })),
  };
}

/** One exercise of the suggested workout, under the muscle it is for. */
export type WorkoutRow = { muscleId: MuscleId; status: 'over' | 'under'; option: ExerciseOption };
export type WorkoutSection = { status: 'over' | 'under'; rows: WorkoutRow[] };

/**
 * The suggested workout as it is listed and made: "Release and stretch" (over) then "Strengthen" (under), each in the
 * groups' and options' order, each exercise once. Only the sections with a confirmed muscle; one whose exercises were
 * all removed stays, with no rows.
 */
export function workoutSections(groups: readonly OptionGroup[], picks: readonly CorrectivePick[]): WorkoutSection[] {
  const seen = new Set<string>();
  return (['over', 'under'] as const).flatMap((status) => {
    const ofStatus = groups.filter((g) => g.status === status);
    if (ofStatus.length === 0) return [];
    const rows: WorkoutRow[] = [];
    for (const g of ofStatus) {
      for (const option of g.options) {
        const picked = picks.some((p) => p.muscleId === g.muscleId && p.status === status && p.exerciseId === option.exerciseId);
        if (!picked || seen.has(option.exerciseId) || seen.size >= MAX_WORKOUT_EXERCISES) continue;
        seen.add(option.exerciseId);
        rows.push({ muscleId: g.muscleId, status, option });
      }
    }
    return [{ status, rows }];
  });
}

const inWorkout = (groups: readonly OptionGroup[], picks: readonly CorrectivePick[]) =>
  new Set(workoutSections(groups, picks).flatMap((s) => s.rows.map((r) => r.option.exerciseId)));

/** What a row can be swapped for: the same muscle's exercises, the current one included, without those already in the workout. */
export function swapChoices(groups: readonly OptionGroup[], picks: readonly CorrectivePick[], current: CorrectivePick): ExerciseOption[] {
  const used = inWorkout(groups, picks);
  const g = groups.find((x) => x.muscleId === current.muscleId && x.status === current.status);
  return g?.options.filter((o) => o.exerciseId === current.exerciseId || !used.has(o.exerciseId)) ?? [];
}

/** What can be added to a section: each muscle's exercises not in the workout yet, each once; empty when nothing is left. */
export function addChoices(groups: readonly OptionGroup[], picks: readonly CorrectivePick[], status: 'over' | 'under'): { muscleId: MuscleId; options: ExerciseOption[] }[] {
  const used = inWorkout(groups, picks);
  if (used.size >= MAX_WORKOUT_EXERCISES) return [];
  return groups.flatMap((g) => {
    if (g.status !== status) return [];
    const options = g.options.filter((o) => !used.has(o.exerciseId));
    for (const o of options) used.add(o.exerciseId);
    return options.length > 0 ? [{ muscleId: g.muscleId, options }] : [];
  });
}

/** Takes an exercise out of the workout, under every muscle it was picked for (so it can't come back under another). */
export function removePick(picks: readonly CorrectivePick[], exerciseId: string): CorrectivePick[] {
  return picks.filter((p) => p.exerciseId !== exerciseId);
}

/** Puts another exercise, the coach's choice, in the place of the current one, for the same muscle. */
export function swapPick(picks: readonly CorrectivePick[], current: CorrectivePick, exerciseId: string): CorrectivePick[] {
  if (exerciseId === current.exerciseId) return [...picks];
  const isCurrent = (p: CorrectivePick) => p.muscleId === current.muscleId && p.status === current.status && p.exerciseId === current.exerciseId;
  return picks.flatMap((p) => (isCurrent(p) ? [{ ...p, exerciseId, byCoach: true }] : p.exerciseId === current.exerciseId ? [] : [p]));
}

/** Adds an exercise the coach chose for a muscle, once. */
export function addPick(picks: readonly CorrectivePick[], pick: CorrectivePick): CorrectivePick[] {
  const has = picks.some((p) => p.muscleId === pick.muscleId && p.status === pick.status && p.exerciseId === pick.exerciseId);
  return has ? [...picks] : [...picks, { ...pick, byCoach: true }];
}

/** "Open Left knee pain: check this exercise with John" (a cautioned exercise, wherever it is listed). */
export function cautionText(flag: CautionFlag, firstName: string): string {
  return `Open ${flagHeadline(flag)}: check this exercise with ${firstName}`;
}

/** An exercise the safety rules could not check against an open flag. */
export function uncheckedText(flag: CautionFlag): string {
  return `Not checked against the open ${flagHeadline(flag)}`;
}

/** "5 exercises for John’s 4 confirmed muscles". */
export function suggestedWorkoutLine(groups: readonly OptionGroup[], exercises: number, firstName: string): string {
  const muscles = new Set(groups.map((g) => g.muscleId)).size;
  // Nothing left in the workout: not "0 exercises" (Luis look 3, S5).
  if (exercises === 0) return `No exercises picked for ${firstName}’s ${muscles} confirmed ${muscles === 1 ? 'muscle' : 'muscles'}`;
  return `${exercises} ${exercises === 1 ? 'exercise' : 'exercises'} for ${firstName}’s ${muscles} confirmed ${muscles === 1 ? 'muscle' : 'muscles'}`;
}

/**
 * The suggested workout (AS5b), in the usual corrective order: release / stretch first (possibly overactive muscles),
 * then activate / strengthen (possibly underactive), each in the groups' order, and within a group the coach's own
 * exercises before built-ins (the options' order). Each exercise once, as straight sets with sets and reps (or seconds)
 * from its default and 45 s rest. Nothing is saved: it opens in the normal workout builder. Null when nothing is
 * picked.
 */
export function buildSuggestedWorkout(input: {
  name: string;
  groups: readonly OptionGroup[];
  picks: readonly CorrectivePick[];
  makeId: () => string;
}): WorkoutDoc | null {
  const blocks: WorkoutBlockDoc[] = workoutSections(input.groups, input.picks).flatMap((s) =>
    s.rows.map(({ option }) => ({ id: input.makeId(), sectionId: null, kind: 'straight' as const, exercises: [exerciseFor(option, input.makeId)] })),
  );
  if (blocks.length === 0) return null;
  return { id: input.makeId(), name: input.name.slice(0, 100), notes: null, sections: [], blocks };
}

/** "Corrective – Vera". */
export function suggestedWorkoutName(firstName: string): string {
  const name = firstName.trim();
  return name ? `Corrective – ${name}` : 'Corrective';
}
