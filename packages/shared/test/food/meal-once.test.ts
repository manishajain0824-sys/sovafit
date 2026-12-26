import { describe, expect, it } from 'vitest';
import { hiddenFrom, hiddenIn } from '../../src/food/hidden-items';
import { mealsYouLogged, type LoggedItem } from '../../src/food/recent-foods';
import { mealAmounts, mealSizes, readLoggedAmounts, servingsOf, type LoggedAmount, type MealAmount } from '../../src/food/meal-once';

const a = (food: string, quantity: number, unit = 'g'): MealAmount => ({ food, unit, quantity });
const logged = (ids: string[], firstAt: string, ...items: MealAmount[]): LoggedAmount => ({ mealIds: ids, firstAt: `2026-12-${firstAt}T08:00:00Z`, items });

describe('servingsOf', () => {
  it('is how many times the first amount', () => {
    const first = [a('cheerios', 1, 'pouch'), a('milk', 200)];
    expect(servingsOf(first, [a('milk', 400), a('cheerios', 2, 'pouch')])).toBe(2);
    expect(servingsOf(first, [a('cheerios', 0.5, 'pouch'), a('milk', 100)])).toBe(0.5);
    expect(servingsOf(first, first)).toBe(1);
  });
  it('is null for other proportions, foods or units', () => {
    const first = [a('cheerios', 1, 'pouch'), a('milk', 200)];
    expect(servingsOf(first, [a('cheerios', 1, 'pouch'), a('milk', 400)])).toBeNull();
    expect(servingsOf(first, [a('cheerios', 40), a('milk', 200)])).toBeNull();
    expect(servingsOf(first, [a('cheerios', 1, 'pouch')])).toBeNull();
    expect(servingsOf(first, [a('cheerios', 1, 'pouch'), a('oats', 200)])).toBeNull();
    expect(servingsOf([], [])).toBeNull();
  });
  it('allows for amounts kept with 2 decimals', () => {
    expect(servingsOf([a('oil', 0.25, 'tbsp'), a('rice', 100)], [a('oil', 0.13, 'tbsp'), a('rice', 50)])).toBe(0.5);
    expect(servingsOf([a('oil', 0.25, 'tbsp')], [a('oil', 0.13, 'tbsp')])).toBe(0.5);
    expect(servingsOf([a('x', 0.33, 'cup'), a('y', 1, 'cup')], [a('x', 1, 'cup'), a('y', 3, 'cup')])).toBe(3);
    expect(servingsOf([a('x', 0.13, 'cup'), a('y', 50)], [a('x', 0.25, 'cup'), a('y', 100)])).toBe(2);
  });
  it('does not stretch that to a real difference', () => {
    expect(servingsOf([a('x', 100), a('y', 200)], [a('x', 200), a('y', 401)])).toBeNull();
  });
  it('gives 2 decimals for an odd size', () => {
    expect(servingsOf([a('x', 40)], [a('x', 55)])).toBe(1.38);
    expect(servingsOf([a('x', 100)], [a('x', 101)])).toBe(1.01);
  });
  it('is null when the box could not hold the number', () => {
    expect(servingsOf([a('x', 1000)], [a('x', 1)])).toBeNull();
    expect(servingsOf([a('x', 0.01)], [a('x', 5000)])).toBeNull();
  });
});

describe('mealAmounts', () => {
  it('adds up a food that is in the meal twice, and ignores case and spaces in the unit', () => {
    const i = (foodId: string, servingLabel: string, quantity: number) => ({ foodId, servingLabel, quantity });
    expect(mealAmounts([i('b', 'Medium ', 1), i('a', 'g', 40), i('b', 'medium', 0.5)])).toEqual([a('a', 40), a('b', 1.5, 'medium')]);
  });
});

