import { z } from 'zod';
import { isRawObject, mapRawArray, withKnownTrackingType, withReadableExerciseOptions } from '../exercises/lenient';
import type { RawObject } from '../exercises/lenient';
import { FALLBACK_TRACKING_TYPE, TRACKING_TYPES } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import { MAX_CHOICE_OPTIONS, MIN_CHOICE_OPTIONS, sectionRuns } from './sections';
import { fitSetTargets, targetFieldsFor, trackingTypeLabel } from './targets';
import type { TargetField } from './targets';
import { MAX_INCLINE_PCT, MAX_LEVEL } from './cardio';
import { parseTempo } from './tempo';
import { setHasAnyValue } from './set-values';

export const SET_TYPES = ['normal', 'warmup', 'drop'] as const;
export type SetType = (typeof SET_TYPES)[number];

export const BLOCK_KINDS = ['straight', 'superset', 'choice'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

const TrackingTypeSchema = z.custom<TrackingType>((v) => TRACKING_TYPES.includes(v as TrackingType), {
  message: 'Unknown tracking type.',
});

export const WorkoutSetDoc = z.object({
  id: z.uuid(),
  setType: z.enum(SET_TYPES),
  targetRepsMin: z.number().int().min(1).max(1000).nullable(),
  targetRepsMax: z.number().int().min(1).max(1000).nullable(),
  targetWeightKg: z.number().min(0).max(1000).nullable(),
  targetDurationS: z.number().int().min(1).max(86400).nullable(),
  targetDistanceM: z.number().gt(0).max(1_000_000).nullable(),
  /**
   * Treadmill incline in % (0-40, one decimal), for cardio_incline exercises only. Optional: docs from before cardio,
   * and from builds that don't know it, have no key (the server then keeps what it has).
   */
  targetInclinePct: z.number().min(0).max(MAX_INCLINE_PCT).nullable().optional(),
  /** The machine's level / resistance / damper (0-100, whole), for cardio_level exercises only. Optional like incline. */
  targetLevel: z.number().int().min(0).max(MAX_LEVEL).nullable().optional(),
  toFailure: z.boolean(),
  restSeconds: z.number().int().min(0).max(3600),
  note: z.string().max(500).nullable(),
  /**
   * The coach's builder: this set still copies the exercise's first working set (shown dashed) until the coach edits
   * it (see autofill.ts). Optional: docs from before it, and every substitute set, have none (false).
   */
  autoFilled: z.boolean().optional(),
});
export type WorkoutSetDoc = z.infer<typeof WorkoutSetDoc>;

export const MAX_SUBSTITUTES = 3;

/**
 * A coach-added alternative to one planned exercise ("Lat Pulldown, or: Machine Assisted Pull Up"), with its own
 * set targets. The client does either the planned exercise or one substitute. Like the exercise, `exerciseName`
 * and `trackingType` are display and validation fields.
 */
export const WorkoutSubstituteDoc = z.object({
  id: z.uuid(),
  exerciseId: z.uuid(),
  exerciseName: z.string(),
  trackingType: TrackingTypeSchema,
  note: z.string().max(500).nullable().default(null),
  /** The library exercise's equipment and per-side wording: display fields like the exercise's (never saved), so a dumbbell substitute reads "each" and counts a pair. Undefined when the reader didn't select them. */
  equipment: z.string().nullable().optional(),
  perSide: z.enum(['side', 'leg']).nullable().optional(),
  sets: z.array(WorkoutSetDoc).min(1).max(20),
});
export type WorkoutSubstituteDoc = z.infer<typeof WorkoutSubstituteDoc>;

/**
 * `exerciseName` is a display field. `trackingType` is what the exercise measures in this workout: the library
 * exercise's kind unless the coach picked other measurements (save_workout stores it only when it differs from the
 * library kind). `eachSide`, `weightPerSide` and `tempo` are optional so docs from before them still read; a parsed
 * doc always has all three (false / null when unset), and `tempo` normalised ("3-1-X-0", see parseTempo).
 */
export const WorkoutExerciseDoc = z.object({
  id: z.uuid(),
  exerciseId: z.uuid(),
  exerciseName: z.string(),
  trackingType: TrackingTypeSchema,
  note: z.string().max(500).nullable(),
  eachSide: z.boolean().optional(),
  /** The weight is the plates on each side (leg press, barbell): shown as "lb / side"; PRs and progress compare it as entered, the total weight lifted doubles it. */
  weightPerSide: z.boolean().optional(),
  tempo: z.string().max(40).nullable().optional(),
  /**
   * The coach left every set blank on purpose: the client picks the numbers (shows their last time). Only kept while
   * no set has a value. Optional: docs from before it have none (false).
   */
  clientPicks: z.boolean().optional(),
  /**
   * The library exercise's equipment, a display field like `exerciseName` (never saved): a dumbbell or kettlebell
   * exercise's weight is per dumbbell ("8 lb each"), see weight-basis.ts. Undefined when the reader didn't select it.
   */
  equipment: z.string().nullable().optional(),
  /**
   * The library's per-side wording, a display field like `equipment` (never saved): reps and time are per leg
   * ("REPS / LEG", lunges) or per side ("REPS / SIDE"). Undefined when the reader didn't select it.
   */
  perSide: z.enum(['side', 'leg']).nullable().optional(),
  sets: z.array(WorkoutSetDoc).min(1).max(20),
  /** Docs saved before substitutes have none. */
  substitutes: z.array(WorkoutSubstituteDoc).max(MAX_SUBSTITUTES, 'Use at most 3 substitutes.').default([]),
});
export type WorkoutExerciseDoc = z.infer<typeof WorkoutExerciseDoc>;

export const WorkoutSectionDoc = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, 'Name the section.').max(40, 'Keep section names to 40 characters.'),
});
export type WorkoutSectionDoc = z.infer<typeof WorkoutSectionDoc>;

