import { useMemo, useRef, useState } from 'react';
import { foodRemoveErrorMessage, hiddenFrom, type HiddenItem, type HiddenKind } from '@caltracker/shared';
import { FoodCallError, hideFoodItem, readHiddenQuietly, unhideFoodItem } from './food-items-api';
import { createHiddenMarks, type HiddenMarksState } from './hidden-marks';
import { listWrites } from './list-writes';

/** How long Undo stays after a Remove. */
export const REMOVE_UNDO_MS = 8000;

/** What the red line says when a Remove or its Undo could not be saved. */
export const removeFailedText = (e: unknown): string => {
  const known = e instanceof FoodCallError ? e : null;
  return foodRemoveErrorMessage(known?.code, known?.noSignal);
};

/**
 * Rows removed from the Food lists (hidden_food_items), the same on the main Add food page and on Search foods. They only
 * leave that list; logged days are untouched. `onFailed`: a change was not saved, and the row is as it was before.
 */
export function useRemovedRows(me: string | null, onFailed: (item: Pick<HiddenItem, 'kind' | 'key'>, text: string) => void) {
  const [{ items, ready }, setMarks] = useState<HiddenMarksState>({ items: [], ready: false });
  const failed = useRef(onFailed);
  failed.current = onFailed;
  const marks = useMemo(
    () =>
      me
        ? createHiddenMarks({
            before: () => listWrites.settled(),
            read: () => readHiddenQuietly(me),
            hide: (i) => hideFoodItem(me, i),
            show: (r) => unhideFoodItem(me, r),
            onChange: setMarks,
          })
        : null,
    [me],
  );
  return {
    items,
    /** The first read has landed or failed: until then the lists wait, so a removed row never flashes up. */
    ready,
    marks,
    /** Takes a row off its list at once; the marker is saved behind it. `sendFirst` runs before the write. */
    remove: (kind: HiddenKind, key: string, rowAt: string | null, sendFirst?: () => Promise<void>): HiddenItem | null => {
      if (!marks) return null;
      const markNow = (): HiddenItem => ({ kind, key, hiddenAt: hiddenFrom(new Date(), rowAt) });
      const item = markNow();
      // The whole change is tracked, not just the write on its way: an Undo can be waiting behind its Remove.
      void listWrites
        .track(marks.hide(item, sendFirst && (() => sendFirst().then(markNow))))
        .then((r) => r.kind === 'failed' && failed.current(item, removeFailedText(r.error)));
      return item;
    },
    /** Undo: the row is back in its list. */
    putBack: (item: HiddenItem): void => {
      if (!marks) return;
      void listWrites.track(marks.show(item)).then((r) => r.kind === 'failed' && failed.current(item, removeFailedText(r.error)));
    },
  };
}
