import { isAmrap } from '../logs/amrap';
import { MAX_BLOCKS, removeExercise } from './doc-ops';
import { MAX_CHOICE_OPTIONS } from './sections';
import { MAX_SUPERSET_EXERCISES } from './superset-marks';
import { AMRAP_MAX_EXERCISES } from './schema';
import type { WorkoutBlockDoc, WorkoutDoc, WorkoutExerciseDoc, WorkoutSetDoc } from './schema';

/** "Removed Back Squat" / "Removed superset" / "Removed pick-one group": the Undo toast's text. */
export function removedLabel(before: WorkoutDoc, blockId: string, exerciseId: string | null): string {
  const block = before.blocks.find((b) => b.id === blockId);
  if (!block) return 'Removed';
  const ex = exerciseId === null ? undefined : block.exercises.find((e) => e.id === exerciseId);
  if (ex) return `Removed ${ex.exerciseName}`;
  if (block.exercises.length === 1) return `Removed ${block.exercises[0]!.exerciseName}`;
  return block.kind === 'choice' ? 'Removed pick-one group' : 'Removed superset';
}

const MAX_SECTIONS = 10;
const MAX_EXERCISES_PER_BLOCK = 10;

/** Why a removed thing can't come back: the workout, its sections or its group is full since. */
export type RestoreProblem = 'blocks' | 'sections' | 'group';

/** The limit a workout passes (the builder couldn't save it), or null. */
function passedLimit(d: WorkoutDoc): RestoreProblem | null {
  if (d.blocks.length > MAX_BLOCKS) return 'blocks';
  if (d.sections.length > MAX_SECTIONS) return 'sections';
  const most = (b: WorkoutBlockDoc) =>
    isAmrap(b) ? AMRAP_MAX_EXERCISES : b.kind === 'choice' ? MAX_CHOICE_OPTIONS : b.kind === 'superset' ? MAX_SUPERSET_EXERCISES : MAX_EXERCISES_PER_BLOCK;
  return d.blocks.some((b) => b.exercises.length > most(b)) ? 'group' : null;
}

/** Places a block where it was: after the nearest earlier block still here (else before the nearest later one). */
function insertBlock(doc: WorkoutDoc, before: WorkoutDoc, block: WorkoutBlockDoc): WorkoutDoc {
  const at = before.blocks.findIndex((b) => b.id === block.id);
  const present = new Set(doc.blocks.map((b) => b.id));
  let index = 0;
  for (let i = at - 1; i >= 0; i--) {
    const prev = before.blocks[i]!;
    if (present.has(prev.id)) {
      index = doc.blocks.findIndex((b) => b.id === prev.id) + 1;
      break;
    }
  }
  if (index === 0) {
    const next = before.blocks.slice(at + 1).find((b) => present.has(b.id));
    if (next) index = doc.blocks.findIndex((b) => b.id === next.id);
  }
  // A section that vanished with its last block comes back at its old place among the sections.
  let sections = doc.sections;
  if (block.sectionId !== null && !sections.some((s) => s.id === block.sectionId)) {
    const section = before.sections.find((s) => s.id === block.sectionId);
    if (section) {
      const rank = before.sections.findIndex((s) => s.id === section.id);
      const later = sections.findIndex((s) => before.sections.findIndex((x) => x.id === s.id) > rank);
      sections = later < 0 ? [...sections, section] : [...sections.slice(0, later), section, ...sections.slice(later)];
    }
  }
  const blocks = [...doc.blocks.slice(0, index), block, ...doc.blocks.slice(index)];
  // Sections stay contiguous: a stable regroup by section order (unsectioned first).
  const rank = (b: WorkoutBlockDoc) => sections.findIndex((s) => s.id === b.sectionId);
  const grouped = blocks
    .map((b, i) => ({ b, i, r: rank(b) }))
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .map((x) => x.b);
  return { ...doc, sections, blocks: grouped };
}

/** A set's rest back to what it was, only where the removal's own rest hand-over is still untouched. */
function revertRests(cur: readonly WorkoutSetDoc[], handedOver: readonly WorkoutSetDoc[], original: readonly WorkoutSetDoc[]): WorkoutSetDoc[] {
  return cur.map((s) => {
    const was = original.find((o) => o.id === s.id);
    const given = handedOver.find((o) => o.id === s.id);
    return was && given && s.restSeconds === given.restSeconds ? { ...s, restSeconds: was.restSeconds } : s;
  });
}

function revertExerciseRests(cur: WorkoutExerciseDoc, handedOver: WorkoutExerciseDoc | undefined, original: WorkoutExerciseDoc | undefined): WorkoutExerciseDoc {
  if (!handedOver || !original) return cur;
  return {
    ...cur,
    sets: revertRests(cur.sets, handedOver.sets, original.sets),
    substitutes: cur.substitutes.map((sub) => {
      const g = handedOver.substitutes.find((x) => x.id === sub.id);
      const o = original.substitutes.find((x) => x.id === sub.id);
      return g && o ? { ...sub, sets: revertRests(sub.sets, g.sets, o.sets) } : sub;
    }),
  };
}

/**
 * Undo for "remove an exercise" (`exerciseId`) or "remove a whole block" (`exerciseId` null). `before` is the doc as it
 * was just before the removal. Puts back exactly the removed things (same ids, sets, values, note, place and group)
 * into `current`, and leaves every edit made since alone. A restore that would pass a limit changes nothing:
 * `restoreProblem` says which.
 */
export function restoreRemoved(current: WorkoutDoc, before: WorkoutDoc, blockId: string, exerciseId: string | null): WorkoutDoc {
  const back = putBack(current, before, blockId, exerciseId);
  return passedLimit(back) === null ? back : current;
}

/** Why `restoreRemoved` would change nothing though the thing is gone, or null when it can come back (or is back). */
export function restoreProblem(current: WorkoutDoc, before: WorkoutDoc, blockId: string, exerciseId: string | null): RestoreProblem | null {
  const back = putBack(current, before, blockId, exerciseId);
  return back === current ? null : passedLimit(back);
}

function putBack(current: WorkoutDoc, before: WorkoutDoc, blockId: string, exerciseId: string | null): WorkoutDoc {
  const was = before.blocks.find((b) => b.id === blockId);
  if (!was) return current;
  const here = current.blocks.find((b) => b.id === blockId);
  const removedEx = exerciseId === null ? undefined : was.exercises.find((e) => e.id === exerciseId);

  // The whole block (also the lone exercise of a block, which removes the block).
  if (removedEx === undefined || was.exercises.length === 1) {
    if (here) return current;
    return insertBlock(current, before, was);
  }
  // Already back.
  if (here?.exercises.some((e) => e.id === removedEx.id)) return current;
  // Its block is gone too: it comes back on its own.
  if (!here) return insertBlock(current, before, { ...was, kind: 'straight', exercises: [removedEx] });

  const handedOver = removeExercise(before, blockId, removedEx.id).blocks.find((b) => b.id === blockId);
  const index = Math.min(was.exercises.indexOf(removedEx), here.exercises.length);
  const kept = here.exercises.map((e) =>
    revertExerciseRests(e, handedOver?.exercises.find((x) => x.id === e.id), was.exercises.find((x) => x.id === e.id)),
  );
  const exercises = [...kept.slice(0, index), removedEx, ...kept.slice(index)];
  // Two or more exercises again: a straight block that the removal had narrowed goes back to its group kind.
  const kind = here.kind === 'straight' && was.kind !== 'straight' ? was.kind : here.kind;
  return { ...current, blocks: current.blocks.map((b) => (b.id === blockId ? { ...b, kind, exercises } : b)) };
}
