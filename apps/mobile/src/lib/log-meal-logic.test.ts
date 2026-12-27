import { describe, expect, it } from 'vitest';
import { dailyTotals, hiddenFrom, hiddenIn, hiddenKey, laterOf, mealSearchItems, type HistoryMeal, type LoggedItem, type MealSearchItem } from '@caltracker/shared';
import { CREATE_ENTRIES, FOOD_SORTS, savedFoodsEmptyTitle, LOG_CHIPS, assignedMeals, chipTapped, foodUses, lastLoggedByFood, kcalLabel, loggedMeals, mealSlot, recipeRowMeta, removedMessage, savedFoodRows, SAVED_KINDS, mealsOnce, savedMealRows, savedRecipes, searchTyped, sheetDays, sortSavedFoods, type FoodSortFacts } from './log-meal-logic';
import { historyWithOps, logAgainOp, pickWhen, queuedInRow, whenFor, whenLabel } from './food-logic';
import type { RecipeItem } from './recipes-logic';

const item = (over: Partial<MealSearchItem> & { name: string }): MealSearchItem => ({
  key: over.key ?? over.name,
  source: 'own',
  macros: { calories: 300, protein: 20, carbs: 30, fat: 10 },
  coachMealId: null,
  count: 1,
  lastEatenAt: null,
  lastEatenOn: null,
  ...over,
});
const recipe = (name: string, kcal: number): RecipeItem => ({
  id: name,
  name,
  ownerRole: 'coach',
  ownerId: null,
  versionId: 'v',
  yieldServings: 1,
  gramsPerServing: 100,
  perServing: { kcal, protein: 1, carbs: 1, fat: 1, fiber: 0 },
  howTo: '',
  howToMarks: [],
  notes: null,
  description: null,
  cookedWeightG: null,
  categories: [],
  prepMinutes: null,
  cookMinutes: null,
  photo: null,
  updatedAt: '2026-12-01T00:00:00Z',
  sharedAt: null,
});

describe('log meal tabs data', () => {
  it('Assigned is only the coach meals', () => {
    const list = [item({ name: 'Mine' }), item({ name: 'Oats', source: 'coach', coachMealId: 'c1' })];
    expect(assignedMeals(list).map((i) => i.name)).toEqual(['Oats']);
  });

  it('Logged meals: own meals only, newest first', () => {
    const list = [
      item({ name: 'Old', lastEatenAt: '2026-12-01T12:00:00Z' }),
      item({ name: 'New', lastEatenAt: '2026-12-10T12:00:00Z' }),
      item({ name: 'Coach', source: 'coach' }),
    ];
    expect(loggedMeals(list, '').map((i) => i.name)).toEqual(['New', 'Old']);
  });

  it('Logged meals narrow by the typed name and never include coach meals', () => {
    const list = [item({ name: 'Protein shake' }), item({ name: 'Paneer wrap' }), item({ name: 'Protein bar', source: 'coach' })];
    expect(loggedMeals(list, 'shake').map((i) => i.name)).toEqual(['Protein shake']);
  });

  it('a row shows kcal, not a date; a meal without calories shows none', () => {
    expect(kcalLabel(item({ name: 'A', macros: { calories: 319.6, protein: null, carbs: null, fat: null }, lastEatenOn: '2026-12-10' }))).toBe('320 kcal');
    expect(kcalLabel(item({ name: 'B', macros: { calories: null, protein: 5, carbs: null, fat: null } }))).toBeNull();
  });

  it('the meal word comes from the time last eaten; none when never eaten', () => {
    expect(mealSlot(item({ name: 'A' }))).toBeNull();
    expect(mealSlot(item({ name: 'B', lastEatenAt: 'not a date' }))).toBeNull();
    expect(mealSlot(item({ name: 'C', lastEatenAt: new Date(2026, 11, 10, 8, 0).toISOString() }))).toBe('Breakfast');
    expect(mealSlot(item({ name: 'E', lastEatenAt: new Date(2026, 11, 10, 10, 45).toISOString() }))).toBe('Breakfast');
    expect(mealSlot(item({ name: 'F', lastEatenAt: new Date(2026, 11, 10, 11, 0).toISOString() }))).toBe('Lunch');
    expect(mealSlot(item({ name: 'D', lastEatenAt: new Date(2026, 11, 10, 19, 0).toISOString() }))).toBe('Dinner');
  });

  it('the stored meal type wins over the clock (a Lunch logged in another time zone)', () => {
    const at = new Date(2026, 11, 10, 7, 30).toISOString();
    expect(mealSlot(item({ name: 'G', lastEatenAt: at, lastMealType: 'lunch' }))).toBe('Lunch');
    expect(mealSlot(item({ name: 'H', lastEatenAt: at, lastMealType: null }))).toBe('Breakfast');
  });

  it('recipes narrow by name and read "kcal · 1 serving"', () => {
    const rs = [recipe('Chicken rice bowl', 520), recipe('Berry oat bowl', 380)];
    expect(savedRecipes(rs, 'berry').map((r) => r.name)).toEqual(['Berry oat bowl']);
    expect(savedRecipes(rs, '')).toHaveLength(2);
    expect(recipeRowMeta(rs[0])).toBe('520 kcal · 1 serving');
  });
});

