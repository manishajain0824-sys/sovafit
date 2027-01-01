import { z } from 'zod';
import { MEAL_PLAN_LIMITS, type MealPlanSlot } from '../food/meal-plan';
import { blankless, ClientIds, Day, num, WEEKDAY_WORDS, words } from './workout-args';

// The arguments of Sova's meal plan tools (design spec, section 2 item 20). Like the workout ones: short typed fields,
// dishes by the exact name a search returned, and no sums, dates or day-by-day tables. The model says which dishes and
// how many calories; the code lays them over the weeks, sets the portions and checks what is left out.

export const MEAL_DISHES_MAX = 40;
const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
const SLOT: Record<(typeof MEALS)[number], MealPlanSlot> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
const lower = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : v);

const Slot = z.preprocess(lower, z.enum(MEALS, 'must be breakfast, lunch, dinner or snack')).transform((m) => SLOT[m]);
const Repeats = num(1, 4, true).refine((n) => n !== 3, 'must be 1, 2 or 4');
const PerDay = num(3, 4, true);
const Runs = num(1, MEAL_PLAN_LIMITS.maxAssignmentWeeks, true);
const Calories = num(500, 8000, true);
const Protein = num(20, 500, true);
/** ISO weekday, Monday = 1. */
const PlanDayOfWeek = z
  .preprocess(lower, z.enum(WEEKDAY_WORDS, 'must be a weekday, like monday'))
  .transform((d) => WEEKDAY_WORDS.indexOf(d) || 7);
const Things = z.array(words(40), 'must be a list of foods').max(12, 'at most 12');
const where = { week: num(1, MEAL_PLAN_LIMITS.maxCycleWeeks, true).optional(), day: PlanDayOfWeek.optional(), portions: num(0.5, 6, false).optional() };

const DishShape = z.strictObject({ meal: Slot, name: words(120), ...where });
export type MealDishArgs = z.infer<typeof DishShape>;

const MealChangeShape = z.strictObject({ meal: Slot.optional(), replace: words(120).optional(), name: words(120).optional(), without: words(80).optional(), ...where }).superRefine((c, ctx) => {
  if (!c.meal && !c.replace && c.day === undefined) ctx.addIssue({ code: 'custom', message: 'say which meal: give meal, day or replace' });
  if (c.name || c.portions !== undefined) {
    if (c.without) ctx.addIssue({ code: 'custom', message: 'without is only for a swap with no new dish name' });
  } else if (!c.meal || c.day === undefined) ctx.addIssue({ code: 'custom', message: 'give the new dish name or portions; to let the coach pick, give meal and day' });
});
export type MealChangeArgs = z.infer<typeof MealChangeShape>;

/** A meal to change without a new dish: the coach picks from three. */
export const isOpenSwap = (c: MealChangeArgs): c is MealChangeArgs & { meal: MealPlanSlot; day: number } => !c.name && c.portions === undefined && !!c.meal && c.day !== undefined;

export const BuildMealPlanArgs = z.preprocess(
  blankless,
  z.strictObject({
    name: words(MEAL_PLAN_LIMITS.nameMax),
    client_ids: ClientIds,
    calories: Calories,
    protein_g: Protein.optional(),
    repeats_weeks: Repeats,
    meals_per_day: PerDay,
    leave_out: Things.optional(),
    dishes: z.array(z.preprocess(blankless, DishShape), 'must be a list of dishes').max(MEAL_DISHES_MAX, `at most ${MEAL_DISHES_MAX} dishes`).optional(),
    note: words(MEAL_PLAN_LIMITS.noteMax).optional(),
    start: Day.optional(),
    runs_weeks: Runs.optional(),
  }),
);
export type BuildMealPlanArgs = z.infer<typeof BuildMealPlanArgs>;

export const EditMealPlanArgs = z.preprocess(
  blankless,
  z
    .strictObject({
      changes: z.array(z.preprocess(blankless, MealChangeShape), 'must be a list of changes').max(MEAL_DISHES_MAX, `at most ${MEAL_DISHES_MAX} changes`).optional(),
      name: words(MEAL_PLAN_LIMITS.nameMax).optional(),
      client_ids: ClientIds.optional(),
      calories: Calories.optional(),
      protein_g: Protein.optional(),
      repeats_weeks: Repeats.optional(),
      meals_per_day: PerDay.optional(),
      leave_out: Things.optional(),
      allow_again: Things.optional(),
      note: words(MEAL_PLAN_LIMITS.noteMax).optional(),
      start: Day.optional(),
      runs_weeks: Runs.optional(),
    })
    .refine((a) => Object.values(a).some((v) => v !== undefined && (!Array.isArray(v) || v.length > 0)), 'give at least one change'),
);
export type EditMealPlanArgs = z.infer<typeof EditMealPlanArgs>;

export const FindMealsArgs = z.preprocess(blankless, z.strictObject({ meal: Slot.optional(), search: words(80).optional(), leave_out: Things.optional() }));
export type FindMealsArgs = z.infer<typeof FindMealsArgs>;
export const FindFoodsArgs = z.strictObject({ names: z.array(words(60), 'must be a list of names').min(1, 'give at least one name').max(8, 'at most 8 names at once') });
export const EndMealPlanArgs = z.strictObject({ client_id: z.string('must be an id from find_client').uuid('must be an id from find_client').transform((s) => s.toLowerCase()) });

// The coach's own clear words, so the meal tools are open from the question's first call. A wrong yes only adds the
// tools; a wrong no costs a call, and the whole prompt is sent afresh.
const MAKE = /\b(build|create|make|write|draft|plan|design|prepare|put|turn|give|assign|set|schedule|start|change|update|extend|replace|end|stop|cancel|finish)\b/i;
const THING = /\b((meal|food|diet|eating|nutrition)[- ]?plan|(day|week)s? of (meals|eating|food)|(meals|menu) for (the|this|next|a|one|two|three|four|\d) ?\w* ?weeks?)s?\b/i;
// "Give Sam 2,200 kcal a day, no fish": calories are a plan unless they are about training or a target.
const CALORIES = /\b\d[\d,.]*\s*(k?cals?|calories)\b/i;
const NOT_FOOD = /\b(workout|session|circuit|training|burn\w*|targets?|goals?|recipes?)\b/i;
const NOT_A_BUILD = /^\s*(how|where|when|why|what|which|who|did|does|do|is|are|has|have|can i)\b|\b(message|reply|write to|check-?in|summar\w+)\b/i;
/** "Build … a meal plan", "End Jordan's meal plan": clear enough to open the meal tools without asking the model. */
export function wantsMealPlan(question: string): boolean {
  const make = MAKE.exec(question);
  if (make === null || NOT_A_BUILD.test(question)) return false;
  return THING.test(question.slice(make.index)) || (CALORIES.test(question) && !NOT_FOOD.test(question));
}
