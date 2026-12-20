import { describe, expect, it } from 'vitest';
import { BANNED_WORDS } from '../../src/food/day-feedback';
import {
  MEAL_PLAN_TEXT,
  SLOT_STATE_LABELS,
  closerRecipe,
  cookOnceNote,
  countedItems,
  cycleWeekOf,
  dayFit,
  dayPickFit,
  fitCheck,
  fitChip,
  macroFit,
  nextPlannedLine,
  pickFit,
  planAdherence,
  planDay,
  planDayTotals,
  planWeekDates,
  swapCompareChip,
  plannedVsEaten,
  validateMealPlan,
  type PlanAssignment,
  type PlanDay,
  type PlanItem,
  type MealPlanSlot,
  type PlanVersion,
} from '../../src/food/meal-plan';

let n = 0;
const item = (o: Partial<PlanItem> & { slot: MealPlanSlot }): PlanItem => ({
  id: `i${++n}`, week: 1, day: 1, position: 0, name: 'Oats', kcal: 400, protein: 20, carbs: 50, fat: 10, ...o,
});
// 2026-12-14 is a Monday.
const asg: PlanAssignment = { id: 'a1', startsOn: '2026-12-14', endsOn: '2027-01-24' };
const mk = (items: PlanItem[], cycleWeeks = 2): PlanVersion => ({ id: 'v1', cycleWeeks, items });

describe('planDay', () => {
  const b = item({ slot: 'Breakfast', id: 'b1' });
  const l = item({ slot: 'Lunch', id: 'l1', kcal: 600 });
  const w2 = item({ slot: 'Lunch', id: 'w2', week: 2, day: 1, name: 'Week two lunch' });
  const v = mk([l, b, w2]);
  it('picks the cycle week and weekday, sorted by slot', () => {
    const d = planDay(v, asg, [], '2026-12-14');
    expect(d.inPlan && d.cycleWeek === 1 && !d.free).toBe(true);
    expect(d.slots.map((s) => s.items.length)).toEqual([1, 1, 0, 0]);
    expect(planDay(v, asg, [], '2026-12-21').slots[1]!.items[0]!.id).toBe('w2');
    expect(planDay(v, asg, [], '2026-12-28').slots[1]!.items[0]!.id).toBe('l1');
  });
  it('is a free day when nothing is planned, outside the dates, or with no assignment', () => {
    expect(planDay(v, asg, [], '2026-12-15').free).toBe(true);
    expect(planDay(v, asg, [], '2026-12-15').inPlan).toBe(true);
    expect(planDay(v, asg, [], '2026-12-13').inPlan).toBe(false);
    expect(planDay(v, asg, [], '2027-01-25').inPlan).toBe(false);
    expect(planDay(null, asg, [], '2026-12-14').free).toBe(true);
    expect(planDay(v, null, [], '2026-12-14').inPlan).toBe(false);
    expect(planDay(v, { ...asg, endsOn: null }, [], '2030-01-07').inPlan).toBe(true);
  });
  it('applies overrides per slot and clears', () => {
    const x = item({ slot: 'Breakfast', id: 'x' });
    const d = planDay(v, asg, [{ day: '2026-12-14', slot: 'Breakfast', items: [x] }, { day: '2026-12-14', slot: 'Lunch', cleared: true }], '2026-12-14');
    expect(d.slots[0]!.items.map((i) => i.id)).toEqual(['x']);
    expect(d.slots[1]!.items).toEqual([]);
    const other = planDay(v, asg, [{ day: '2026-12-15', slot: 'Breakfast', items: [x] }], '2026-12-14');
    expect(other.slots[0]!.items[0]!.id).toBe('b1');
  });
  it('cycle weeks follow Monday-first weeks, even when starting mid-week', () => {
    expect(cycleWeekOf('2026-12-16', '2026-12-16', 2)).toBe(1);
    expect(cycleWeekOf('2026-12-16', '2026-12-20', 2)).toBe(1);
    expect(cycleWeekOf('2026-12-16', '2026-12-21', 2)).toBe(2);
    expect(cycleWeekOf('2026-12-16', '2026-12-28', 2)).toBe(1);
    expect(cycleWeekOf('2026-12-14', '2026-12-14', 1)).toBe(1);
  });
});

describe('totals and "or" choices', () => {
  it('counts the first option of each choice group', () => {
    const a = item({ slot: 'Lunch', position: 0, altGroup: 1, kcal: 500 });
    const b = item({ slot: 'Lunch', position: 1, altGroup: 1, kcal: 900 });
    const c = item({ slot: 'Lunch', position: 2, kcal: 100 });
    expect(countedItems([c, b, a]).map((i) => i.kcal)).toEqual([500, 100]);
    const d = planDay(mk([a, b, c]), asg, [], '2026-12-14');
    expect(planDayTotals(d)).toEqual({ kcal: 600, protein: 40, carbs: 100, fat: 20 });
  });
  it('totals are null on a free day', () => {
    expect(planDayTotals(planDay(mk([]), asg, [], '2026-12-14'))).toBeNull();
  });
});

