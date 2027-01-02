import { describe, expect, it } from 'vitest';
import {
  PLAN_DAY_WORDS,
  dayTotalMark,
  differsBox,
  planDayTargets,
  planFooterLine,
  planIssueWords,
  sameWeekPlan,
  weekTotalLine,
} from '../../src/food/plan-day-targets';
import { zigzagSplit, type WeekPlan } from '../../src/food/week-plan';

const goal = (calories: number) => ({ calories, protein: 150, carbs: 200, fat: 60 });
// 1,940 kcal = 185 g protein + 300 g carbs (each extra is 300 g at most)
const extra1940 = { protein: 185, carbs: 300, fat: 0 };
// 390 kcal = 75 g carbs + 10 g fat
const extra390 = { protein: 0, carbs: 75, fat: 10 };
const kcals = (r: ReturnType<typeof planDayTargets>) => r.days?.map((d) => d.kcal);

describe('planDayTargets', () => {
  it('Zigzag: 3 higher days at 1,900 -> lower days 1,607 1,607 1,608 1,608', () => {
    const r = planDayTargets({ base: goal(1900), plan: { pattern: 'zigzag', highDays: [5, 6, 7], extra: extra390 } });
    expect(kcals(r)).toEqual([1607, 1607, 1608, 1608, 2290, 2290, 2290]);
    expect(r.days?.map((d) => d.higher)).toEqual([false, false, false, false, true, true, true]);
  });

  it('Zigzag: 1 higher day at 3,840 -> 1,576 1,576 1,577 1,577 1,577 1,577', () => {
    const r = planDayTargets({ base: goal(1900), plan: { pattern: 'zigzag', highDays: [7], extra: extra1940 } });
    expect(kcals(r)).toEqual([1576, 1576, 1577, 1577, 1577, 1577, 3840]);
  });

  it('calls zigzagSplit instead of copying it', () => {
    const plan: WeekPlan = { pattern: 'zigzag', highDays: [2, 4], extra: extra390 };
    const split = zigzagSplit(goal(1900), [2, 4], extra390);
    expect(kcals(planDayTargets({ base: goal(1900), plan }))).toEqual([1, 2, 3, 4, 5, 6, 7].map((d) => split[d as 1].calories));
  });

  it('Linear is the goal every day, with no minimum lift (1,100 x 7)', () => {
    const r = planDayTargets({ base: goal(1100), plan: { pattern: 'linear' } });
    expect(kcals(r)).toEqual([1100, 1100, 1100, 1100, 1100, 1100, 1100]);
  });

  it('a template with no Daily calories has no day targets', () => {
    expect(planDayTargets({ base: null, plan: { pattern: 'linear' } }).days).toBeNull();
  });

  it('a template gets kcal only (no grams)', () => {
    const r = planDayTargets({ base: { calories: 2000 }, plan: { pattern: 'linear' } });
    expect(r.days?.[0]).toMatchObject({ kcal: 2000, protein: null, carbs: null, fat: null });
  });

  it('Training / rest follows dayTargets for her plan', () => {
    const plan: WeekPlan = { pattern: 'training_rest', train: { protein: 0, carbs: 50, fat: 0 }, rest: { protein: 0, carbs: -25, fat: 0 } };
    const r = planDayTargets({ base: goal(2000), plan, weekOf: '2026-12-21', trainingDays: new Set(['2026-12-21', '2026-12-23']) });
    expect(kcals(r)).toEqual([2200, 1900, 2200, 1900, 1900, 1900, 1900]);
  });
});

describe('weekTotalLine', () => {
  const line = (plan: WeekPlan) => weekTotalLine(planDayTargets({ base: goal(1900), plan }).days!, plan);
  it('is 7 x the goal and the higher-day count', () => {
    expect(line({ pattern: 'zigzag', highDays: [5, 6], extra: extra390 })).toBe('Week 13,300 kcal \u00b7 2 higher days');
    expect(line({ pattern: 'zigzag', highDays: [7], extra: extra390 })).toBe('Week 13,300 kcal \u00b7 1 higher day');
    expect(line({ pattern: 'linear' })).toBe('Week 13,300 kcal');
  });
  it('a Zigzag turned into Linear (template 1,100) has no higher-day count', () => {
    const plan: WeekPlan = { pattern: 'zigzag', highDays: [6, 7], extra: extra390 };
    expect(weekTotalLine(planDayTargets({ base: { calories: 1100 }, plan }).days!, plan)).toBe('Week 7,700 kcal');
  });
  it('Training / rest adds up its own days (frame 17c: 3 x 2,100 + 4 x 1,750)', () => {
    const tr: WeekPlan = { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: 0, carbs: 0, fat: 0 } };
    expect(weekTotalLine([2100, 1750, 2100, 1750, 2100, 1750, 1750].map((kcal) => ({ kcal })), tr)).toBe('Week 13,300 kcal');
    expect(weekTotalLine([2000, 2000, 2000, 2000, 2000, 2000, 1900].map((kcal) => ({ kcal })), tr)).toBe('Week 13,900 kcal');
  });
});

