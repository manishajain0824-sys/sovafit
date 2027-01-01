import { describe, expect, it } from 'vitest';
import { BuildMealPlanArgs, EditMealPlanArgs, EndMealPlanArgs, FindMealsArgs, isOpenSwap, wantsMealPlan } from '../../src/assistant/meal-args';
import {
  buildMealDraft,
  draftAverage,
  draftDayItems,
  draftDayList,
  draftDayTotals,
  dropFlagged,
  editMealDraft,
  itemMacros,
  lowCalories,
  draftDish,
  mealDraftForModel,
  mealFlags,
  mealPlanEffect,
  mealPlanEnd,
  mealPlanPayload,
  mealRange,
  runningPlan,
  mealSwapChoices,
  swapMeal,
  weeksUntil,
  type MealDraft,
  type MealRun,
  type MealSource,
} from '../../src/assistant/meal-draft';
import { leaveOuts } from '../../src/assistant/meal-leave-out';
import type { MealPlanSlot } from '../../src/food/meal-plan';

const JORDAN = '00000000-0000-4000-8000-000000000001';
let n = 0;
const dish = (name: string, slot: MealPlanSlot, kcal: number, ingredients: string[] | null, over: Partial<MealSource> = {}): MealSource => {
  n += 1;
  return { kind: 'recipe', id: `r${n}`, versionId: `v${n}`, name, serving: '1 serving', kcal, protein: 30, carbs: 40, fat: 15, slots: [slot], ingredients: ingredients && ingredients.map((i) => ({ name: i, packaged: false })), ...over };
};
const LIB = [
  dish('Berry oats', 'Breakfast', 450, ['Oats', 'Blueberries']),
  dish('Eggs on toast', 'Breakfast', 500, ['Egg', 'Bread']),
  dish('Chicken bowl', 'Lunch', 650, ['Chicken breast', 'Rice']),
  dish('Bean wrap', 'Lunch', 600, ['Black beans', 'Tortilla']),
  dish('Salmon and potatoes', 'Dinner', 720, ['Salmon', 'Potatoes']),
  dish('Beef stir fry', 'Dinner', 700, ['Beef', 'Broccoli']),
  dish('Tofu curry', 'Dinner', 640, ['Tofu', 'Rice']),
  dish('Satay noodles', 'Dinner', 750, ['Rice noodles', 'Peanut butter']),
  dish('House energy bites', 'Snack', 200, null),
  dish('Yogurt and berries', 'Snack', 180, ['Yogurt', 'Blueberries']),
];
const args = (over: Record<string, unknown> = {}) => BuildMealPlanArgs.parse({ name: 'Lean and steady', client_ids: [JORDAN], calories: 2200, repeats_weeks: 2, meals_per_day: 4, leave_out: ['peanuts'], ...over });
const edit = (over: Record<string, unknown>) => EditMealPlanArgs.parse(over);
const build = (over: Record<string, unknown> = {}, lib = LIB, saved = leaveOuts([])): MealDraft => {
  const r = buildMealDraft(args(over), lib, saved);
  if (!r.ok) throw new Error(r.problems.join('; '));
  return r.draft;
};
const names = (d: MealDraft) => new Set(d.items.map((i) => i.source.name));