describe('fitCheck', () => {
  it('fits within 10% either way, inclusive', () => {
    expect(fitCheck(1800, 2000)).toEqual({ kind: 'fits' });
    expect(fitCheck(2200, 2000)).toEqual({ kind: 'fits' });
    expect(fitCheck(2000, 2000)).toEqual({ kind: 'fits' });
  });
  it('under and over with whole percent, never showing 10% as a miss', () => {
    expect(fitCheck(1700, 2000)).toEqual({ kind: 'under', pct: 15 });
    expect(fitCheck(2300, 2000)).toEqual({ kind: 'over', pct: 15 });
    expect(fitCheck(1795, 2000)).toEqual({ kind: 'under', pct: 11 });
    expect(fitCheck(1799, 2000)).toEqual({ kind: 'under', pct: 11 });
  });
  it('free for null planned; fits with no usable target', () => {
    expect(fitCheck(null, 2000)).toEqual({ kind: 'free' });
    expect(fitCheck(500, null)).toEqual({ kind: 'fits' });
    expect(fitCheck(500, 0)).toEqual({ kind: 'fits' });
  });
  it('dayFit uses the day kcal', () => {
    const v = mk([item({ slot: 'Lunch', kcal: 1700 })]);
    expect(dayFit(planDay(v, asg, [], '2026-12-14'), { kcal: 2000, protein: 0, carbs: 0, fat: 0 })).toEqual({ kind: 'under', pct: 15 });
    expect(dayFit(planDay(v, asg, [], '2026-12-15'), { kcal: 2000, protein: 0, carbs: 0, fat: 0 })).toEqual({ kind: 'free' });
  });
  it('chips: tick, arrow + %, dash, with labels', () => {
    expect(fitChip({ kind: 'fits' })).toMatchObject({ icon: 'tick', text: '' });
    expect(fitChip({ kind: 'under', pct: 15 })).toMatchObject({ icon: 'down', text: '15%' });
    expect(fitChip({ kind: 'over', pct: 12 })).toMatchObject({ icon: 'up', text: '12%' });
    expect(fitChip({ kind: 'free' })).toMatchObject({ icon: 'dash', label: 'Free day' });
  });
});

describe('validateMealPlan', () => {
  const ok = { name: 'Cut A', note: '', cycleWeeks: 1, items: [item({ slot: 'Lunch', kcal: 2000 })] };
  const t = { kcal: 2000, protein: 100, carbs: 200, fat: 60 };
  it('a clean plan has nothing', () => {
    expect(validateMealPlan(ok, { dayTargets: { 1: t }, minKcal: 1500 })).toEqual({ errors: [], warnings: [] });
  });
  it('errors: name, note, cycle, banned words, bad items, limits', () => {
    expect(validateMealPlan({ ...ok, name: ' ' }).errors).toHaveLength(1);
    expect(validateMealPlan({ ...ok, name: 'x'.repeat(61) }).errors).toHaveLength(1);
    expect(validateMealPlan({ ...ok, note: 'x'.repeat(501) }).errors).toHaveLength(1);
    expect(validateMealPlan({ ...ok, cycleWeeks: 5 }).errors.length).toBeGreaterThan(0);
    expect(validateMealPlan({ ...ok, name: 'Fasting week' }).errors[0]).toContain('fasting');
    expect(validateMealPlan({ ...ok, items: [item({ slot: 'Lunch', name: 'Cheat meal' })] }).errors[0]).toContain('cheat');
    expect(validateMealPlan({ ...ok, items: [item({ slot: 'Lunch', day: 8 })] }).errors).toHaveLength(1);
    expect(validateMealPlan({ ...ok, items: [item({ slot: 'Lunch', week: 2 })] }).errors).toHaveLength(1);
    expect(validateMealPlan({ ...ok, items: [item({ slot: 'Lunch', kcal: -1 })] }).errors).toHaveLength(1);
    expect(validateMealPlan({ ...ok, items: [item({ slot: 'Elevenses' as MealPlanSlot })] }).errors).toHaveLength(1);
    const many = Array.from({ length: 41 }, (_, i) => item({ slot: 'Snack', position: i % 10 }));
    expect(validateMealPlan({ ...ok, items: many }).errors).toHaveLength(1);
    const four = Array.from({ length: 4 }, (_, i) => item({ slot: 'Lunch', position: i, altGroup: 1 }));
    expect(validateMealPlan({ ...ok, items: four }).errors).toHaveLength(1);
    const big = Array.from({ length: 401 }, (_, i) => item({ slot: 'Snack', day: (i % 7) + 1, week: 1, position: i % 10 }));
    expect(validateMealPlan({ ...ok, items: big }).errors.length).toBeGreaterThan(0);
  });
  it('below minimum and off-target only warn, never block', () => {
    const low = { ...ok, items: [item({ slot: 'Lunch', kcal: 1200 })] };
    const r = validateMealPlan(low, { dayTargets: { 1: t }, minKcal: 1500 });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(2);
    expect(r.warnings[0]).toContain('Below minimum');
    expect(r.warnings[1]).toContain('40% under');
  });
  it('empty days are free: no warnings', () => {
    expect(validateMealPlan({ ...ok, items: [] }, { dayTargets: { 1: t }, minKcal: 1500 })).toEqual({ errors: [], warnings: [] });
  });
});

