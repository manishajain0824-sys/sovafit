'use client';

import { useState, type ReactNode } from 'react';
import { removeBlock, removeExercise, removedLabel, restoreRemoved, type WorkoutDoc } from '@caltracker/shared';
import { UndoToast } from '@/components/forms/undo-toast';

type Removal = { key: number; text: string; before: WorkoutDoc; blockId: string; exerciseId: string | null };

/**
 * "Removed Back Squat · Undo" for the workout builder's bin, menu and Delete key (UI rules 10.4: Undo, no confirm).
 * Undo puts back exactly what was removed (shared `restoreRemoved`) and keeps every edit made since. One toast at a
 * time; a newer removal replaces it (own key, so its 5 seconds restart). `inline` draws it in place (inside the
 * phone's bottom bar) instead of in the corner.
 */
export function useRemovalUndo(doc: WorkoutDoc, change: (fn: (d: WorkoutDoc) => WorkoutDoc) => void, inline = false) {
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [count, setCount] = useState(0);
  function remove(blockId: string, exerciseId: string | null) {
    const op = (d: WorkoutDoc) => (exerciseId === null ? removeBlock(d, blockId) : removeExercise(d, blockId, exerciseId));
    if (op(doc) === doc) return;
    setCount((c) => c + 1);
    setRemoval({ key: count + 1, text: removedLabel(doc, blockId, exerciseId), before: doc, blockId, exerciseId });
    change(op);
  }
  const toast: ReactNode = removal ? (
    <UndoToast
      key={removal.key}
      text={removal.text}
      inline={inline}
      onDone={() => setRemoval(null)}
      onUndo={() => {
        const r = removal;
        setRemoval(null);
        change((cur) => restoreRemoved(cur, r.before, r.blockId, r.exerciseId));
      }}
    />
  ) : null;
  return {
    removeBlock: (blockId: string) => remove(blockId, null),
    removeExercise: (blockId: string, exerciseId: string) => remove(blockId, exerciseId),
    dismiss: () => setRemoval(null),
    toast,
  };
}