describe('log meal title and sheet', () => {
  const today = '2026-12-19'; // a Saturday
  it('has the three chips and the three Create entries, Manual only through Create', () => {
    expect(LOG_CHIPS.map((c) => c.label)).toEqual(['Recent', 'Favorites', 'Assigned', 'Saved']);
    expect(LOG_CHIPS.map((c) => c.key)).not.toContain('manual');
    expect(CREATE_ENTRIES.map((c) => c.label)).toEqual(['Custom food', 'New meal', 'Type calories']);
  });
  it('offers today, yesterday and two earlier days', () => {
    expect(sheetDays(today)).toEqual([
      { day: '2026-12-19', top: 'Today', sub: 'Sat 19' },
      { day: '2026-12-18', top: 'Yesterday', sub: 'Fri 18' },
      { day: '2026-12-17', top: 'Thu', sub: '17' },
      { day: '2026-12-16', top: 'Wed', sub: '16' },
    ]);
  });
  it('keeps a day picked from the calendar visible in the fourth slot', () => {
    const days = sheetDays(today, '2026-12-14');
    expect(days.map((d) => d.day)).toEqual(['2026-12-19', '2026-12-18', '2026-12-17', '2026-12-14']);
    expect(days[3]).toEqual({ day: '2026-12-14', top: 'Mon', sub: '14' });
    expect(sheetDays(today, '2026-12-16').map((d) => d.day)).toContain('2026-12-16');
  });
  it('crosses a month and year end', () => {
    expect(sheetDays('2027-01-01').map((d) => d.day)).toEqual(['2027-01-01', '2026-12-31', '2026-12-30', '2026-12-29']);
  });
  it('titles the screen "Dinner · Yesterday" and does not change what a pick saves', () => {
    const now = new Date(2026, 11, 19, 10, 0);
    const lunchToday = whenFor('Lunch', today, now);
    const picked = pickWhen(lunchToday, { type: 'Dinner', day: '2026-12-18' }, now);
    expect(whenLabel(picked, today)).toBe('Dinner · Yesterday');
    expect(picked).toEqual(whenFor('Dinner', '2026-12-18', now));
    expect(whenLabel(pickWhen(picked, { day: '2026-12-17' }, now), today)).toBe('Dinner · Thu 17 Dec');
  });
});

describe('one search box for the chips', () => {
  it('Saved keeps its own text', () => {
    expect(searchTyped('saved', 'dal')).toEqual({ tab: 'saved', savedQuery: 'dal' });
  });
  it('typing on Assigned moves to Recent, where the search runs; clearing stays put', () => {
    expect(searchTyped('assigned', 'dal')).toEqual({ tab: 'search', query: 'dal' });
    expect(searchTyped('favorites', 'dal')).toEqual({ tab: 'search', query: 'dal' });
    expect(searchTyped('assigned', '  ')).toEqual({ tab: 'assigned', query: '  ' });
    expect(searchTyped('search', 'dal')).toEqual({ tab: 'search', query: 'dal' });
  });
  it('Assigned clears the search text; Recent and Saved keep it', () => {
    expect(chipTapped('assigned')).toEqual({ tab: 'assigned', clearQuery: true });
    expect(chipTapped('search')).toEqual({ tab: 'search', clearQuery: false });
    expect(chipTapped('saved')).toEqual({ tab: 'saved', clearQuery: false });
  });
});

