import type { MealSearchItem } from '@caltracker/shared';
import { markKey, type CopyMarks } from './copy-marks';
import type { FoodOp, MealRecord } from './food-queue';

type SaveOp = FoodOp & { kind: 'save' };

/**
 * Queues one save per item (what "log again" and "Copy yesterday" do). A copy of an earlier meal is written down first
 * (copy-marks.ts) and the mark is taken back if the queue then refuses it, so a failed try leaves nothing behind and the
 * next try queues exactly one meal. A copy that is already marked is skipped, never queued twice.
 */
export async function logMealsVia(
  deps: { marks: CopyMarks; enqueue: (op: SaveOp) => Promise<void> },
  items: readonly MealSearchItem[],
  build: (item: MealSearchItem) => SaveOp,
): Promise<MealRecord[]> {
  await deps.marks.load();
  const out: MealRecord[] = [];
  for (const item of items) {
    const op = build(item);
    const isCopy = item.key.startsWith('copy:');
    const source = item.key.slice(5);
    if (isCopy) {
      if (deps.marks.keys().has(markKey(op.meal.eatenOn, source))) continue;
      await deps.marks.add([{ day: op.meal.eatenOn, source, mealId: op.meal.id }]);
    }
    try {
      await deps.enqueue(op);
    } catch (e) {
      if (isCopy) await deps.marks.removeMeals([op.meal.id]).catch(() => undefined);
      throw e;
    }
    out.push(op.meal);
  }
  return out;
}