/** An AMRAP lasts 1 to 120 minutes (the database checks the same). */
export const AMRAP_MIN_SECONDS = 60;
export const AMRAP_MAX_SECONDS = 7200;
/** The most exercises one AMRAP holds (the superset limit of 4 is a builder rule only). */
export const AMRAP_MAX_EXERCISES = 8;
/** Reps per round of one AMRAP exercise: 1 to 100 (the coach's, and the client's own). */
export const AMRAP_MAX_ROUND_REPS = 100;

/** The coach's reps per round of an AMRAP exercise: its one set's reps (min, else max), or null. */
export const amrapTargetReps = (s: { targetRepsMin: number | null; targetRepsMax: number | null } | undefined): number | null =>
  s ? (s.targetRepsMin ?? s.targetRepsMax) : null;

/**
 * As many rounds as possible: the block's exercises, each with one set whose reps are the reps per round, done in a
 * loop until `seconds` run out. `name` is the coach's ("Cindy"), or null. Not a block kind: an AMRAP block is a
 * `superset` (2 or more exercises) or `straight` (1), so builds that don't know it still read it (as one round).
 */
export const AmrapPlan = z.object({
  seconds: z.number().int().min(AMRAP_MIN_SECONDS).max(AMRAP_MAX_SECONDS),
  name: z.string().trim().min(1).max(100).nullable(),
});
export type AmrapPlan = z.infer<typeof AmrapPlan>;

export const WorkoutBlockDoc = z.object({
  id: z.uuid(),
  sectionId: z.uuid().nullable().default(null),
  kind: z.enum(BLOCK_KINDS),
  exercises: z.array(WorkoutExerciseDoc).min(1).max(10),
  /**
   * Set: this block is an AMRAP (see AmrapPlan). Nullable and optional with no default, so a doc without it parses
   * to exactly what it did before (no key added).
   */
  amrap: AmrapPlan.nullable().optional(),
});
export type WorkoutBlockDoc = z.infer<typeof WorkoutBlockDoc>;

const normalisedTempo = (t: string | null | undefined): string | null => {
  const r = parseTempo(t);
  return r.ok ? r.tempo : null;
};

const dropRest = (s: WorkoutSetDoc): WorkoutSetDoc => (s.setType === 'drop' ? { ...s, restSeconds: 0 } : s);

const FIELD_LABELS: Record<TargetField, string> = {
  reps: 'Reps',
  weight: 'Weight',
  duration: 'Duration',
  distance: 'Distance',
  incline: 'Incline',
  level: 'Level',
};

const SET_FIELDS_BY_TARGET: ReadonlyArray<{
  field: TargetField;
  keys: ReadonlyArray<keyof WorkoutSetDoc>;
}> = [
  { field: 'reps', keys: ['targetRepsMin', 'targetRepsMax'] },
  { field: 'weight', keys: ['targetWeightKg'] },
  { field: 'duration', keys: ['targetDurationS'] },
  { field: 'distance', keys: ['targetDistanceM'] },
  { field: 'incline', keys: ['targetInclinePct'] },
  { field: 'level', keys: ['targetLevel'] },
];

type IssueSink = { addIssue: (issue: { code: 'custom'; message: string; path: PropertyKey[] }) => void };