describe('Saved › Logged meals rows (MJ, 19 Dec: food names, no empty meals)', () => {
  const at = '2026-12-18T13:05:00.000Z';
  const food = (mealId: string, name: string, position: number, eatenAt = at) =>
    ({ id: `${mealId}-${position}`, versionId: 'v', mealId, position, foodId: name, name, servingLabel: 'g', quantity: 100, kcal: 100, protein: 1, carbs: 1, fat: 1, eatenOn: '2026-12-18', eatenAt }) satisfies LoggedItem;

  it('an unnamed meal shows its foods, with the meal word and kcal underneath (not the word twice)', () => {
    const lunch = item({ name: 'Lunch', unnamed: true, lastEatenAt: at, lastMealId: 'm1', macros: { calories: 626, protein: 20, carbs: 70, fat: 30 } });
    const rows = savedMealRows([lunch], [food('m1', 'Venchi Chocolate', 2), food('m1', 'Paneer paratha', 0), food('m1', 'Mala kulfi', 1)]);
    expect(rows).toEqual([{ item: lunch, title: 'Paneer paratha, Mala kulfi, Venchi Chocolate', overline: null, meta: 'Lunch · 626 kcal' }]);
  });

  it('an unnamed meal with no foods (typed calories) keeps its meal word as the title', () => {
    const snack = item({ name: 'Snack', unnamed: true, lastEatenAt: at, macros: { calories: 200, protein: null, carbs: null, fat: null } });
    expect(savedMealRows([snack], [])[0]).toMatchObject({ title: 'Snack', overline: null, meta: '200 kcal' });
    expect(savedMealRows([snack], null)[0]).toMatchObject({ title: 'Snack', meta: '200 kcal' });
  });

  it('a named meal keeps its name, with the meal word above it', () => {
    const named = item({ name: 'Chicken rice bowl', lastEatenAt: at, lastMealId: 'm2', macros: { calories: 520, protein: 40, carbs: 50, fat: 12 } });
    expect(savedMealRows([named], [food('m2', 'Rice', 0)])[0]).toMatchObject({ title: 'Chicken rice bowl', overline: mealSlot(named), meta: '520 kcal' });
  });

  it('finds the foods by meal id, not by time: another meal at the same moment is not mixed in', () => {
    const lunch = item({ name: 'Lunch', unnamed: true, lastEatenAt: at, lastMealId: 'm1', macros: { calories: 300, protein: 1, carbs: 1, fat: 1 } });
    expect(savedMealRows([lunch], [food('m1', 'Poha', 0), food('other', 'Chai', 0)])[0].title).toBe('Poha');
  });

  it('hides empty meals (no foods and every number 0 or blank), keeps a 0 kcal meal with foods', () => {
    const zero = { calories: 0, protein: 0, carbs: null, fat: 0 };
    const empty = item({ name: 'Snack', unnamed: true, lastEatenAt: at, lastMealId: 'm3', macros: zero });
    const coffee = item({ name: 'Snack', key: 'coffee', unnamed: true, lastEatenAt: at, lastMealId: 'm4', macros: zero });
    const water = item({ name: 'Water', lastEatenAt: at, lastMealId: 'm5', macros: zero });
    const rows = savedMealRows([empty, coffee, water], [food('m4', 'Black coffee', 0), food('m5', 'Water', 0)]);
    expect(rows.map((r) => r.title)).toEqual(['Black coffee', 'Water']);
    // Foods not loaded: nothing is hidden for having none.
    expect(savedMealRows([empty], null)).toHaveLength(1);
  });
});

