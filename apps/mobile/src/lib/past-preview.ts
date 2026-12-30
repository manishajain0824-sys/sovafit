// A past workout's plan, for the preview of a swapped card whose chosen workout is a finished log (never its summary).
// Pure: the log's own targets become a planned workout the ordinary preview can draw.
import { copiedBlocks, localDateOf, type ExerciseUsable, type WorkoutDoc, type WorkoutLogDoc } from '@caltracker/shared';
import type { PlannedWorkout } from './workouts-plan';

/**
 * The log as a planned workout: its name, notes and per-set targets (not what was done), with only the exercises and
 * sections that doing it again copies (copiedBlocks).
 */
export function plannedFromLog(log: WorkoutLogDoc, timeZone: string, usable?: ExerciseUsable): PlannedWorkout {
  const copied = copiedBlocks(log.blocks, usable);
  const doc: WorkoutDoc = {
    id: log.id,
    name: log.name,
    notes: log.notes,
    sections: log.sections.filter((s) => copied.some((b) => b.sectionId === s.id)),
    blocks: copied.map((b) => {
      const exercises = b.exercises.map((e) => ({
        id: e.id,
        exerciseId: e.exerciseId,
        exerciseName: e.exerciseName,
        trackingType: e.trackingType,
        note: e.note,
        eachSide: e.eachSide === true,
        weightPerSide: e.weightPerSide === true,
        tempo: e.tempo ?? null,
        perSide: e.perSide ?? null,
        substitutes: [],
        sets: e.sets.map((s) => ({
          id: s.id,
          setType: s.setType,
          targetRepsMin: s.target.repsMin,
          targetRepsMax: s.target.repsMax,
          targetWeightKg: s.target.weightKg,
          targetDurationS: s.target.durationS,
          targetDistanceM: s.target.distanceM,
          targetInclinePct: s.target.inclinePct,
          targetLevel: s.target.level,
          toFailure: s.target.toFailure,
          restSeconds: s.target.restSeconds ?? 0,
          note: null,
        })),
      }));
      // The AMRAP's plan (time and name), never its score; copiedBlocks has already dropped it from one not copied whole.
      const amrap = b.amrap ? { amrap: { seconds: b.amrap.seconds, name: b.amrap.name } } : {};
      return { id: b.id, sectionId: b.sectionId, kind: b.kind, ...amrap, exercises };
    }),
  };
  const finished = log.finishedAt ?? log.startedAt;
  return { doc, scheduledOn: localDateOf(finished, timeZone), programName: null, programDay: null };
}