describe('mealSizes', () => {
  it('counts servings from the first log, over all time', () => {
    const sizes = mealSizes([logged(['m2'], '20', a('x', 400), a('y', 2)), logged([], '01', a('x', 200), a('y', 1)), logged(['m3'], '21', a('x', 100), a('y', 1))], []);
    expect(sizes.get('m2')).toMatchObject({ servings: 2 });
    expect(sizes.get('m3')).toMatchObject({ servings: 1 });
    expect(sizes.get('m3')?.row).not.toBe(sizes.get('m2')?.row);
  });
  it('puts every size of a meal in one row', () => {
    const sizes = mealSizes([logged(['m1'], '01', a('x', 200)), logged(['m2', 'm3'], '02', a('x', 400))], []);
    expect(new Set([...sizes.values()].map((s) => s.row)).size).toBe(1);
  });
  it('compares with the first log only, not with each other', () => {
    // 1.005 steps: b is within rounding of a, c of b, but c is not of a.
    const sizes = mealSizes([logged(['a'], '01', a('x', 1), a('y', 100)), logged(['b'], '02', a('x', 1.01), a('y', 100)), logged(['c'], '03', a('x', 1.02), a('y', 100))], []);
    expect(sizes.get('b')?.row).toBe(sizes.get('a')?.row);
    expect(sizes.get('c')?.row).not.toBe(sizes.get('a')?.row);
  });
  it('a meal the answer does not hold is measured against the first amounts it does hold', () => {
    const sizes = mealSizes([logged(['m1'], '01', a('x', 200))], [{ mealId: 'new', loggedAt: '2026-12-24T08:00:00Z', items: [a('x', 300)] }]);
    expect(sizes.get('new')).toEqual({ row: sizes.get('m1')?.row, servings: 1.5 });
  });
  it('with no answer the sizes share a row and read as 1', () => {
    const at = '2026-12-24T08:00:00Z';
    const sizes = mealSizes(null, [{ mealId: 'm1', loggedAt: at, items: [a('x', 200)] }, { mealId: 'm2', loggedAt: at, items: [a('x', 400)] }, { mealId: 'm3', loggedAt: at, items: [a('z', 1)] }]);
    expect(sizes.get('m1')).toEqual(sizes.get('m2'));
    expect(sizes.get('m1')?.servings).toBe(1);
    expect(sizes.get('m3')?.row).not.toBe(sizes.get('m1')?.row);
  });
  it('a meal edited since the kept answer goes by the foods it holds now', () => {
    const sizes = mealSizes([logged(['m1', 'm2'], '01', a('x', 200))], [{ mealId: 'm1', loggedAt: '2026-12-01T08:00:00Z', items: [a('x', 400)] }]);
    expect(sizes.get('m1')?.servings).toBe(2);
    expect(sizes.get('m2')?.servings).toBe(1);
  });
});

describe('the exact number of servings behind the rounded one', () => {
  it('is given when 2 decimals are not enough to get back to the first log', () => {
    const size = (first: number, last: number) => mealSizes([logged(['one'], '01', a('x', first)), logged(['two'], '02', a('x', last))], []).get('two')!;
    expect(size(3, 1)).toMatchObject({ servings: 0.33, exact: 1 / 3 });
    expect(size(1000, 15)).toMatchObject({ servings: 0.02, exact: 0.015 });
    expect(size(200, 400)).not.toHaveProperty('exact');
  });
  it('reaches Meals you logged', () => {
    const item = (mealId: string, day: string, foodId: string, position: number, quantity: number): LoggedItem => ({ id: `${mealId}${position}`, versionId: 'v', mealId, position, foodId, name: foodId, servingLabel: 'g', quantity, kcal: 1, protein: 0, carbs: 0, fat: 0, eatenOn: day, eatenAt: `${day}T08:00:00Z` });
    const items = [item('one', '2026-12-20', 'x', 0, 3), item('one', '2026-12-20', 'y', 1, 300), item('two', '2026-12-23', 'x', 0, 1), item('two', '2026-12-23', 'y', 1, 100)];
    const sizes = mealSizes([logged(['one'], '20', a('x', 3), a('y', 300)), logged(['two'], '23', a('x', 1), a('y', 100))], []);
    expect(mealsYouLogged(items, '2026-12-24', { sizes })).toMatchObject([{ mealId: 'two', servings: 0.33, exact: 1 / 3, mealIds: ['two', 'one'] }]);
  });
});