describe('savedFoodRows', () => {
  const f = (name: string, brand?: string) => ({ snapshot: { name, brand } });
  const scanned = [{ id: 'a', food: f('Protein bar', 'Barebells') }, { id: 'b', food: f('Yoghurt', 'Fage') }];
  const created = [{ id: 'b', food: f('Yoghurt', 'Fage') }, { id: 'c', food: f('Paneer tikka') }];
  it('lists scanned first, then created, one row per food', () => {
    expect(savedFoodRows(scanned, created, '', 'all').map((r) => [r.id, r.tag])).toEqual([['a', 'Scanned'], ['b', 'Scanned'], ['c', 'Created']]);
  });
  it('filters by tag and by name or brand', () => {
    expect(savedFoodRows(scanned, created, '', 'Created').map((r) => r.id)).toEqual(['c']);
    expect(savedFoodRows(scanned, created, 'fage', 'all').map((r) => r.id)).toEqual(['b']);
    expect(savedFoodRows(scanned, created, 'zzz', 'all')).toEqual([]);
  });
  it('has a Foods segment in Saved', () => {
    expect(SAVED_KINDS.map((k) => k.key)).toEqual(['meals', 'recipes', 'foods']);
  });
});

describe('Sort by on Saved > Foods', () => {
  const rows: Record<string, FoodSortFacts> = {
    old: { addedAt: '2026-12-01T10:00:00Z', uses: 5, kcal: 200, protein: 5 },
    mid: { addedAt: '2026-12-10T10:00:00Z', uses: 1, kcal: 31, protein: 25 },
    none: { addedAt: '2026-12-15T10:00:00Z', uses: 0, kcal: null, protein: null },
    fresh: { addedAt: '2026-12-20T10:00:00Z', uses: 1, kcal: 410, protein: 12 },
  };
  const order = (sort: Parameters<typeof sortSavedFoods>[1]) => sortSavedFoods(Object.keys(rows), sort, (k) => rows[k]);
  it('has the four choices as drawn, Recently added first and no A to Z', () => {
    expect(FOOD_SORTS.map((x) => x.label)).toEqual(['Recently added', 'Most used', 'Protein (high to low)', 'Calories (low to high)']);
  });
  it('orders by each choice; ties are newest first; foods without numbers go last', () => {
    expect(order('recent')).toEqual(['fresh', 'none', 'mid', 'old']);
    expect(order('most_used')).toEqual(['old', 'fresh', 'mid', 'none']);
    expect(order('protein')).toEqual(['mid', 'fresh', 'old', 'none']);
    expect(order('calories')).toEqual(['mid', 'old', 'fresh', 'none']);
  });
  it('counts a food twice in one meal once', () => {
    const i = (mealId: string, foodId: string) => ({ mealId, foodId }) as LoggedItem;
    expect([...foodUses([i('m1', 'a'), i('m1', 'a'), i('m2', 'a'), i('m2', 'b')])]).toEqual([['a', 2], ['b', 1]]);
  });
});

