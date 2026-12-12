import { MAX_BLOCKS, moveBlock, removeExercise } from './doc-ops';
import type { WorkoutBlockDoc, WorkoutDoc, WorkoutExerciseDoc } from './schema';

/**
 * The Planner's card and row actions (rename, duplicate a row, move a row to another workout, shift it up or down).
 * Pure edits of a WorkoutDoc, like doc-ops; the Planner feeds the result to its drafts reducer.
 */

const NAME_MAX = 100;

/** The workout under a new (trimmed) name; the same doc when the name is empty, too long or unchanged. */
export function renameDoc(doc: WorkoutDoc, name: string): WorkoutDoc {
  const n = name.trim();
  return n.length < 1 || n.length > NAME_MAX || n === doc.name ? doc : { ...doc, name: n };
}

/** The exercise with new ids on it, its sets and its substitutes. */
function cloneExercise(e: WorkoutExerciseDoc, makeId: () => string): WorkoutExerciseDoc {
  return {
    ...e,
    id: makeId(),
    sets: e.sets.map((s) => ({ ...s, id: makeId() })),
    substitutes: e.substitutes.map((sub) => ({ ...sub, id: makeId(), sets: sub.sets.map((s) => ({ ...s, id: makeId() })) })),
  };
}

const find = (doc: WorkoutDoc, blockId: string, exId: string): { block: WorkoutBlockDoc; ex: WorkoutExerciseDoc } | null => {
  const block = doc.blocks.find((b) => b.id === blockId);
  const ex = block?.exercises.find((e) => e.id === exId);
  return block && ex ? { block, ex } : null;
};

/** A copy of one exercise as its own straight block right after its block, in the same section. */
export function duplicateRow(doc: WorkoutDoc, blockId: string, exId: string, makeId: () => string): WorkoutDoc {
  const hit = find(doc, blockId, exId);
  if (!hit || doc.blocks.length >= MAX_BLOCKS) return doc;
  const copy: WorkoutBlockDoc = { id: makeId(), sectionId: hit.block.sectionId, kind: 'straight', exercises: [cloneExercise(hit.ex, makeId)] };
  const at = doc.blocks.indexOf(hit.block) + 1;
  return { ...doc, blocks: [...doc.blocks.slice(0, at), copy, ...doc.blocks.slice(at)] };
}

/**
 * One exercise out of `from` and onto the end of `to` (its last section when it has sections, so sections stay in
 * order), with new ids. Null when the row is unknown or `to` has no room.
 */
export function moveRowToDoc(from: WorkoutDoc, to: WorkoutDoc, blockId: string, exId: string, makeId: () => string): { from: WorkoutDoc; to: WorkoutDoc } | null {
  const hit = find(from, blockId, exId);
  if (!hit || to.blocks.length >= MAX_BLOCKS) return null;
  const block: WorkoutBlockDoc = { id: makeId(), sectionId: to.sections.at(-1)?.id ?? null, kind: 'straight', exercises: [cloneExercise(hit.ex, makeId)] };
  return { from: removeExercise(from, blockId, exId), to: { ...to, blocks: [...to.blocks, block] } };
}

/** The row's block one place up or down inside its own section; the same doc at the ends. */
export function shiftRow(doc: WorkoutDoc, blockId: string, dir: -1 | 1): WorkoutDoc {
  const i = doc.blocks.findIndex((b) => b.id === blockId);
  if (i < 0) return doc;
  const next = moveBlock(doc, blockId, i + dir);
  return next.blocks.findIndex((b) => b.id === blockId) === i ? doc : next;
}
