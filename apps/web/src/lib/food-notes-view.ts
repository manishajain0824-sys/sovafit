import { FOOD_NOTE_LABELS, foodNotesFromRow, type FoodNotes } from '@caltracker/shared';

/** The coach card spells the cooking time out (board section 3); the app's chips keep the short WEEKNIGHT_MINUTES_LABELS. */
const COOKING_TIME: Record<number, string> = { 15: '15 minutes', 30: '30 minutes', 45: '45 minutes or more' };

/** The columns the coach's Food notes card reads (only what it shows). */
export const FOOD_NOTES_COLUMNS =
  'diet, diet_own, cannot_eat, cannot_eat_own, leave_out, leave_out_own, like_proteins, like_meals, weeknight_minutes, updated_at, coach_seen_at';

export type FoodNotesRow = NonNullable<Parameters<typeof foodNotesFromRow>[0]>;

export type FoodNotesLine = { label: string; items: string[]; own: string[] };

const labelled = (row: 'diet' | 'cannotEat' | 'leaveOut' | 'likeProteins' | 'likeMeals', keys: readonly string[]) =>
  keys.map((k) => (FOOD_NOTE_LABELS[row] as Record<string, string>)[k]!);

/** The client's six answers as the coach sees them, in the drawn order (read only). */
export function foodNotesCard(row: FoodNotesRow): FoodNotesLine[] {
  const n: FoodNotes = foodNotesFromRow(row);
  return [
    { label: 'Diet', items: labelled('diet', n.diet), own: n.dietOwn },
    { label: 'Can’t eat', items: labelled('cannotEat', n.cannotEat), own: n.cannotEatOwn },
    { label: 'Would leave out', items: labelled('leaveOut', n.leaveOut), own: n.leaveOutOwn },
    { label: 'Proteins they enjoy', items: labelled('likeProteins', n.likeProteins), own: [] },
    { label: 'Meals they enjoy', items: labelled('likeMeals', n.likeMeals), own: [] },
    { label: 'Weeknight cooking time', items: n.weeknightMinutes === null ? [] : [COOKING_TIME[n.weeknightMinutes] ?? `${n.weeknightMinutes} minutes`], own: [] },
  ];
}

/** "Diet Halal · Can’t eat Peanuts, no lamb at all" for above the Nutrition sections; null when both are empty. */
export function foodNotesReminder(row: FoodNotesRow): string | null {
  const [diet, cannot] = foodNotesCard(row);
  const part = (l: FoodNotesLine) => {
    const all = [...l.items, ...l.own];
    return all.length > 0 ? `${l.label} ${all.join(', ')}` : null;
  };
  const parts = [part(diet!), part(cannot!)].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
}