describe('Remove on Logged meals', () => {
  const meal = (id: string, name: string, calories: number, eatenOn = '2026-12-20'): HistoryMeal => ({ id, name, macros: { calories, protein: 10, carbs: 10, fat: 5 }, coachMealId: null, eatenAt: `${eatenOn}T12:00:00Z`, eatenOn }) as HistoryMeal;
  const history = [meal('1', 'Poha', 220), meal('2', 'Rusk', 315), meal('3', 'Poha', 220, '2026-12-18')];
  const today = '2026-12-24';
  const now = new Date('2026-12-24T09:00:00Z');
  it('takes the row out of the list and changes no logged meal and no day total', () => {
    const before = JSON.stringify(history);
    const totals = dailyTotals(history.map((m) => m.macros));
    const items = mealSearchItems(history, [], today);
    const poha = items.find((i) => i.name === 'Poha')!;
    const marks = [{ kind: 'logged_meal' as const, key: hiddenKey(poha.key), hiddenAt: hiddenFrom(now, poha.lastEatenAt) }];
    expect(loggedMeals(items, '', hiddenIn(marks, 'logged_meal')).map((i) => i.name)).toEqual(['Rusk']);
    expect(loggedMeals(items, 'poha', hiddenIn(marks, 'logged_meal'))).toEqual([]);
    expect(JSON.stringify(history)).toBe(before);
    expect(dailyTotals(history.map((m) => m.macros))).toEqual(totals);
    // Undo: no marker, the row is back in its place.
    expect(loggedMeals(items, '', hiddenIn([], 'logged_meal')).map((i) => i.name)).toEqual(loggedMeals(items, '').map((i) => i.name));
  });
  it.each([
    ['to an earlier time today', '2026-12-24', '2026-12-24T08:30:00Z'],
    ['to an earlier day', '2026-12-10', '2026-12-10T12:00:00Z'],
    ['in the same minute', '2026-12-24', '2026-12-24T09:00:00Z'],
  ])('a removed meal logged again %s with no signal is back at once, and stays once it is sent', (_, eatenOn, eatenAt) => {
    const poha = mealSearchItems(history, [], today).find((i) => i.name === 'Poha')!;
    const hidden = hiddenIn([{ kind: 'logged_meal', key: hiddenKey(poha.key), hiddenAt: hiddenFrom(now, poha.lastLoggedAt ?? null) }], 'logged_meal');
    const op = logAgainOp(poha, { opId: 'o', mealId: 'new', userId: 'u', workspaceId: 'w', now: '2026-12-24T09:00:30Z' }, eatenOn, new Date(eatenAt));
    const names = (h: HistoryMeal[]) => loggedMeals(mealSearchItems(h, [], today), '', hidden).map((i) => i.name).sort();
    expect(names(history)).toEqual(['Rusk']);
    expect(names(historyWithOps(history, [op]))).toEqual(['Poha', 'Rusk']);
    expect(names([...history, { ...historyWithOps([], [op])[0], loggedAt: '2026-12-24T11:00:00Z' }])).toEqual(['Poha', 'Rusk']);
  });
  it('editing an old meal with no signal does not count as logging it again', () => {
    const poha = { ...history[0], loggedAt: '2026-12-20T12:00:00Z' };
    const op = logAgainOp(mealSearchItems([poha], [], today)[0], { opId: 'o', mealId: '1', userId: 'u', workspaceId: 'w', now: '2026-12-24T09:30:00Z' }, '2026-12-20', new Date('2026-12-20T12:00:00Z'));
    expect(historyWithOps([poha], [op])[0].loggedAt).toBe('2026-12-20T12:00:00Z');
  });
  it('finds the meals of a row that still wait to be sent', () => {
    const items = mealSearchItems(history, [], today);
    const poha = items.find((i) => i.name === 'Poha')!;
    const rusk = items.find((i) => i.name === 'Rusk')!;
    const op = logAgainOp(poha, { opId: 'o', mealId: 'new', userId: 'u', workspaceId: 'w', now: '2026-12-24T09:00:30Z' }, today, now);
    expect(queuedInRow([op], poha.key, today)).toEqual(['new']);
    expect(queuedInRow([op], rusk.key, today)).toEqual([]);
  });
  it('a Saved food is back when it was logged again, not only scanned', () => {
    const i = (foodId: string, loggedAt: string) => ({ foodId, loggedAt, eatenAt: '2026-12-01T08:00:00Z' }) as LoggedItem;
    const at = lastLoggedByFood([i('bar', '2026-12-24T09:05:00Z'), i('bar', '2026-12-02T08:00:00Z'), i('oats', '2026-12-02T08:00:00Z')]);
    const hidden = hiddenIn(['bar', 'oats'].map((key) => ({ kind: 'saved_food' as const, key, hiddenAt: hiddenFrom(now, '2026-11-30T08:00:00Z') })), 'saved_food');
    const row = (id: string) => hidden(id, laterOf('2026-11-30T08:00:00Z', at.get(id)));
    expect([row('bar'), row('oats')]).toEqual([false, true]);
  });
  it('names the row in the Undo bar, a meal by its first food', () => {
    expect(removedMessage('Masala soya chop wrap')).toBe('Masala soya chop wrap removed from list');
    expect(removedMessage('Kadhi (no pakora), Steamed white rice')).toBe('Kadhi (no pakora) removed from list');
    expect(removedMessage('Isopure Low Carb Protein Powder Dutch Chocolate')).toBe('Isopure Low Carb Protein Powder Dutch C… removed from list');
  });
});