/** The per-set rules, shared by an exercise's sets and each substitute's sets. */
function checkSets(sets: readonly WorkoutSetDoc[], trackingType: TrackingType, path: PropertyKey[], ctx: IssueSink) {
  const allowed = targetFieldsFor(trackingType);
  sets.forEach((s, si) => {
    const setPath = [...path, si];
    if (si === 0 && s.setType === 'drop') {
      ctx.addIssue({ code: 'custom', message: 'A drop set must follow a normal or warm-up set.', path: [...setPath, 'setType'] });
    }
    if (s.targetRepsMin !== null && s.targetRepsMax !== null && s.targetRepsMin > s.targetRepsMax) {
      ctx.addIssue({ code: 'custom', message: "Minimum reps can't be more than maximum reps.", path: [...setPath, 'targetRepsMin'] });
    }
    for (const { field, keys } of SET_FIELDS_BY_TARGET) {
      if (allowed.includes(field)) continue;
      for (const key of keys) {
        if (s[key] !== null && s[key] !== undefined) {
          ctx.addIssue({
            code: 'custom',
            message: `${FIELD_LABELS[field]} doesn't apply to ${trackingTypeLabel(trackingType)}.`,
            path: [...setPath, key],
          });
        }
      }
    }
    if (s.toFailure && s.setType === 'warmup') {
      ctx.addIssue({ code: 'custom', message: 'A warm-up can\'t be "to failure".', path: [...setPath, 'toFailure'] });
    }
  });
}

/** The set-rule messages for a substitute's sets (empty when they are fine), for loaders that skip a bad row. */
export function substituteSetProblems(sub: Pick<WorkoutSubstituteDoc, 'sets' | 'trackingType'>): string[] {
  const out: string[] = [];
  checkSets(sub.sets, sub.trackingType, ['sets'], { addIssue: (i) => out.push(i.message) });
  return out;
}