describe('readLoggedAmounts', () => {
  it('reads the answer and drops what it cannot read', () => {
    const good = { meal_ids: ['m1'], first_at: '2026-12-01T08:00:00+00:00', items: [{ food: 'x', unit: 'g', quantity: 200 }] };
    expect(readLoggedAmounts([good, null, { ...good, first_at: 'soon' }, { ...good, items: [] }, { ...good, items: [{ food: 'x' }] }])).toEqual([
      { mealIds: ['m1'], firstAt: good.first_at, items: [a('x', 200)] },
    ]);
    expect(readLoggedAmounts('no')).toBeNull();
    expect(readLoggedAmounts([])).toEqual([]);
  });
});

describe('Meals you logged, each meal once', () => {
  const today = '2026-12-24';
  const cereal = (mealId: string, day: string, pouches: number, milk: number, loggedAt = `${day}T08:00:00Z`): LoggedItem[] =>
    [{ foodId: 'cheerios', servingLabel: 'pouch', quantity: pouches }, { foodId: 'milk', servingLabel: 'g', quantity: milk }].map((f, position) => ({
      id: `${mealId}${position}`, mealId, versionId: 'v', position, name: f.foodId, kcal: f.quantity, protein: 1, carbs: 1, fat: 1, eatenOn: day, eatenAt: `${day}T08:00:00Z`, loggedAt, ...f,
    }));
  const items = [...cereal('one', '2026-12-10', 1, 200), ...cereal('two', '2026-12-23', 2, 400), ...cereal('milky', '2026-12-22', 1, 300)];
  const sizesOf = (list: LoggedItem[]) => {
    const ids = [...new Set(list.map((i) => i.mealId))];
    return mealSizes(ids.map((id) => ({ mealIds: [id], firstAt: list.find((i) => i.mealId === id)!.loggedAt!, items: mealAmounts(list.filter((i) => i.mealId === id)) })), []);
  };
  it('one row for both sizes: the last one, in servings of the first; another proportion keeps its row', () => {
    expect(mealsYouLogged(items, today, { sizes: sizesOf(items) }).map((m) => [m.mealId, m.servings])).toEqual([['two', 2], ['milky', 1]]);
    expect(mealsYouLogged(items, today).map((m) => m.mealId)).toEqual(['two', 'milky', 'one']);
  });
  it('Remove hides every size; logging any size again brings the row back', () => {
    const sizes = sizesOf(items);
    const shown = mealsYouLogged(items, today, { sizes })[0]!;
    const hidden = hiddenIn([{ kind: 'past_meal', key: shown.hideKey, hiddenAt: hiddenFrom(new Date('2026-12-24T09:00:00Z'), shown.lastLoggedAt) }], 'past_meal');
    expect(mealsYouLogged(items, today, { sizes, hidden }).map((m) => m.mealId)).toEqual(['milky']);
    const again = [...items, ...cereal('half', '2026-12-24', 0.5, 100, '2026-12-24T10:00:00Z')];
    expect(mealsYouLogged(again, today, { sizes: sizesOf(again), hidden }).map((m) => [m.mealId, m.servings])).toEqual([['half', 0.5], ['milky', 1]]);
  });
  it('a size removed before the sizes shared a row hides them all, until one is logged later', () => {
    const one = mealsYouLogged(cereal('one', '2026-12-10', 1, 200), today)[0]!;
    const hidden = hiddenIn([{ kind: 'past_meal', key: one.hideKey, hiddenAt: '2026-12-23T20:00:00Z' }], 'past_meal');
    expect(mealsYouLogged(items, today, { sizes: sizesOf(items), hidden }).map((m) => m.mealId)).toEqual(['milky']);
  });
});