describe('week sums and Zigzag under the minimum', () => {
  const sum = (r: ReturnType<typeof planDayTargets>, k: 'kcal' | 'protein' | 'carbs' | 'fat') => r.days!.reduce((s, d) => s + (d[k] ?? 0), 0);
  it.each([[1], [2], [3]])('%i higher day(s): kcal and grams add up to 7 x the goal', (n) => {
    for (const calories of [1900, 1901]) {
      const base = { calories, protein: 150, carbs: 200, fat: 60 };
      const r = planDayTargets({ base, plan: { pattern: 'zigzag', highDays: [7, 6, 5].slice(0, n), extra: extra390 } });
      expect(sum(r, 'kcal')).toBe(calories * 7);
      for (const k of ['protein', 'carbs', 'fat'] as const) expect(Math.round(sum(r, k) * 10) / 10).toBe(base[k] * 7);
    }
  });
  it('a template adds up to 7 x Daily calories', () => {
    const r = planDayTargets({ base: { calories: 2001 }, plan: { pattern: 'zigzag', highDays: [6, 7], extra: extra390 } });
    expect(sum(r, 'kcal')).toBe(2001 * 7);
  });
  it('frame 17b: a template at 1,100 with Zigzag is Linear, 1,100 x 7', () => {
    const plan: WeekPlan = { pattern: 'zigzag', highDays: [6, 7], extra: extra390 };
    expect(kcals(planDayTargets({ base: { calories: 1100 }, plan }))).toEqual([1100, 1100, 1100, 1100, 1100, 1100, 1100]);
    expect(planDayTargets({ base: { calories: 1100 }, plan }).days?.some((d) => d.higher)).toBe(false);
  });
});

describe('dayTotalMark (fit)', () => {
  const t = 2390;
  const planned = (pct: number, sign: 1 | -1) => Math.round(t * (1 + (sign * (pct - 0.5)) / 100));
  it('pins the picture marks', () => {
    expect(dayTotalMark(2620, t)).toBe('Fits');
    for (const p of [30, 34, 24, 36, 47]) expect(dayTotalMark(planned(p, -1), t)).toBe(`Under ${p}%`);
    for (const p of [15, 38]) expect(dayTotalMark(planned(p, 1), t)).toBe(`Over ${p}%`);
  });
  it('shows nothing for a free day, no target, or while the minimum box is open', () => {
    expect(dayTotalMark(null, t)).toBeNull();
    expect(dayTotalMark(2000, null)).toBeNull();
    expect(dayTotalMark(1000, t, { belowMinimumOpen: true })).toBeNull();
  });
});