describe('meal plan arguments', () => {
  it('reads what a small model sends and refuses the rest', () => {
    const a = args({ dishes: [{ meal: 'Dinner', name: 'Salmon and potatoes', day: 'Friday', week: '', portions: null }] });
    expect(a.dishes).toEqual([{ meal: 'Dinner', name: 'Salmon and potatoes', day: 5 }]);
    for (const bad of [{ repeats_weeks: 3 }, { repeats_weeks: 5 }, { meals_per_day: 2 }, { calories: 100 }, { client_ids: [] }, { weight: 80 }, { name: 'x'.repeat(61) }, { runs_weeks: 27 }])
      expect(BuildMealPlanArgs.safeParse({ ...args(), ...bad }).success, JSON.stringify(bad)).toBe(false);
    expect(EditMealPlanArgs.safeParse({}).success).toBe(false);
    expect(EditMealPlanArgs.safeParse({ changes: [{ name: 'Tofu curry' }] }).success).toBe(false);
    expect(EditMealPlanArgs.safeParse({ changes: [{ day: 'monday' }] }).success).toBe(false);
    expect(EditMealPlanArgs.safeParse({ changes: [{ meal: 'dinner', day: 'monday', name: 'Tofu curry', without: 'fish' }] }).success).toBe(false);
    expect(edit({ changes: [{ meal: 'dinner', day: 'monday', without: 'fish' }] }).changes!.map(isOpenSwap)).toEqual([true]);
    expect(FindMealsArgs.parse({ meal: 'snack', search: '' })).toEqual({ meal: 'Snack' });
    expect(EndMealPlanArgs.safeParse({ client_id: 'Jordan' }).success).toBe(false);
  });

  it('knows a clear request for a meal plan', () => {
    for (const q of ['Build Jordan a 2,200 kcal meal plan', 'End Jordan’s meal plan', 'make two weeks of meals for Sam', 'Can you write a food plan for Alex?',
      'Assign Sam a meal plan from Monday', 'Put Alex on a 2000 kcal meal plan', 'Set up an eating plan for Jordan', 'Give Sam 2,200 kcal a day, no fish', 'Plan meals for next week for Sam', 'Stop Sam’s meal plan today',
    ]) expect(wantsMealPlan(q), q).toBe(true);
    for (const q of ['How do I build a meal plan?', 'Which meal plan is Jordan on?', 'Write to Jordan about the meal plan', 'Build a leg day for Jordan',
      'Build a 500 calorie workout for Sam', 'Set Sam’s target to 2000 kcal', 'Give me a summary of Jordan’s meal plan', 'Draft a message to Sam about 2000 calories', 'How many calories did Sam eat?',
    ]) expect(wantsMealPlan(q), q).toBe(false);
  });
});