describe('plannedVsEaten', () => {
  const b = item({ slot: 'Breakfast', id: 'b1', kcal: 400 });
  const l = item({ slot: 'Lunch', id: 'l1', kcal: 600 });
  const d = item({ slot: 'Dinner', id: 'd1', kcal: 700 });
  const alt = item({ slot: 'Dinner', id: 'd2', kcal: 650, day: 2 });
  const v = mk([b, l, d, alt]);
  const day = planDay(v, asg, [], '2026-12-14');
  const ids = new Set(v.items.map((i) => i.id));
  const meal = (h: number, o: Record<string, unknown> = {}) => ({
    eatenAt: `2026-12-14T${String(h).padStart(2, '0')}:00:00Z`, kcal: 500, protein: 30, carbs: 50, fat: 15, ...o,
  });
  const run = (meals: ReturnType<typeof meal>[]) => plannedVsEaten(day, meals, ids, 'UTC');
  it('states per slot', () => {
    const r = run([meal(8, { planItemId: 'b1' }), meal(12, { planItemId: 'd2' }), meal(19, {})]);
    expect(r.slots.map((s) => s.state)).toEqual(['as_planned', 'swapped', 'other', 'free']);
  });
  it('not logged, free, and the day eaten is null not zero', () => {
    const r = run([]);
    expect(r.slots.map((s) => s.state)).toEqual(['not_logged', 'not_logged', 'not_logged', 'free']);
    expect(r.eaten).toBeNull();
    expect(r.planned).toEqual({ kcal: 1700, protein: 60, carbs: 150, fat: 30 });
  });
  it('as planned wins over other meals in the slot; free slot still reports eaten', () => {
    const r = run([meal(8, {}), meal(9, { planItemId: 'b1' }), meal(16, { kcal: 200 })]);
    expect(r.slots[0]!.state).toBe('as_planned');
    expect(r.slots[0]!.eaten!.kcal).toBe(1000);
    expect(r.slots[3]).toMatchObject({ state: 'free', planned: null, eaten: { kcal: 200 } });
    expect(r.eaten!.kcal).toBe(1200);
  });
  it('a planItemId from another plan counts as something else', () => {
    expect(run([meal(8, { planItemId: 'zzz' })]).slots[0]!.state).toBe('other');
  });
  it('uses the viewer time zone for the slot', () => {
    const r = plannedVsEaten(day, [meal(23, { planItemId: 'b1' })], ids, 'Asia/Kolkata');
    expect(r.slots[0]!.state).toBe('as_planned'); // 23:00Z = 04:30 IST, Breakfast
  });
  it('adherence counts planned slots only', () => {
    const r1 = run([meal(8, { planItemId: 'b1' }), meal(12, { planItemId: 'd2' }), meal(19, {})]);
    const r2 = run([]);
    const a = planAdherence([r1, r2]);
    expect(a).toMatchObject({ plannedSlots: 6, asPlanned: 1, swapped: 1, other: 1, notLogged: 3 });
    expect(a.asPlannedShare).toBeCloseTo(1 / 6);
    expect(a.followedShare).toBeCloseTo(2 / 6);
    expect(planAdherence([])).toMatchObject({ plannedSlots: 0, followedShare: null, asPlannedShare: null });
    expect(planAdherence([plannedVsEaten(planDay(v, asg, [], '2026-12-16'), [], ids)]).plannedSlots).toBe(0);
  });
});

