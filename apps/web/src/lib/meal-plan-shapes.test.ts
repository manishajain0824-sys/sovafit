import { describe, expect, it } from 'vitest';
import { DEFAULT_WEEK_INPUTS, dayTargetsForSave, dayTargetsValid, inputsFromPlan, type WeekInputs } from './meal-plan-week';

// The page side of supabase/tests/meal_plan_page_shapes.test.sql: the same literals, in the same order. What the page builds
// for each scenario must equal the literal the database test saves (and the database accepts), and what the database
// refuses the page's own check refuses too.
const base = { clientCount: 0, inputs: DEFAULT_WEEK_INPUTS, dailyKcal: 2000, clientHasGoal: true, matchesHers: false, belowMinimumOpen: false, hadSavedInputs: false };
const zig = (high: number[], extra: { protein: number; carbs: number; fat: number }, daily: number | null) => ({ pattern: 'zigzag', high_days: high, extra, daily_kcal: daily });
const withInputs = (i: Partial<WeekInputs>): WeekInputs => ({ ...DEFAULT_WEEK_INPUTS, ...i });

describe('every day_targets shape the page sends (database file: meal_plan_page_shapes.test.sql)', () => {
  const cases: [string, ReturnType<typeof dayTargetsForSave>, unknown][] = [
    ['template, Zigzag, defaults, Daily calories 2,000', dayTargetsForSave(base), zig([6, 7], { protein: 25, carbs: 50, fat: 10 }, 2000)],
    ['template, Zigzag, Daily calories empty', dayTargetsForSave({ ...base, dailyKcal: null }), zig([6, 7], { protein: 25, carbs: 50, fat: 10 }, null)],
    ['template, Zigzag, 3 higher days', dayTargetsForSave({ ...base, inputs: withInputs({ highDays: [1, 3, 5] }) }), zig([1, 3, 5], { protein: 25, carbs: 50, fat: 10 }, 2000)],
    ['template, Linear', dayTargetsForSave({ ...base, inputs: withInputs({ pattern: 'linear' }) }), { pattern: 'linear', daily_kcal: 2000 }],
    ['template, Linear, Daily calories empty', dayTargetsForSave({ ...base, inputs: withInputs({ pattern: 'linear' }), dailyKcal: null }), { pattern: 'linear', daily_kcal: null }],
    ['template, Zigzag off under 1,200 saves Linear', dayTargetsForSave({ ...base, zigzagOff: true, dailyKcal: 1100 }), { pattern: 'linear', daily_kcal: 1100 }],
    ['one client, Zigzag, no daily_kcal', dayTargetsForSave({ ...base, clientCount: 1, inputs: withInputs({ extra: { protein: '0', carbs: '60', fat: '10' } }) }), zig([6, 7], { protein: 0, carbs: 60, fat: 10 }, null)],
    ['one client, changed to Linear', dayTargetsForSave({ ...base, clientCount: 1, inputs: withInputs({ pattern: 'linear' }) }), { pattern: 'linear', daily_kcal: null }],
    [
      'one client, her extra has a decimal (12.5 g)',
      dayTargetsForSave({ ...base, clientCount: 1, inputs: inputsFromPlan({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 12.5, carbs: 60, fat: 10 } }, DEFAULT_WEEK_INPUTS) }),
      zig([6, 7], { protein: 12.5, carbs: 60, fat: 10 }, null),
    ],
    ['2 or more clients, or her own plan: {}', dayTargetsForSave({ ...base, clientCount: 2 }), {}],
    ['name only edit or below the minimum: key left out', dayTargetsForSave({ ...base, belowMinimumOpen: true, hadSavedInputs: true }), undefined],
  ];
  for (const [label, produced, literal] of cases) {
    it(`accepted: ${label}`, () => {
      expect(produced).toEqual(literal);
      expect(dayTargetsValid(produced)).toBe(true);
    });
  }

  const refused: [string, unknown][] = [
    ['Linear with high_days: []', { pattern: 'linear', high_days: [], daily_kcal: 2000 }],
    ['Linear with extra 0 / 0 / 0', { pattern: 'linear', extra: { protein: 0, carbs: 0, fat: 0 }, daily_kcal: 2000 }],
    ['the old Zigzag off shape', { pattern: 'linear', high_days: [], extra: { protein: 0, carbs: 0, fat: 0 }, daily_kcal: 1100 }],
    ['Daily calories over 10,000', zig([6, 7], { protein: 25, carbs: 50, fat: 10 }, 10001)],
    ['Zigzag with 4 higher days', zig([1, 2, 3, 4], { protein: 25, carbs: 50, fat: 10 }, null)],
  ];
  for (const [label, literal] of refused) {
    it(`refused: ${label}`, () => expect(dayTargetsValid(literal as never)).toBe(false));
  }
});