describe('the draft', () => {
  it('fills every day of every week from the coach’s recipes, without what is left out', () => {
    const d = build();
    expect(d.items).toHaveLength(2 * 7 * 4);
    expect(names(d).has('Satay noodles')).toBe(false);
    // No ingredient list: never chosen by the code.
    expect(names(d).has('House energy bites')).toBe(false);
    for (const { week, day } of draftDayList(d)) {
      const today = draftDayItems(d, week, day);
      expect(today.map((i) => i.slot)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
      expect(new Set(today.map((i) => i.source.id)).size).toBe(4);
    }
  });

  it('sets portions in halves near the calories and adds up the real numbers', () => {
    const d = build();
    for (const t of draftDayList(d)) expect(Math.abs(t.kcal - 2200)).toBeLessThanOrEqual(220);
    for (const i of d.items) expect(i.quantity * 2).toBe(Math.round(i.quantity * 2));
    const days = draftDayList(d);
    expect(draftAverage(d).kcal).toBe(Math.round(days.reduce((s, t) => s + t.kcal, 0) / days.length));
    expect(draftDayTotals(d, 1, 1).kcal).toBe(draftDayItems(d, 1, 1).reduce((s, i) => s + itemMacros(i).kcal, 0));
  });

  it('keeps the coach’s own dishes, days and portions', () => {
    const d = build({ dishes: [{ meal: 'dinner', name: 'tofu curry' }, { meal: 'dinner', name: 'Salmon and potatoes', day: 'friday', portions: 2 }, { meal: 'lunch', name: 'Bean wrap', portions: 1.5 }] });
    expect(draftDayItems(d, 1, 5)[2]).toMatchObject({ source: { name: 'Salmon and potatoes' }, quantity: 2 });
    expect(draftDayItems(d, 2, 5)[2]!.source.name).toBe('Salmon and potatoes');
    expect(draftDayItems(d, 2, 4)[2]!.source.name).toBe('Tofu curry');
    expect(d.items.filter((i) => i.slot === 'Lunch').every((i) => i.source.name === 'Bean wrap' && i.quantity === 1.5)).toBe(true);
  });

  it('refuses a dish with something left out, an unknown dish and words Sovafit does not use', () => {
    const r = buildMealDraft(args({ dishes: [{ meal: 'dinner', name: 'Satay noodles' }, { meal: 'dinner', name: 'Salmon pie' }] }), LIB);
    expect(r).toEqual({ ok: false, problems: ['Satay noodles has peanuts; choose another dish', 'no dish called Salmon pie; closest: Salmon and potatoes'] });
    expect(buildMealDraft(args({ name: 'Cheat day plan' }), LIB)).toMatchObject({ ok: false });
  });

  it('says so when the coach has no recipes that fit', () => {
    expect(buildMealDraft(args(), [])).toMatchObject({ ok: false, noRecipes: true });
    const r = buildMealDraft(args(), LIB.filter((s) => s.slots[0] !== 'Snack'));
    expect(r).toMatchObject({ ok: false, problems: [expect.stringContaining('snack')] });
    expect(r).not.toHaveProperty('noRecipes');
  });

  it('never chooses a dish against the client’s own notes, and flags one the coach named', () => {
    const fish = leaveOuts(['fish'], true);
    expect(names(build({}, LIB, fish)).has('Salmon and potatoes')).toBe(false);
    const d = build({ dishes: [{ meal: 'dinner', name: 'Salmon and potatoes' }, { meal: 'snack', name: 'House energy bites' }] }, LIB, fish);
    expect(mealFlags(d, fish).map((f) => [f.source.name, f.check.state])).toEqual([['Salmon and potatoes', 'has'], ['House energy bites', 'unknown']]);
    const clean = dropFlagged(d, LIB, fish);
    expect(mealFlags(clean.draft, fish)).toEqual([]);
    expect(clean.short).toEqual([{ slot: 'Snack', only: expect.objectContaining({ name: 'Yogurt and berries' }) as unknown }]);
  });
});

describe('changing the draft', () => {
  const d = build();
  const ok = (r: ReturnType<typeof editMealDraft>): MealDraft => {
    if (!r.ok) throw new Error(r.problems.join('; '));
    return r.draft;
  };

  it('changes one place and leaves the other days alone', () => {
    const e = ok(editMealDraft(d, edit({ changes: [{ meal: 'dinner', week: 1, day: 'monday', name: 'Beef stir fry' }] }), LIB));
    expect(draftDayItems(e, 1, 1)[2]!.source.name).toBe('Beef stir fry');
    for (const t of draftDayList(d).slice(1)) expect(draftDayItems(e, t.week, t.day)).toEqual(draftDayItems(d, t.week, t.day));
  });

  it('replaces a dish everywhere, and drops what a new leave-out rules out', () => {
    const e = ok(editMealDraft(d, edit({ changes: [{ replace: 'Salmon and potatoes', name: 'Tofu curry' }] }), LIB));
    expect(names(e).has('Salmon and potatoes')).toBe(false);
    const f = ok(editMealDraft(d, edit({ leave_out: ['fish'] }), LIB));
    expect(names(f).has('Salmon and potatoes')).toBe(false);
    expect(f.leaveOut).toEqual(['peanuts', 'fish']);
    expect(ok(editMealDraft(f, edit({ allow_again: ['fish'] }), LIB)).leaveOut).toEqual(['peanuts']);
  });

  it('goes from two weeks to four, and keeps the first two', () => {
    const e = ok(editMealDraft(d, edit({ repeats_weeks: 4 }), LIB));
    expect(e.items).toHaveLength(4 * 7 * 4);
    expect(draftDayItems(e, 2, 3).map((i) => i.source.name)).toEqual(draftDayItems(d, 2, 3).map((i) => i.source.name));
    expect(ok(editMealDraft(d, edit({ meals_per_day: 3 }), LIB)).items.some((i) => i.slot === 'Snack')).toBe(false);
  });

  it('re-portions for new calories, and answers a change that fits nothing', () => {
    const e = ok(editMealDraft(d, edit({ calories: 1800 }), LIB));
    expect(Math.abs(draftAverage(e).kcal - 1800)).toBeLessThan(180);
    expect(editMealDraft(d, edit({ changes: [{ replace: 'Pizza', portions: 2 }] }), LIB)).toEqual({ ok: false, problems: ['nothing in the draft matches Pizza'] });
    expect(editMealDraft(d, edit({ changes: [{ meal: 'dinner', name: 'Satay noodles' }] }), LIB)).toMatchObject({ ok: false });
  });

  it('offers up to three swaps that fit, with the day they make', () => {
    const place = { week: 1, day: 1, slot: 'Dinner' } as const;
    const now = draftDayItems(d, 1, 1)[2]!.source.name;
    const c = mealSwapChoices(d, place, LIB);
    expect(c.length).toBeGreaterThan(0);
    expect(c.length).toBeLessThanOrEqual(3);
    expect(c.map((x) => x.source.name)).not.toContain(now);
    expect(c.map((x) => x.source.name)).not.toContain('Satay noodles');
    const e = swapMeal(d, place, c[0]!);
    expect(draftDayTotals(e, 1, 1).kcal).toBe(c[0]!.dayKcal);
    expect(draftDayItems(e, 2, 1)).toEqual(draftDayItems(d, 2, 1));
  });
});

describe('very low calories', () => {
  it('checks the average and every day, against the app’s own floor', () => {
    const low = build({ calories: 1000, meals_per_day: 3 });
    const r = lowCalories(low, [{ id: JORDAN, minCalories: null }])!;
    expect(r).toMatchObject({ floor: 1200, clientId: JORDAN, averageLow: true, average: draftAverage(low).kcal });
    expect(r.lowest.kcal).toBe(Math.min(...draftDayList(low).map((t) => t.kcal)));
    const d = build();
    expect(lowCalories(d, [{ id: JORDAN, minCalories: null }])).toBeNull();
    expect(lowCalories(d, [{ id: JORDAN, minCalories: 2600 }])).toMatchObject({ floor: 2600 });
    // One very low day is enough, even when the average is fine.
    const oneLow = { ...d, items: d.items.filter((i) => i.week !== 1 || i.day !== 3 || i.slot === 'Snack') };
    expect(lowCalories(oneLow, [{ id: JORDAN, minCalories: null }])).toMatchObject({ averageLow: false, lowest: { week: 1, day: 3 } });
  });
});

describe('dates and what changes', () => {
  const run = (name: string, startsOn: string, endsOn: string): MealRun => ({ assignmentId: name, planId: name, name, startsOn, endsOn });
  it('writes the run in whole weeks', () => {
    expect(mealPlanEnd('2027-01-04', 4)).toBe('2027-01-31');
    expect(mealRange('2027-01-04', '2027-01-31')).toBe('Mon 4 to Sun 31 January');
    expect(mealRange('2027-01-18', '2027-02-14')).toBe('Mon 18 January to Sun 14 February');
    expect(weeksUntil('2027-01-04', '2027-01-31')).toBe(4);
    expect(weeksUntil('2027-01-04', '2027-02-01')).toBe(5);
  });
  it('finds what the new plan replaces, what never starts and what comes after', () => {
    const cut = run('Cut, phase 1', '2026-12-01', '2027-02-14');
    const later = run('Maintain', '2027-01-20', '2027-03-01');
    const after = run('Spring', '2027-03-08', '2027-04-04');
    expect(mealPlanEffect([after, cut, later], '2027-01-04', '2027-01-31')).toEqual({ replaces: cut, neverStarts: [later], next: after });
    expect(mealPlanEffect([], '2027-01-04', '2027-01-31')).toEqual({ replaces: null, neverStarts: [], next: null });
    // A plan that was cut to nothing never ran.
    expect(mealPlanEffect([run('Gone', '2027-01-10', '2027-01-09')], '2027-01-04', '2027-01-31').neverStarts).toEqual([]);
    expect(runningPlan([after, cut], '2027-01-05')).toBe(cut);
    expect(runningPlan([after], '2027-01-05')).toBe(after);
  });
});

describe('out of the draft', () => {
  it('gives the model what the coach said, and nothing the app chose', () => {
    const d = build({ repeats_weeks: 4, note: 'Drink water with each meal.', leave_out: ['peanuts'] });
    expect(mealDraftForModel(d)).toEqual({ name: 'Lean and steady', note: 'Drink water with each meal.', repeats_weeks: 4, meals: 'breakfast / lunch / dinner / snack', leaves_out: ['peanuts'], dishes: 'On the card shown to the coach.' });
  });
  it('finds the dish the coach means in the draft', () => {
    const { items } = build({ repeats_weeks: 1 });
    const name = items[0]!.source.name;
    expect(draftDish(name.toUpperCase(), items)).toBe(name);
    expect(draftDish(`the ${name.split(' ')[0]!}`, items.filter((i) => i.source.name === name))).toBe(name);
    expect(draftDish('the', items)).toBeNull();
    expect(draftDish('pizza', items)).toBeNull();
  });
  it('saves references and portions, never numbers', () => {
    const p = mealPlanPayload(build({ repeats_weeks: 1 }), 'ws', 'plan') as { items: Record<string, unknown>[] };
    expect(p).toMatchObject({ workspace_id: 'ws', id: 'plan', name: 'Lean and steady', cycle_weeks: 1 });
    expect(p.items).toHaveLength(28);
    expect(Object.keys(p.items[0]!).sort()).toEqual(['alt_group', 'day', 'kind', 'position', 'quantity', 'recipe_version_id', 'serving_label', 'slot', 'week']);
  });
});
