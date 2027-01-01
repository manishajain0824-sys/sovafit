import { GOAL_MAX_GRAMS, GOAL_MAX_KCAL, goalAtKcal, goalWithGrams, groupNumber, sameGoal, type NutritionGoal } from '@caltracker/shared';

// Weekly plan: the daily calories the coach is changing, before Save plan. null = the saved numbers. The maths is shared.

export type GoalKey = keyof NutritionGoal;
export const GOAL_KEYS: readonly GoalKey[] = ['calories', 'protein', 'carbs', 'fat'];
const LABEL: Record<GoalKey, string> = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };

export type GoalDraft = {
  text: Record<GoalKey, string>;
  /** The last numbers that could be read. */
  value: NutritionGoal;
  /** Calories are always worked out from here, so going up and back down gives the same grams. */
  from: NutritionGoal;
  /** And typed grams from here. */
  gramsFrom: NutritionGoal;
  /** The last typed calories: the ends of the level reach it, and stay there while it is dragged away. */
  typed: number | null;
};

export const goalText = (g: NutritionGoal): Record<GoalKey, string> => ({ calories: String(g.calories), protein: String(g.protein), carbs: String(g.carbs), fat: String(g.fat) });
const start = (saved: NutritionGoal): GoalDraft => ({ text: goalText(saved), value: saved, from: saved, gramsFrom: saved, typed: null });

function read(key: GoalKey, s: string): number | null {
  const t = s.trim();
  if (!(key === 'calories' ? /^\d{1,5}$/ : /^\d{1,4}(\.\d)?$/).test(t)) return null;
  const n = Number(t);
  return n <= (key === 'calories' ? GOAL_MAX_KCAL : GOAL_MAX_GRAMS) ? n : null;
}

const readable = (d: GoalDraft) => GOAL_KEYS.every((k) => read(k, d.text[k]) !== null);
const orNull = (d: GoalDraft, saved: NutritionGoal): GoalDraft | null => (readable(d) && sameGoal(d.value, saved) ? null : d);

export const goalOf = (d: GoalDraft | null, saved: NutritionGoal): NutritionGoal => d?.value ?? saved;

/** The level, a -10 / +10 tap or "Set to N": the calories move, protein stays, carbs and fat follow. */
export function goalAt(d: GoalDraft | null, saved: NutritionGoal, kcal: number): GoalDraft | null {
  const now = d ?? start(saved);
  const value = goalAtKcal(now.from, kcal);
  return orNull({ ...now, value, gramsFrom: value, text: goalText(value) }, saved);
}

/** One box typed. Calories move the grams; grams move the calories. The box being typed in keeps its own text. */
export function goalTyped(d: GoalDraft | null, saved: NutritionGoal, key: GoalKey, text: string): GoalDraft | null {
  const now = d ?? start(saved);
  const n = read(key, text);
  if (n === null) return { ...now, text: { ...now.text, [key]: text } };
  if (key === 'calories') {
    const value = goalAtKcal(now.from, n);
    return orNull({ ...now, value, gramsFrom: value, typed: value.calories, text: { ...goalText(value), calories: text } }, saved);
  }
  const value = goalWithGrams(now.gramsFrom, { ...now.value, [key]: n });
  return orNull({ ...now, value, from: value, typed: value.calories, text: { ...now.text, calories: String(value.calories), [key]: text } }, saved);
}

/** Boxes put away: a number that could not be read goes back to the last good one. */
export const settleGoal = (d: GoalDraft | null, saved: NutritionGoal): GoalDraft | null => (d && !readable(d) ? orNull({ ...d, text: goalText(d.value) }, saved) : d);

export function goalErrors(d: GoalDraft | null): Partial<Record<GoalKey, string>> {
  const out: Partial<Record<GoalKey, string>> = {};
  if (!d) return out;
  for (const k of GOAL_KEYS) {
    if (read(k, d.text[k]) === null) out[k] = k === 'calories' ? `Calories can be 0 to ${groupNumber(GOAL_MAX_KCAL)}.` : `${LABEL[k]} can be 0 to ${groupNumber(GOAL_MAX_GRAMS)} g.`;
  }
  return out;
}