export const WorkoutDoc = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1, 'Enter a name.').max(100, 'Keep the name to 100 characters.'),
    notes: z.string().max(2000).nullable(),
    sections: z.array(WorkoutSectionDoc).max(10, 'Use at most 10 sections.').default([]),
    blocks: z.array(WorkoutBlockDoc).min(1, 'Add at least one exercise.').max(30),
  })
  .superRefine((doc, ctx) => {
    doc.blocks.forEach((block, bi) => {
      const blockPath = ['blocks', bi, 'exercises'];
      if (block.kind === 'straight' && block.exercises.length !== 1) {
        ctx.addIssue({
          code: 'custom',
          message: 'A straight-sets block has exactly one exercise.',
          path: blockPath,
        });
      }
      if (block.kind === 'superset') {
        if (block.exercises.length < 2) {
          ctx.addIssue({
            code: 'custom',
            message: 'A superset needs at least two exercises.',
            path: blockPath,
          });
        }
      }
      if (
        block.kind === 'choice' &&
        (block.exercises.length < MIN_CHOICE_OPTIONS || block.exercises.length > MAX_CHOICE_OPTIONS)
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'A pick-one group needs 2 to 5 exercises.',
          path: blockPath,
        });
      }
      if (block.amrap) {
        if (block.kind === 'choice') {
          ctx.addIssue({ code: 'custom', message: "A pick-one group can't be an AMRAP.", path: ['blocks', bi, 'kind'] });
        }
        if (block.exercises.length > AMRAP_MAX_EXERCISES) {
          ctx.addIssue({ code: 'custom', message: `An AMRAP holds at most ${AMRAP_MAX_EXERCISES} exercises.`, path: blockPath });
        }
        block.exercises.forEach((ex, ei) => {
          if (ex.sets.length !== 1) {
            ctx.addIssue({ code: 'custom', message: 'Each AMRAP exercise has one set.', path: [...blockPath, ei, 'sets'] });
          }
          const s = ex.sets[0];
          const reps = amrapTargetReps(s);
          const range = s !== undefined && s.targetRepsMin !== null && s.targetRepsMax !== null && s.targetRepsMin !== s.targetRepsMax;
          if (reps === null || reps > AMRAP_MAX_ROUND_REPS || range) {
            ctx.addIssue({ code: 'custom', message: `Set the reps per round (1 to ${AMRAP_MAX_ROUND_REPS}).`, path: [...blockPath, ei, 'sets', 0, 'targetRepsMin'] });
          }
          if (ex.substitutes.length > 0) {
            ctx.addIssue({ code: 'custom', message: "An AMRAP's exercises can't have substitutes.", path: [...blockPath, ei, 'substitutes'] });
          }
        });
      }
      block.exercises.forEach((ex, ei) => {
        const exPath = ['blocks', bi, 'exercises', ei];
        checkSets(ex.sets, ex.trackingType, [...exPath, 'sets'], ctx);
        const tempo = parseTempo(ex.tempo);
        if (!tempo.ok) ctx.addIssue({ code: 'custom', message: tempo.message, path: [...exPath, 'tempo'] });
        if (block.kind === 'choice' && ex.substitutes.length > 0) {
          ctx.addIssue({
            code: 'custom',
            message: "A pick-one group's exercises can't have substitutes.",
            path: [...exPath, 'substitutes'],
          });
        }
        const used = new Set([ex.exerciseId]);
        ex.substitutes.forEach((sub, si) => {
          const subPath = [...exPath, 'substitutes', si];
          if (used.has(sub.exerciseId)) {
            ctx.addIssue({
              code: 'custom',
              message: 'A substitute must be a different exercise.',
              path: [...subPath, 'exerciseId'],
            });
          }
          used.add(sub.exerciseId);
          checkSets(sub.sets, sub.trackingType, [...subPath, 'sets'], ctx);
        });
      });
    });

    const known = new Set<string>();
    doc.sections.forEach((section, si) => {
      if (known.has(section.id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Each section needs its own id.',
          path: ['sections', si],
        });
      }
      known.add(section.id);
    });
    doc.blocks.forEach((block, bi) => {
      if (block.sectionId !== null && !known.has(block.sectionId)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Unknown section.',
          path: ['blocks', bi, 'sectionId'],
        });
      }
    });
    const runs = sectionRuns(doc.blocks, doc.sections);
    const seen = new Set<string>();
    let lastOrder = -1;
    let sawSection = false;
    let ordered = true;
    for (const run of runs) {
      if (!run.section) {
        if (sawSection) ordered = false;
        continue;
      }
      sawSection = true;
      const order = doc.sections.findIndex((s) => s.id === run.section!.id);
      if (seen.has(run.section.id) || order < lastOrder) ordered = false;
      seen.add(run.section.id);
      lastOrder = order;
    }
    if (!ordered) {
      ctx.addIssue({
        code: 'custom',
        message: "Keep each section's exercises together.",
        path: ['blocks'],
      });
    }
    doc.sections.forEach((section, si) => {
      if (!doc.blocks.some((b) => b.sectionId === section.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Add an exercise to ${section.name} or remove the section.`,
          path: ['sections', si],
        });
      }
    });
  })
  .transform((doc) => ({
    ...doc,
    blocks: doc.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map(
        ({ clientPicks, ...e }): WorkoutExerciseDoc => ({
          ...e,
          eachSide: e.eachSide === true,
          weightPerSide: e.weightPerSide === true,
          tempo: normalisedTempo(e.tempo),
          // Only kept while the exercise is still blank (a value typed since makes it a normal exercise again); the
          // key is left out when off, so docs without it read as before.
          ...(clientPicks === true && !e.sets.some((s) => setHasAnyValue(s, e.trackingType)) ? { clientPicks: true } : {}),
          sets: e.sets.map(dropRest),
          substitutes: e.substitutes.map((sub) => ({ ...sub, sets: sub.sets.map(dropRest) })),
        }),
      ),
    })),
  }));
export type WorkoutDoc = z.output<typeof WorkoutDoc>;

/*
 * Lenient read, for a workout saved on the phone or sent by the server: an exercise or substitute whose tracking
 * type this build doesn't know (a newer server's) reads as FALLBACK_TRACKING_TYPE, keeping only the targets that type
 * uses, instead of failing the parse, and an Each side or Tempo it can't read reads as none. Known types read exactly
 * as the strict schema reads them. Writes keep using WorkoutDoc.
 */
const fitRawSets = (o: RawObject): RawObject => mapRawArray(o, 'sets', (s) => fitSetTargets(FALLBACK_TRACKING_TYPE, s as WorkoutSetDoc));

export function parseWorkoutDocLenient(raw: unknown) {
  if (!isRawObject(raw)) return WorkoutDoc.safeParse(raw);
  const fixed = mapRawArray(raw, 'blocks', (b) =>
    mapRawArray(b, 'exercises', (e) =>
      mapRawArray(withReadableExerciseOptions(withKnownTrackingType(e, fitRawSets)), 'substitutes', (sub) => withKnownTrackingType(sub, fitRawSets)),
    ),
  );
  return WorkoutDoc.safeParse(fixed);
}
