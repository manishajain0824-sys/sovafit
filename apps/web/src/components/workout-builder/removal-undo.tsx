'use client';

import { MAX_BLOCKS, removeBlock, removeExercise, removedLabel, restoreProblem, restoreRemoved, type RestoreProblem, type WorkoutDoc } from '@caltracker/shared';
import { useUndoNotice } from '@/components/forms/undo-toast';

/** Why the removed thing can't come back: something was added in its place since. */
const WHY: Record<RestoreProblem, string> = {
  blocks: `Can't undo: a workout holds at most ${MAX_BLOCKS} exercises and groups.`,
  sections: "Can't undo: this workout has no room for another section.",
  group: "Can't undo: its group is full now.",
};

/**
 * "Removed Back Squat · Undo" for the workout builder's bin, menu and Delete key (UI rules 10.4: Undo, no confirm).
 * Undo puts back exactly what was removed (shared `restoreRemoved`) and keeps every edit made since, or says why it
 * can't. `inline` draws it in place (inside the phone's bottom bar) instead of in the corner. The builder renders
 * `announcer` at all times.
 */
export function useRemovalUndo(doc: WorkoutDoc, latest: () => WorkoutDoc, change: (fn: (d: WorkoutDoc) => WorkoutDoc) => void, inline = false) {
  const notice = useUndoNotice(inline);
  function remove(blockId: string, exerciseId: string | null) {
    const op = (d: WorkoutDoc) => (exerciseId === null ? removeBlock(d, blockId) : removeExercise(d, blockId, exerciseId));
    if (op(doc) === doc) return;
    const target = [exerciseId, blockId].flatMap((id) => (id === null ? [] : [`[data-card-id="${id}"]`, `[data-block-id="${id}"]`])).join(', ');
    notice.show(removedLabel(doc, blockId, exerciseId), target, () => {
      const problem = restoreProblem(latest(), doc, blockId, exerciseId);
      if (problem !== null) return WHY[problem];
      change((cur) => restoreRemoved(cur, doc, blockId, exerciseId));
      return null;
    });
    change(op);
  }
  return {
    removeBlock: (blockId: string) => remove(blockId, null),
    removeExercise: (blockId: string, exerciseId: string) => remove(blockId, exerciseId),
    dismiss: notice.dismiss,
    toast: notice.toast,
    announcer: notice.announcer,
  };
}
