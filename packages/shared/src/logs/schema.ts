import { z } from 'zod';
import { isRawObject, mapRawArray, withKnownTrackingType, withReadableExerciseOptions, type RawObject } from '../exercises/lenient';
import { TRACKING_TYPES } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import { MAX_CHOICE_OPTIONS, MIN_CHOICE_OPTIONS } from '../workouts/sections';
import { AMRAP_MAX_EXERCISES, AMRAP_MAX_ROUND_REPS, AMRAP_MAX_SECONDS, AmrapPlan, BLOCK_KINDS, SET_TYPES, WorkoutSectionDoc } from '../workouts/schema';
import { MAX_INCLINE_PCT, MAX_LEVEL } from '../workouts/cardio';

/** Incline % (cardio_incline only). Optional: logs from before cardio, and older builds' saves, have no key. */
const InclinePct = z.number().min(0).max(MAX_INCLINE_PCT).nullable().optional();
/** Machine level (cardio_level only), optional like incline. */
const Level = z.number().int().min(0).max(MAX_LEVEL).nullable().optional();

/** The most pages (blocks: an exercise, a superset or a pick-one group) one log holds (the server refuses more). */
export const MAX_LOG_BLOCKS = 30;

export const LOG_STATUSES = ['in_progress', 'completed', 'discarded'] as const;
export type LogStatus = (typeof LOG_STATUSES)[number];

const TrackingTypeSchema = z.custom<TrackingType>((v) => TRACKING_TYPES.includes(v as TrackingType), {
  message: 'Unknown tracking type.',
});

/** A snapshot of the planned set, so later edits to the plan never change the log. */
export const LogSetTarget = z.object({
  repsMin: z.number().int().min(1).max(1000).nullable(),
  repsMax: z.number().int().min(1).max(1000).nullable(),
  weightKg: z.number().min(0).max(1000).nullable(),
  durationS: z.number().int().min(1).max(86400).nullable(),
  distanceM: z.number().gt(0).max(1_000_000).nullable(),
  inclinePct: InclinePct,
  level: Level,
  toFailure: z.boolean(),
  restSeconds: z.number().int().min(0).max(3600).nullable(),
});
export type LogSetTarget = z.infer<typeof LogSetTarget>;