describe('recipe-book picks', () => {
  const budget = { kcal: 600, protein: 40, carbs: 60, fat: 20 };
  const r = (kcal: number, protein: number, carbs: number, fat: number) => ({ kcal, protein, carbs, fat });
  it('per meal: each of kcal, P, C, F within 10%', () => {
    expect(pickFit(budget, [r(590, 41, 58, 21)]).allFit).toBe(true);
    const f = pickFit(budget, [r(590, 30, 58, 21)]);
    expect(f.allFit).toBe(false);
    expect(f.protein).toEqual({ kind: 'under', pct: 25 });
    expect(f.kcal.kind).toBe('fits');
  });
  it('sums several picks; no picks is free', () => {
    expect(pickFit(budget, [r(300, 20, 30, 10), r(300, 20, 30, 10)]).allFit).toBe(true);
    expect(pickFit(budget, []).kcal).toEqual({ kind: 'free' });
  });
  it('per day: fixed items plus picks against the day target', () => {
    const day = r(2000, 130, 220, 65);
    expect(dayPickFit(day, [r(1400, 90, 160, 45)], [r(600, 40, 60, 20)]).allFit).toBe(true);
    expect(dayPickFit(day, [r(1400, 90, 160, 45)], [r(300, 40, 60, 20)]).kcal).toEqual({ kind: 'under', pct: 15 });
    expect(macroFit(null, day).allFit).toBe(false);
  });
  it('closer recipe hint', () => {
    const picks = [r(300, 20, 30, 10)];
    const far = r(900, 5, 5, 5);
    const near = r(300, 20, 30, 10);
    expect(closerRecipe(budget, picks, [far, near])).toBe(near);
    expect(closerRecipe(budget, picks, [far])).toBeNull();
    expect(closerRecipe(budget, [r(600, 40, 60, 20)], [near])).toBeNull();
  });
});

describe('wording and helpers', () => {
  it('no banned or unsafe words in any plan text', () => {
    const texts = [...Object.values(MEAL_PLAN_TEXT), ...Object.values(SLOT_STATE_LABELS),
      fitChip({ kind: 'fits' }).label, fitChip({ kind: 'under', pct: 15 }).label, fitChip({ kind: 'over', pct: 15 }).label, fitChip({ kind: 'free' }).label];
    const bad = [...BANNED_WORDS, 'missed', 'off plan', 'failed', 'cheat'];
    for (const t of texts) for (const w of bad) expect(` ${t.toLowerCase()} `).not.toMatch(new RegExp(`[^a-z]${w}[^a-z]`));
  });
  it('next planned line', () => {
    const v = mk([item({ slot: 'Lunch', name: 'Chicken rice bowl' }), item({ slot: 'Dinner', name: 'Dal' })]);
    const d = planDay(v, asg, [], '2026-12-14');
    expect(nextPlannedLine(d, new Set())).toBe('Next: Lunch, Chicken rice bowl');
    expect(nextPlannedLine(d, new Set<MealPlanSlot>(['Lunch']))).toBe('Next: Dinner, Dal');
    expect(nextPlannedLine(d, new Set<MealPlanSlot>(['Lunch', 'Dinner']))).toBeNull();
  });
  it('week dates are Monday-first', () => {
    expect(planWeekDates('2026-12-17')).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  });
});

describe('swapCompareChip', () => {
  it('says "About the same" within 50 kcal, else the rounded difference', () => {
    expect(swapCompareChip(500, 520)).toBe('About the same');
    expect(swapCompareChip(500, 460)).toBe('About the same');
    expect(swapCompareChip(500, 560)).toBe('+60 kcal');
    expect(swapCompareChip(500, 563)).toBe('+60 kcal');
    expect(swapCompareChip(500, 410)).toBe('-90 kcal');
  });
});

describe('cookOnceNote', () => {
  const mk = (date: string, slot: MealPlanSlot, name: string, kcal = 520): PlanDay => ({
    date, inPlan: true, cycleWeek: 1, free: false, slots: [{ slot, items: [item({ slot, name, kcal })] }],
  });
  const days = [mk('2026-12-21', 'Lunch', 'Chicken rice bowl'), mk('2026-12-22', 'Lunch', 'Chicken rice bowl'), mk('2026-12-23', 'Dinner', 'Salmon tray bake')];
  it('names the other days the same meal appears', () => {
    expect(cookOnceNote(days, '2026-12-21', 'Lunch', days[0]!.slots[0]!.items[0]!)).toBe('Cook once · also Tue lunch');
  });
  it('is null for a meal that appears once', () => {
    expect(cookOnceNote(days, '2026-12-23', 'Dinner', days[2]!.slots[0]!.items[0]!)).toBeNull();
  });
  it('lists at most two and counts the rest', () => {
    const many = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((d) => mk(d, 'Lunch', 'Soup', 300));
    expect(cookOnceNote(many, '2026-12-21', 'Lunch', many[0]!.slots[0]!.items[0]!)).toBe('Cook once · also Tue lunch, Wed lunch and 2 more');
  });
  it('ignores the same name with different calories (a different recipe)', () => {
    const d = [mk('2026-12-21', 'Lunch', 'Soup', 300), mk('2026-12-22', 'Lunch', 'Soup', 450)];
    expect(cookOnceNote(d, '2026-12-21', 'Lunch', d[0]!.slots[0]!.items[0]!)).toBeNull();
  });
});