describe('planIssueWords', () => {
  const base = goal(1900);
  const w = (plan: WeekPlan, o: Parameters<typeof planIssueWords>[2] = {}) => planIssueWords(base, plan, o);
  const z = (highDays: number[], extra = extra390): WeekPlan => ({ pattern: 'zigzag', highDays, extra });

  it('words every error and the warning', () => {
    expect(w(z([1, 2, 3, 4])).errors).toEqual(['3 higher days is the most. Tap a higher day to make it a lower day first.']);
    expect(w(z([1, 2, 3, 4]), { phone: true }).errors).toEqual(['3 higher days is the most. Switch another day off first.']);
    expect(w(z([])).errors).toEqual(['Pick at least 1 higher day, or switch to Linear.']);
    expect(w(z([6], { protein: 0, carbs: 0, fat: 0 })).errors).toEqual(['Add an extra to protein, carbs or fat.']);
    expect(w(z([6], { protein: 0, carbs: 301, fat: 0 })).errors).toEqual(['0 to 300 g']);
    expect(w(z([1, 2, 3], { protein: 0, carbs: 0, fat: 100 })).errors).toEqual(['Lower days would go below 0 g of fat. Lower the fat extra.']);
    expect(w(z([7], extra1940)).warnings).toEqual([
      'The higher day is 3,840 kcal, more than 50% above the goal. You can still save.',
    ]);
  });

  it('Training / rest is silent: a day under 1,200 prints as its number only', () => {
    const tr: WeekPlan = { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: 0, carbs: -300, fat: 0 }, overrides: { rest: goal(1000) } };
    expect(w(tr)).toEqual({ errors: [], warnings: [], belowMinimum: null, zigzagOff: null, blocksSave: false });
  });

  it('a bad number in an extra shows the same "0 to 300 g" line and blocks Save', () => {
    const r = w({ pattern: 'zigzag', highDays: [6], extra: { protein: Number.NaN, carbs: 0, fat: 0 } });
    expect(r.errors).toEqual(['0 to 300 g']);
    expect(r.blocksSave).toBe(true);
    expect(w(z([1, 2, 3])).blocksSave).toBe(false);
    expect(w(z([6, 7], extra1940)).blocksSave).toBe(false);
  });

  it('a template skips the below 0 g check', () => {
    expect(planIssueWords({ calories: 1900 }, z([1, 2, 3], { protein: 0, carbs: 0, fat: 100 }), {}).errors).toEqual([]);
  });

  it('a Zigzag template with Daily calories can be saved: the skipped grams check never blocks Save', () => {
    const r = planIssueWords({ calories: 2000 }, z([6, 7]), {});
    expect(r.errors).toEqual([]);
    expect(r.blocksSave).toBe(false);
  });

  it('the 1,200 minimum box (2 higher days, +1,940 kcal) with its three fixes', () => {
    const plan = z([6, 7], extra1940);
    const r = w(plan, { clientName: 'Priya' });
    expect(r.belowMinimum).toEqual({
      headline: 'Meals will be saved. The day goals will not be saved until this is fixed.',
      reason: 'Lower days would be 1,124 kcal, below the 1,200 kcal minimum. Until then Priya keeps her own weekly plan.',
      fixes: [
        'Keep the extra at 1,750 kcal or less (now 1,940)',
        'Use 1 higher day',
        'Raise Priya’s goal to 1,976 kcal or more (Edit Priya’s calories above)',
      ],
    });
    expect(r.errors).toEqual([]);
    expect(w(plan, { clientName: 'Priya', phone: true }).belowMinimum?.fixes[2]).toBe(
      'Raise Priya’s goal to 1,976 kcal or more (Edit calories above)',
    );
  });

  it('a template says Daily calories in the minimum fix and has no "keeps her own" line', () => {
    const r = planIssueWords({ calories: 1900 }, z([6, 7], extra1940), {});
    expect(r.belowMinimum?.reason).toBe('Lower days would be 1,124 kcal, below the 1,200 kcal minimum.');
    expect(r.belowMinimum?.fixes[2]).toBe('Raise Daily calories to 1,976 kcal or more');
  });

  it('a goal under 1,200 keeps Zigzag, as her app shows it: real higher and lower days, no words, Save on', () => {
    const plan = z([6, 7]);
    const split = zigzagSplit(goal(1100), [6, 7], extra390);
    const days = planDayTargets({ base: goal(1100), plan }).days!;
    expect(days.map((d) => d.kcal)).toEqual(([1, 2, 3, 4, 5, 6, 7] as const).map((d) => split[d].calories));
    expect(days.filter((d) => d.higher).map((d) => d.day)).toEqual([6, 7]);
    const r = planIssueWords(goal(1100), plan, { clientName: 'Priya' });
    expect(r).toEqual({ errors: [], warnings: [], belowMinimum: null, zigzagOff: null, blocksSave: false });
  });

  it('a goal under 1,200 still refuses a macro below 0 g', () => {
    const r = planIssueWords(goal(1100), z([1, 2, 3], { protein: 0, carbs: 300, fat: 0 }), { clientName: 'Priya' });
    expect(r.errors).toEqual(['Lower days would go below 0 g of carbs. Lower the carbs extra.']);
    expect(r.blocksSave).toBe(true);
  });

  it('a template under 1,200 turns Zigzag off (the server refuses it)', () => {
    const plan = z([6, 7]);
    expect(planIssueWords({ calories: 1100 }, plan, {}).zigzagOff).toBe(
      'Zigzag is off: Daily calories is below the 1,200 kcal minimum, so a lower day could not stay at 1,200 or more. Raise Daily calories',
    );
    expect(planIssueWords({ calories: 1100 }, { pattern: 'linear' }, {}).zigzagOff).toBeNull();
    expect(planIssueWords({ calories: 1100 }, plan, {}).blocksSave).toBe(false);
    expect(planDayTargets({ base: { calories: 1100 }, plan }).days!.every((d) => d.kcal === 1100 && !d.higher)).toBe(true);
  });
});