export const LogSetDoc = z.object({
  id: z.uuid(),
  setType: z.enum(SET_TYPES),
  target: LogSetTarget,
  actualReps: z.number().int().min(0).max(1000).nullable(),
  actualWeightKg: z.number().min(0).max(1000).nullable(),
  actualDurationS: z.number().int().min(0).max(86400).nullable(),
  actualDistanceM: z.number().min(0).max(1_000_000).nullable(),
  actualInclinePct: InclinePct,
  actualLevel: Level,
  completedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type LogSetDoc = z.infer<typeof LogSetDoc>;

/**
 * One way of doing a planned exercise that has coach-added substitutes: the planned exercise itself
 * (substituteId null) or one substitute (its WorkoutSubstituteDoc id), with a snapshot of its planned sets.
 */
export const LogSubstituteOption = z.object({
  substituteId: z.uuid().nullable(),
  exerciseId: z.uuid(),
  exerciseName: z.string(),
  trackingType: TrackingTypeSchema,
  /** The coach's note on that option ("use the blue band"); options saved before notes have none. */
  note: z.string().max(500).nullable().default(null),
  /** The plan's Each side and Tempo for that option (only the planned exercise has them); older options have none. */
  eachSide: z.boolean().optional(),
  /** The plan's Weight per side ("lb / side") for that option; only the planned exercise has it. */
  weightPerSide: z.boolean().optional(),
  /** The library's "/ leg" or "/ side" wording of that option's exercise, so choosing it moves the label (older options have none). */
  perSide: z.enum(['side', 'leg']).nullable().optional(),
  tempo: z.string().max(40).nullable().optional(),
  sets: z
    .array(z.object({ setType: z.enum(SET_TYPES), target: LogSetTarget }))
    .min(1)
    .max(30),
});
export type LogSubstituteOption = z.infer<typeof LogSubstituteOption>;

/**
 * What a log exercise was just before its first free swap (swapLogExercise), so Undo (undoSwapLogExercise) can put it
 * back exactly: the exercise, its plan options and each set's target and numbers by set id (the swap clears targets
 * and numbers the new exercise doesn't use). Kept until Undo; a later swap keeps the first one's snapshot.
 */
export const LogSwapSnapshot = z.object({
  exerciseId: z.uuid(),
  exerciseName: z.string().max(200),
  trackingType: TrackingTypeSchema,
  swappedFromExerciseId: z.uuid().nullable(),
  eachSide: z.boolean().optional(),
  weightPerSide: z.boolean().optional(),
  tempo: z.string().max(40).nullable().optional(),
  substituteId: z.uuid().nullable().default(null),
  substituteOptions: z.array(LogSubstituteOption).max(4).default([]),
  /**
   * What the swap(s) did to the sets, at most one entry per set there is (max 30), read and written by swap-weight.ts.
   * With the key (even empty) every number means what the exercise now says. Without it an older build made the swap or
   * saved over it: a kg equal to the original's is then still the original's (swapUnmarked).
   * - `setId`: the set.
   * - `convertedKg`: the kg the swap, or an Undo, produced for this set by converting it; the set counts as converted
   *   while its weight is still exactly this (the client changing it makes it their own number). Never pre-fills.
   * - `exerciseId`, `completedAt`: the exercise the set was ticked on and when. While the set still has that tick and the
   *   exercise is another one now, it counts for no personal best (doneBeforeSwapSetIds). Without them it is unknown and
   *   counts as it always did. An entry can have convertedKg, these two, or both.
   * - `assisted`: whether that exercise was an assisted one (its weight is help, not load), saved with the tick so a swap
   *   or Undo never has to guess the kind of a number from its size. Absent on marks from before it (swap-weight.ts guesses).
   * A removed set's entry goes at the next swap (kept until then: a deleted set can be put back).
   * After Undo or a swap back the snapshot may stay with only these entries, naming the exercise being done (activeSwap reads
   * that as no swap).
   */
  done: z.array(z.object({ setId: z.uuid(), convertedKg: z.number().min(0).max(1000).optional(), exerciseId: z.uuid().optional(), completedAt: z.string().optional(), assisted: z.boolean().optional() })).max(30).optional(),
  /**
   * The kinds of number that an exercise since the original doesn't measure, so the swap to it cleared them. After
   * more swaps an empty one is then the swap's doing, and Undo brings the original's back; without the entry it was
   * cleared on purpose and stays empty.
   */
  cleared: z.array(z.enum(['reps', 'weight', 'duration', 'distance', 'incline', 'level'])).max(6).optional(),
  sets: z
    .array(
      z.object({
        id: z.uuid(),
        setType: z.enum(SET_TYPES),
        target: LogSetTarget,
        actualReps: z.number().int().min(0).max(1000).nullable(),
        actualWeightKg: z.number().min(0).max(1000).nullable(),
        actualDurationS: z.number().int().min(0).max(86400).nullable(),
        actualDistanceM: z.number().min(0).max(1_000_000).nullable(),
        actualInclinePct: InclinePct,
        actualLevel: Level,
        /** The kg here was itself a converted one (an earlier swap and Undo), so it is again when it comes back. */
        converted: z.boolean().optional(),
      }),
    )
    .max(30),
});
export type LogSwapSnapshot = z.infer<typeof LogSwapSnapshot>;

/**
 * The exercise's own fields (exerciseId, name, tracking type, sets) are always what the client is doing. When the
 * plan gave this exercise substitutes, `substituteOptions` lists every way to do it (the planned exercise first)
 * and `substituteId` says which one the fields are: null for the planned exercise. Choosing another option
 * (chooseSubstitute) swaps the fields, so everything that counts sets, volume or PRs only ever sees the exercise
 * actually done, and options not chosen have no logged sets at all.
 */
export const LogExerciseDoc = z.object({
  id: z.uuid(),
  exerciseId: z.uuid(),
  exerciseName: z.string(),
  trackingType: TrackingTypeSchema,
  plannedWorkoutExerciseId: z.uuid().nullable(),
  swappedFromExerciseId: z.uuid().nullable(),
  note: z.string().max(500).nullable(),
  /**
   * The plan's Each side and Tempo ("3-1-1-0"), snapshotted when the log starts. Optional: logs from before them,
   * and free-added exercises, have neither.
   */
  eachSide: z.boolean().optional(),
  /**
   * The plan's Weight per side, snapshotted like eachSide: the weights are the plates on each side ("60 lb / side").
   * PRs and progress compare the per-side numbers as entered; the total weight lifted doubles them (logs/volume.ts). Optional like eachSide.
   */
  weightPerSide: z.boolean().optional(),
  tempo: z.string().max(40).nullable().optional(),
  /** The library's per-side wording ("REPS / LEG"), a display field read with the log (never saved). */
  perSide: z.enum(['side', 'leg']).nullable().optional(),
  sets: z.array(LogSetDoc).min(1).max(30),
  /** Logs saved before substitutes have neither. */
  substituteId: z.uuid().nullable().default(null),
  substituteOptions: z.array(LogSubstituteOption).max(4).default([]),
  /**
   * Set by a free swap (the exercise before it), cleared by Undo. Optional and absent on logs from before Undo and on
   * docs from older phone builds; the server keeps what it has when a doc leaves the key out.
   */
  swappedFrom: LogSwapSnapshot.nullable().optional(),
});
export type LogExerciseDoc = z.infer<typeof LogExerciseDoc>;

/** The most rounds one AMRAP counts (the database checks the same). */
export const AMRAP_MAX_ROUNDS = 500;

/** A time on the phone's clock (ms since 1970). */
const EpochMs = z.number().int().min(0);
/** Running time of an AMRAP (ms): never more than its longest length. */
const RunMs = z.number().int().min(0).max(AMRAP_MAX_SECONDS * 1000);
/** Reps per round of each exercise, in the block's exercise order (1 to 100 each). */
const RoundReps = z.array(z.number().int().min(1).max(AMRAP_MAX_ROUND_REPS)).min(1).max(AMRAP_MAX_EXERCISES);

/**
 * One finished round: `ms` = running time passed at the tap (null for a round added by hand at the end), `reps` =
 * the reps per round that were set at that tap.
 */
export const AmrapLap = z.object({ ms: RunMs.nullable(), reps: RoundReps });
export type AmrapLap = z.infer<typeof AmrapLap>;

/**
 * The AMRAP clock as the phone keeps it (logs/amrap.ts reads and writes it). All times are RUNNING time, so pauses
 * are left out by design: while running, time passed = bankedMs + (now - runAt); paused, runAt is null.
 * - `startedAt`: when Start was pressed (null before it, while only `roundReps` is set).
 * - `bankedMs`: time passed at the last start, pause or resume.
 * - `laps`: one per finished round, oldest first; a round's time is the difference between two `ms`.
 * - `roundReps`: reps for the round in progress and later ones; null = the coach's.
 * - `endedAt`: when the time ran out or End was pressed (the clock never runs again after it).
 * - `savedAt`: when Save score was pressed.
 * The block's `rounds` is the number of laps. amrapStateProblems lists the rules that need the block.
 */
export const AmrapState = z.object({
  startedAt: EpochMs.nullable(),
  runAt: EpochMs.nullable(),
  bankedMs: RunMs,
  laps: z.array(AmrapLap).max(AMRAP_MAX_ROUNDS),
  roundReps: RoundReps.nullable(),
  endedAt: EpochMs.nullable(),
  savedAt: EpochMs.nullable(),
});
export type AmrapState = z.infer<typeof AmrapState>;

/** A log's AMRAP: the plan's time and name (a snapshot), the score (null: not started) and the clock (null: none yet, or logged in person). */
export const AmrapLog = AmrapPlan.extend({
  rounds: z.number().int().min(0).max(AMRAP_MAX_ROUNDS).nullable(),
  state: AmrapState.nullable(),
});
export type AmrapLog = z.infer<typeof AmrapLog>;

/**
 * True when an AMRAP exercise's plan reps per round, read from its sets as stored in a log, are over the limit: the first
 * set's target repsMin when it is a number, else its repsMax. Exactly the database's check (private.apply_log_amrap,
 * review 28 Dec ruling a), so a log this build accepts is never refused there. Takes raw data too (the lenient read).
 */
export function amrapLogRepsOver(sets: unknown): boolean {
  const first: unknown = Array.isArray(sets) ? sets[0] : null;
  const target = isRawObject(first) && isRawObject(first.target) ? first.target : null;
  if (!target) return false;
  const reps = typeof target.repsMin === 'number' ? target.repsMin : typeof target.repsMax === 'number' ? target.repsMax : null;
  return reps !== null && reps > AMRAP_MAX_ROUND_REPS;
}

/**
 * What is wrong with a log block's AMRAP score and clock (empty when fine): every reps list as long as the exercise
 * list; lap times rising, at most the full time, and blank (null) only at the end; once started, rounds = number of
 * laps (with no clock, as in person, there are no laps and rounds is free).
 */
export function amrapStateProblems(amrap: AmrapLog, exerciseCount: number): string[] {
  const out: string[] = [];
  const st = amrap.state;
  if (!st) return out;
  const full = amrap.seconds * 1000;
  if (st.roundReps !== null && st.roundReps.length !== exerciseCount) out.push('Reps per round need one number per exercise.');
  let last = -1;
  let blank = false;
  for (const lap of st.laps) {
    if (lap.reps.length !== exerciseCount) out.push("A round's reps need one number per exercise.");
    if (lap.ms === null) {
      blank = true;
      continue;
    }
    if (blank) out.push('A round with a time must come before the rounds added by hand.');
    if (lap.ms <= last) out.push('Round times must rise.');
    if (lap.ms > full) out.push('A round time is past the end.');
    last = lap.ms;
  }
  if (st.bankedMs > full) out.push('The clock is past the end.');
  if (st.startedAt === null ? st.laps.length > 0 : amrap.rounds !== st.laps.length) {
    out.push('The rounds must match the rounds done.');
  }
  return [...new Set(out)];
}

export const LogBlockDoc = z.object({
  id: z.uuid(),
  sectionId: z.uuid().nullable().default(null),
  /** For a pick-one group: the log exercise the client chose; null until they choose. */
  pickedExerciseId: z.uuid().nullable().default(null),
  kind: z.enum(BLOCK_KINDS),
  exercises: z.array(LogExerciseDoc).min(1).max(10),
  /** Set: an AMRAP (AmrapLog). Nullable and optional with no default, so a log without it parses to what it did before. */
  amrap: AmrapLog.nullable().optional(),
});
export type LogBlockDoc = z.infer<typeof LogBlockDoc>;

/**
 * A log done instead of the client's planned workout of today (Swap today's workout): the planned workout it replaced
 * (it stays on its day) and how: 'past' (a past workout done again) or 'own' (built their own). The server stores it
 * only for today's own planned workout while the coach allows swapping. Optional: older builds and the coach website
 * never send it, and the server keeps what it has when a doc leaves it out.
 */
export const LogSwap = z.object({
  replacesWorkoutId: z.uuid(),
  kind: z.enum(['past', 'own']),
});
export type LogSwap = z.infer<typeof LogSwap>;

/**
 * Superset round equality is deliberately not enforced: a client may add a set
 * to one exercise mid-workout.
 */
export const WorkoutLogDoc = z
  .object({
    id: z.uuid(),
    workoutId: z.uuid().nullable(),
    /** The shared "Any time" workout this session was started from. Missing in logs saved before it existed. */
    anyTimeWorkoutId: z.uuid().nullable().optional(),
    name: z.string().trim().min(1, 'Enter a name.').max(100, 'Keep the name to 100 characters.'),
    status: z.enum(LOG_STATUSES),
    startedAt: z.iso.datetime({ offset: true }),
    finishedAt: z.iso.datetime({ offset: true }).nullable(),
    lastActivityAt: z.iso.datetime({ offset: true }),
    autoFinished: z.boolean(),
    revision: z.number().int().min(0),
    notes: z.string().max(2000).nullable(),
    sections: z.array(WorkoutSectionDoc).max(10).default([]),
    blocks: z.array(LogBlockDoc).max(MAX_LOG_BLOCKS),
    swap: LogSwap.nullable().optional(),
  })
  .superRefine((doc, ctx) => {
    let completedSets = 0;
    const sectionIds = new Set(doc.sections.map((s) => s.id));
    doc.blocks.forEach((block, bi) => {
      if (block.sectionId !== null && !sectionIds.has(block.sectionId)) {
        ctx.addIssue({ code: 'custom', message: 'Unknown section.', path: ['blocks', bi, 'sectionId'] });
      }
      if (block.kind === 'choice' && (block.exercises.length < MIN_CHOICE_OPTIONS || block.exercises.length > MAX_CHOICE_OPTIONS)) {
        ctx.addIssue({ code: 'custom', message: 'A pick-one group needs 2 to 5 exercises.', path: ['blocks', bi, 'exercises'] });
      }
      if (block.pickedExerciseId !== null) {
        if (block.kind !== 'choice') {
          ctx.addIssue({ code: 'custom', message: 'Only a pick-one group can have a pick.', path: ['blocks', bi, 'pickedExerciseId'] });
        } else if (!block.exercises.some((e) => e.id === block.pickedExerciseId)) {
          ctx.addIssue({
            code: 'custom',
            message: "The pick must be one of the group's exercises.",
            path: ['blocks', bi, 'pickedExerciseId'],
          });
        }
      }
      if (block.amrap) {
        if (block.kind === 'choice') {
          ctx.addIssue({ code: 'custom', message: "A pick-one group can't be an AMRAP.", path: ['blocks', bi, 'kind'] });
        }
        if (block.exercises.length > AMRAP_MAX_EXERCISES) {
          ctx.addIssue({ code: 'custom', message: `An AMRAP holds at most ${AMRAP_MAX_EXERCISES} exercises.`, path: ['blocks', bi, 'exercises'] });
        }
        block.exercises.forEach((ex, ei) => {
          if (ex.sets.length !== 1) {
            ctx.addIssue({ code: 'custom', message: 'Each AMRAP exercise has one set.', path: ['blocks', bi, 'exercises', ei, 'sets'] });
          }
          if (amrapLogRepsOver(ex.sets)) {
            ctx.addIssue({
              code: 'custom',
              message: `Set the reps per round (1 to ${AMRAP_MAX_ROUND_REPS}).`,
              path: ['blocks', bi, 'exercises', ei, 'sets', 0, 'target'],
            });
          }
        });
        for (const message of amrapStateProblems(block.amrap, block.exercises.length)) {
          ctx.addIssue({ code: 'custom', message, path: ['blocks', bi, 'amrap', 'state'] });
        }
      }
      if (block.kind === 'superset' && block.exercises.length < 2) {
        ctx.addIssue({
          code: 'custom',
          message: 'A superset needs at least two exercises.',
          path: ['blocks', bi, 'exercises'],
        });
      }
      block.exercises.forEach((ex, ei) => {
        const keys = ex.substituteOptions.map((o) => o.substituteId);
        if (new Set(keys).size !== keys.length) {
          ctx.addIssue({
            code: 'custom',
            message: 'Each substitute option appears once.',
            path: ['blocks', bi, 'exercises', ei, 'substituteOptions'],
          });
        }
        if (ex.substituteId !== null && !keys.includes(ex.substituteId)) {
          ctx.addIssue({
            code: 'custom',
            message: 'The substitute must be one of the options.',
            path: ['blocks', bi, 'exercises', ei, 'substituteId'],
          });
        }
        ex.sets.forEach((s, si) => {
          if (s.completedAt !== null) completedSets += 1;
          if (s.completedAt !== null && block.kind === 'choice' && ex.id !== block.pickedExerciseId) {
            ctx.addIssue({
              code: 'custom',
              message: 'Only the picked option can have done sets.',
              path: ['blocks', bi, 'exercises', ei, 'sets', si, 'completedAt'],
            });
          }
          if (si === 0 && s.setType === 'drop') {
            ctx.addIssue({
              code: 'custom',
              message: 'A drop set must follow a normal or warm-up set.',
              path: ['blocks', bi, 'exercises', ei, 'sets', si, 'setType'],
            });
          }
        });
      });
    });
    if (doc.status === 'completed' && completedSets === 0) {
      ctx.addIssue({ code: 'custom', message: 'Complete at least one set to finish.', path: ['status'] });
    }
  });
export type WorkoutLogDoc = z.output<typeof WorkoutLogDoc>;

/*
 * Lenient reads, for docs from the server or the phone's own storage: a tracking type this build doesn't know (a
 * newer server's) reads as FALLBACK_TRACKING_TYPE instead of failing the parse. The logged numbers are all kept: the
 * log schema doesn't tie targets or actuals to the tracking type. Writes keep using the strict schemas above.
 */

/** One substitute option as stored, with an unknown tracking type read as the fallback. */
export function parseLogSubstituteOptionLenient(raw: unknown) {
  return LogSubstituteOption.safeParse(isRawObject(raw) ? withReadableExerciseOptions(withKnownTrackingType(raw)) : raw);
}

/**
 * A stored swap snapshot, read leniently like the exercise itself; null when it can't be read (Undo is then not
 * offered, and nothing else about the exercise is lost).
 */
export function parseLogSwapSnapshotLenient(raw: unknown): LogSwapSnapshot | null {
  if (!isRawObject(raw)) return null;
  // A name past the limit is cut rather than losing the snapshot.
  const named = typeof raw.exerciseName === 'string' && raw.exerciseName.length > 200 ? { ...raw, exerciseName: raw.exerciseName.slice(0, 200) } : raw;
  const fixed = mapRawArray(withReadableExerciseOptions(withKnownTrackingType(named)), 'substituteOptions', (o) =>
    withReadableExerciseOptions(withKnownTrackingType(o)),
  );
  const parsed = LogSwapSnapshot.safeParse(fixed);
  return parsed.success ? parsed.data : null;
}

/** An exercise's swappedFrom as this build can read it: an unreadable snapshot is dropped, never the whole log. */
function withReadableSwap(e: RawObject): RawObject {
  if (e.swappedFrom === undefined || e.swappedFrom === null) return e;
  const snap = parseLogSwapSnapshotLenient(e.swappedFrom);
  if (snap) return { ...e, swappedFrom: snap };
  const rest = { ...e };
  delete rest.swappedFrom;
  return rest;
}

/** A log's swap as this build can read it: an unreadable one is dropped, never the whole log. */
function withReadableLogSwap(raw: RawObject): RawObject {
  if (raw.swap === undefined || raw.swap === null || LogSwap.safeParse(raw.swap).success) return raw;
  const rest = { ...raw };
  delete rest.swap;
  return rest;
}

/**
 * `value` as an AMRAP this build can read on a block of `kind` whose exercises have these set counts, or null: a bad
 * clock, or rules the block breaks (a pick-one group, over 8 exercises, not exactly one set each, plan reps per round
 * over 100: `repsOver`, from amrapLogRepsOver). Used for logs read
 * from the phone's storage and from the server's rows (logs/tree.ts).
 */
export function readableAmrapLog(value: unknown, kind: unknown, setCounts: readonly number[], repsOver = false): AmrapLog | null {
  if (value === undefined || value === null || repsOver) return null;
  const parsed = AmrapLog.safeParse(value);
  const fits =
    parsed.success &&
    kind !== 'choice' &&
    setCounts.length <= AMRAP_MAX_EXERCISES &&
    setCounts.every((n) => n === 1) &&
    amrapStateProblems(parsed.data, setCounts.length).length === 0;
  return fits ? parsed.data : null;
}

/**
 * A block's AMRAP as this build can read it: an unreadable one (bad clock, or rules the block breaks) is dropped and its
 * block id put in `dropped`, never the whole log. The sets keep their totals and ticks.
 */
function withReadableAmrap(b: RawObject, dropped: string[]): RawObject {
  if (b.amrap === undefined || b.amrap === null) return b;
  const exercises: unknown[] = Array.isArray(b.exercises) ? b.exercises : [];
  const setCounts = exercises.map((e) => (isRawObject(e) && Array.isArray(e.sets) ? e.sets.length : 0));
  const repsOver = exercises.some((e) => isRawObject(e) && amrapLogRepsOver(e.sets));
  if (readableAmrapLog(b.amrap, b.kind, setCounts, repsOver)) return b;
  dropped.push(typeof b.id === 'string' ? b.id : '');
  const rest = { ...b };
  delete rest.amrap;
  return rest;
}

/**
 * A log saved on the phone or sent by the server, with unknown tracking types read as the fallback. An unreadable
 * AMRAP is dropped, not the log; `amrapDropped` names those blocks (review 28 Dec). A log read with a drop must never
 * be saved back as it is: the save would lose that AMRAP (amrapsLost; draft-edits holds such a change back).
 */
export function parseWorkoutLogDocLenient(raw: unknown) {
  const amrapDropped: string[] = [];
  if (!isRawObject(raw)) return Object.assign(WorkoutLogDoc.safeParse(raw), { amrapDropped });
  const fixed = mapRawArray(withReadableLogSwap(raw), 'blocks', (b) =>
    mapRawArray(withReadableAmrap(b, amrapDropped), 'exercises', (e) =>
      mapRawArray(withReadableSwap(withReadableExerciseOptions(withKnownTrackingType(e))), 'substituteOptions', (o) =>
        withReadableExerciseOptions(withKnownTrackingType(o)),
      ),
    ),
  );
  return Object.assign(WorkoutLogDoc.safeParse(fixed), { amrapDropped });
}

/** The blocks that had an AMRAP in `before` and lost it in `after` (same block id, no AMRAP now): a save must not do that. */
export function amrapsLost(before: WorkoutLogDoc, after: WorkoutLogDoc): string[] {
  const now = new Map(after.blocks.map((b) => [b.id, b] as const));
  return before.blocks.flatMap((b) => {
    const a = now.get(b.id);
    return b.amrap && a && !a.amrap ? [b.id] : [];
  });
}
