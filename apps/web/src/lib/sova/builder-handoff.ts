import { duplicateWorkoutDoc, itemMacros, MEAL_PLAN_SLOTS, WorkoutDoc, type MealDraft } from '@caltracker/shared';
import type { BuilderItem } from '@/lib/meal-plan-builder';
import { decodePageDraft, pageDraftKey, readPageDraft, removePageDraft, writePageDraft } from '@/lib/page-draft';

// "Open in the builder" on Sova's draft: the draft goes to the new-workout page in this tab's storage, like any unsaved
// page draft (this coach's only, gone on sign-out), and the builder takes it once. Nothing is saved on the way.

const key = (userId: string) => pageDraftKey(userId, '/workouts/new', 'sova');

/** A copy with its own ids, so saving it in the builder and confirming the chat's draft never overwrite each other. */
export function giveToBuilder(userId: string, doc: WorkoutDoc): void {
  const copy = { ...duplicateWorkoutDoc(doc, () => crypto.randomUUID()), name: doc.name };
  writePageDraft(key(userId), { userId, savedAt: Date.now(), base: 'sova', value: copy });
}

export function takeFromSova(userId: string): WorkoutDoc | null {
  const kept = decodePageDraft(readPageDraft(key(userId)));
  removePageDraft(key(userId));
  if (!kept || kept.userId !== userId || kept.base !== 'sova') return null;
  const doc = WorkoutDoc.safeParse(kept.value);
  return doc.success ? doc.data : null;
}

// "Open in the meal plan builder", the same way: the builder gets its own copy, still unsaved.

const mealKey = (userId: string) => pageDraftKey(userId, '/nutrition/plans/new', 'sova');
export type HandedMealPlan = { name: string; note: string; cycleWeeks: number; items: BuilderItem[] };

export function giveMealToBuilder(userId: string, plan: MealDraft): void {
  const items = plan.items.map((i): BuilderItem => ({
    key: crypto.randomUUID(),
    week: i.week,
    day: i.day,
    slot: i.slot,
    position: 0,
    altGroup: null,
    kind: i.source.kind,
    refId: i.source.versionId,
    servingLabel: i.source.serving,
    quantity: i.quantity,
    name: i.source.name,
    ...itemMacros(i),
  }));
  writePageDraft(mealKey(userId), { userId, savedAt: Date.now(), base: 'sova', value: { name: plan.name, note: plan.note, cycleWeeks: plan.cycleWeeks, items } satisfies HandedMealPlan });
}

export function takeMealFromSova(userId: string): HandedMealPlan | null {
  const kept = decodePageDraft(readPageDraft(mealKey(userId)));
  removePageDraft(mealKey(userId));
  if (!kept || kept.userId !== userId || kept.base !== 'sova') return null;
  return isHanded(kept.value) ? kept.value : null;
}
function isHanded(v: unknown): v is HandedMealPlan {
  const p = v as Partial<HandedMealPlan> | null;
  const numbers = ['week', 'day', 'position', 'quantity', 'kcal', 'protein', 'carbs', 'fat'] as const;
  const words = ['key', 'refId', 'servingLabel', 'name'] as const;
  const item = (i: Partial<BuilderItem> | null) =>
    !!i && numbers.every((k) => typeof i[k] === 'number') && words.every((k) => typeof i[k] === 'string') && (i.kind === 'food' || i.kind === 'recipe') && i.altGroup === null && MEAL_PLAN_SLOTS.some((s) => s === i.slot);
  return !!p && typeof p.name === 'string' && typeof p.note === 'string' && [1, 2, 3, 4].includes(p.cycleWeeks ?? 0) && Array.isArray(p.items) && p.items.every(item);
}