describe('Logged meals, each meal once', () => {
  const at = (day: number) => ({ lastEatenAt: `2026-12-${day}T08:00:00Z`, lastEatenOn: `2026-12-${day}`, lastLoggedAt: `2026-12-${day}T08:00:00Z` });
  const snack = item({ key: 'own:snack|400', name: 'Snack', unnamed: true, lastMealId: 'two', ...at(23) });
  const breakfast = item({ key: 'own:breakfast|200', name: 'Breakfast', unnamed: true, lastMealId: 'one', ...at(10) });
  const milky = item({ key: 'own:breakfast|300', name: 'Breakfast', unnamed: true, lastMealId: 'milky', ...at(22) });
  const typed = item({ key: 'own:cafe', name: 'Cafe', lastMealId: 'typed', ...at(21) });
  const row = (servings: number, r = 'cereal') => ({ row: r, servings });
  const sizes = new Map([['one', row(1)], ['two', row(2)], ['milky', row(1, 'milky')]]);
  const all = [breakfast, typed, milky, snack];
  it('both sizes are one row across Breakfast and Snack: the last one, at 2 servings', () => {
    expect(loggedMeals(all, '', undefined, sizes).map((m) => [m.name, m.lastMealId, m.servings])).toEqual([['Snack', 'two', 2], ['Breakfast', 'milky', 1], ['Cafe', 'typed', 1]]);
    expect(loggedMeals(all, '').map((m) => m.lastMealId)).toEqual(['two', 'milky', 'typed', 'one']);
  });
  it('Remove hides every size, and logging the other size later brings it back', () => {
    const shown = loggedMeals(all, '', undefined, sizes)[0];
    expect(shown.keys).toEqual([snack.key, breakfast.key]);
    const hidden = hiddenIn([{ kind: 'logged_meal', key: hiddenKey(shown.key), hiddenAt: hiddenFrom(new Date('2026-12-24T09:00:00Z'), shown.lastLoggedAt ?? null) }], 'logged_meal');
    expect(loggedMeals(all, '', hidden, sizes).map((m) => m.lastMealId)).toEqual(['milky', 'typed']);
    const again = { ...breakfast, lastLoggedAt: '2026-12-24T10:00:00Z' };
    expect(loggedMeals([again, snack], '', hidden, sizes)).toHaveLength(1);
  });
  it('two typed names for the same foods stay two rows; one name takes in the logs without a name', () => {
    const morning = item({ key: 'a', name: 'Morning bowl', lastMealId: 'one', ...at(10) });
    const gym = item({ key: 'b', name: 'Gym bowl', lastMealId: 'two', ...at(12) });
    const plain = item({ key: 'c', name: 'Snack', unnamed: true, lastMealId: 'three', ...at(20) });
    const s = new Map([...sizes, ['three', row(3)] as const]);
    expect(mealsOnce([morning, gym], s).map((m) => m.name)).toEqual(['Gym bowl', 'Morning bowl']);
    expect(mealsOnce([morning, gym, plain], s)).toHaveLength(3);
    expect(mealsOnce([morning, plain], s).map((m) => [m.name, m.unnamed, m.servings])).toEqual([['Morning bowl', false, 3]]);
  });
  it('leaves the lists it is given as they were', () => {
    const before = JSON.stringify(all);
    loggedMeals(all, '', undefined, sizes);
    expect(JSON.stringify(all)).toBe(before);
  });
});

describe('Saved > Foods with nothing to list: the heading names the chip', () => {
  it('All says "No foods yet" (not "scanned": the list holds created foods too)', () => {
    expect(savedFoodsEmptyTitle('', 'all')).toBe('No foods yet');
  });
  it('each chip names its own kind', () => {
    expect(savedFoodsEmptyTitle('', 'Scanned')).toBe('No scanned foods yet');
    expect(savedFoodsEmptyTitle('', 'Created')).toBe('No created foods yet');
  });
  it('a search that finds nothing says so under every chip', () => {
    expect(savedFoodsEmptyTitle(' oat ', 'all')).toBe('No foods match');
    expect(savedFoodsEmptyTitle('oat', 'Created')).toBe('No foods match');
    expect(savedFoodsEmptyTitle('   ', 'all')).toBe('No foods yet');
  });
});