describe('sameWeekPlan and the Differs box', () => {
  const sat7: WeekPlan = { pattern: 'zigzag', highDays: [7, 6], extra: extra390 };
  const fri67: WeekPlan = { pattern: 'zigzag', highDays: [5, 6, 7], extra: extra390 };
  it('compares pattern, sorted higher days and extras', () => {
    expect(sameWeekPlan(sat7, { pattern: 'zigzag', highDays: [6, 7], extra: { ...extra390 } })).toBe(true);
    expect(sameWeekPlan(sat7, fri67)).toBe(false);
    expect(sameWeekPlan(sat7, { ...sat7, extra: { protein: 0, carbs: 80, fat: 10 } })).toBe(false);
    expect(sameWeekPlan({ pattern: 'linear' }, { pattern: 'linear' })).toBe(true);
    expect(sameWeekPlan({ pattern: 'linear' }, sat7)).toBe(false);
  });

  it('words the box', () => {
    expect(differsBox(fri67, sat7, 'Priya')).toEqual({
      title: 'Different from Priya’s weekly plan',
      body: 'Hers: Sat + Sun higher. This plan: Fri + Sat + Sun higher (+390 kcal on each higher day).',
      goBack: 'Go back to Priya’s weekly plan',
      makeHers: 'Make this Priya’s weekly plan',
      note: 'Neither changes anything until you Save.',
    });
  });

  it('words it when hers is Linear (Luis answer 8)', () => {
    expect(differsBox(fri67, { pattern: 'linear' }, 'Priya')?.body).toBe(
      'Hers: Linear, every day is the goal. This plan: Fri + Sat + Sun higher (+390 kcal on each higher day).',
    );
  });

  it('never mentions workout days (Training / rest has no Differs box)', () => {
    const sched: WeekPlan = { pattern: 'zigzag', highDays: [6, 7], extra: extra390, highDaysFrom: 'scheduled' };
    expect(differsBox(fri67, sched, 'Priya')?.body).not.toContain('Workout');
    expect(differsBox(fri67, { pattern: 'training_rest', train: extra390, rest: extra390 }, 'Priya')).toBeNull();
  });

  it('is hidden while the below-minimum box is open', () => {
    expect(differsBox(fri67, sat7, 'Priya', { belowMinimumOpen: true })).toBeNull();
  });

  it('is null when nothing differs', () => {
    expect(differsBox(sat7, sat7, 'Priya')).toBeNull();
  });
});

describe('fixed lines', () => {
  it('quotes section 2 exactly', () => {
    expect(PLAN_DAY_WORDS.linearNote).toBe('Linear: every day is the goal. Switch to Zigzag for higher days.');
    expect(PLAN_DAY_WORDS.readOnlyMany('Priya')).toBe('Read only with 2 clients. Showing Priya’s weekly plan.');
    expect(PLAN_DAY_WORDS.noGoal('Aanya')).toBe('Aanya has no goal yet. Set a goal to see day targets.');
    expect(PLAN_DAY_WORDS.trainingRest('Priya')).toBe('Read only · Priya uses Training / rest. Change it on the Nutrition tab');
    expect(PLAN_DAY_WORDS.infoIpad).toBe('Tap a day target to make it a higher day, tap again to undo. You can pick 1 to 3.');
    expect(PLAN_DAY_WORDS.infoPhone).toBe('Open a day and switch on Higher day.');
    expect(PLAN_DAY_WORDS.drawerRecalc('Priya')).toBe(
      'Changing the goal recalculates every day of Priya’s week from the new goal. Her higher days stay.',
    );
    expect(PLAN_DAY_WORDS.goalSaved(2000)).toBe('Goal saved: 2,000 kcal. Every day was recalculated. Higher days stay.');
    expect(PLAN_DAY_WORDS.savingChangesHers('Priya', '2026-12-22')).toBe(
      'Saving also changes Priya’s weekly plan in their app from today (22 Dec).',
    );
  });

  it('footers', () => {
    expect(planFooterLine({ clients: ['Priya'] })).toBe('Saving does not change Priya’s goal.');
    expect(planFooterLine({ clients: ['Priya', 'Aanya'] })).toBe('Saving does not change any client’s goal.');
    expect(planFooterLine({ clients: [] })).toBe('Only for checking this plan. It never changes a client’s calories.');
  });

  it('never says "floor" in words a user reads', () => {
    const all = JSON.stringify([
      planIssueWords(goal(1900), { pattern: 'zigzag', highDays: [6, 7], extra: extra1940 }, { clientName: 'Priya' }),
      planIssueWords(goal(1100), { pattern: 'zigzag', highDays: [6, 7], extra: extra390 }, {}),
      PLAN_DAY_WORDS.linearNote,
    ]);
    expect(all.toLowerCase()).not.toContain('floor');
  });
});
