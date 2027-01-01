import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShoppingItemRow, ShoppingListRow } from './shopping-logic';

// The real useShoppingList, rendered with the fake hook runtime.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
vi.mock('./use-focus-effect', async () => {
  const { hooks } = await import('./fake-hooks');
  return { useFocusEffect: (cb: () => void) => hooks.useEffect(cb, [cb]) };
});
vi.mock('./food-items-api', () => ({ FoodCallError: class extends Error { constructor(public code: string | null, public offline: boolean, public noSignal = offline) { super('x'); } } }));
const api = vi.hoisted(() => ({ fetchWeekPlan: vi.fn(), fetchShoppingSources: vi.fn(), fetchMyLists: vi.fn(), ensurePlanList: vi.fn(), tickPlanLine: vi.fn(), updateItem: vi.fn(), createList: vi.fn(), fetchListRecipes: vi.fn(), fetchEntryRecipes: vi.fn(), setListRecipe: vi.fn(), removeListRecipe: vi.fn() }));
vi.mock('./shopping-api', () => api);
vi.mock('./meal-plan-api', () => ({ fetchRecipeBook: vi.fn(() => Promise.resolve([])) }));
vi.mock('./session', () => ({ useSession: () => ({ session: { user: { id: 'u1' } }, workspace: { workspaceId: 'w1' } }) }));

const { mount, unmount } = await import('./fake-hooks');
const { useShoppingList } = await import('./use-shopping-list');
const { useRecipeOnList, useShoppingCount } = await import('./use-shopping-count');
const { resetShoppingStore } = await import('./shopping-store');
const { FoodCallError } = await import('./food-items-api');
type State = ReturnType<typeof useShoppingList>;

const WEEK = '2027-01-04';
const tofu = (day: number) => ({ id: `i${day}`, week: 1, day, slot: 'Lunch', kind: 'food', name: 'Tofu', altGroup: null, position: 0, servingLabel: 'g', quantity: 1, recipeVersionId: null, shop: { grams: 100, recipeVersionId: null, coachMealId: null } });
const plan = { assignment: { id: 'a1', name: 'P', versionId: 'v', cycleWeeks: 1, startsOn: WEEK, endsOn: '2027-01-31' }, items: [1, 2, 3, 4, 5, 6, 7].map(tofu), overrides: [], choices: [] };
const list = (over: Partial<ShoppingListRow>): ShoppingListRow => ({ id: 'l', kind: 'own', name: null, week_start: null, created_at: 'x', ...over });

const flush = () => new Promise((r) => setTimeout(r, 0));
const open = async (): Promise<() => State> => {
  const view = mount(() => useShoppingList());
  for (let n = 0; n < 10; n++) await flush();
  return () => view.result() as State;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // A Tuesday: the Plan list is for this week.
  vi.setSystemTime(new Date(2027, 0, 5, 12));
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchWeekPlan.mockResolvedValue(plan);
  api.fetchShoppingSources.mockResolvedValue({ recipes: {}, coachMeals: {} });
  api.fetchMyLists.mockResolvedValue({ lists: [], items: [] });
  resetShoppingStore();
  api.fetchListRecipes.mockResolvedValue({ entries: [], book: [], versions: {} });
  api.tickPlanLine.mockImplementation((id: string, key: string, name: string, checked: boolean): Promise<ShoppingItemRow> => Promise.resolve({ id: 't', list_id: id, source: 'plan', name, amount: null, plan_key: key, checked, created_at: 'x' }));
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

describe('useShoppingList', () => {
  it('the whole week is on the Plan list', async () => {
    const s = await open();
    expect([s().status, s().selected, s().hasPlan]).toEqual(['ready', 'plan', true]);
    expect(s().rows.toBuy.map((r) => [r.name, r.amount, r.sub])).toEqual([['Tofu', '700 g', 'Tofu · 7 meals']]);
    expect(api.fetchMyLists).toHaveBeenCalledWith('u1', 'w1', WEEK);
  });
  it('a tick on the Plan list makes this week’s list and is saved on it', async () => {
    api.ensurePlanList.mockResolvedValue(list({ id: 'plan-list', kind: 'plan', week_start: WEEK }));
    const s = await open();
    await s().toggle(s().rows.toBuy[0]);
    expect(api.ensurePlanList).toHaveBeenCalledWith('u1', 'w1', WEEK);
    expect(api.tickPlanLine).toHaveBeenCalledWith('plan-list', 'g:tofu', 'Tofu', true);
    expect(s().rows.toBuy).toEqual([]);
    expect(s().rows.have.map((r) => r.name)).toEqual(['Tofu']);
  });
  it('saved ticks show on the list they were saved on', async () => {
    api.fetchMyLists.mockResolvedValue({
      lists: [list({ id: 'plan-list', kind: 'plan', week_start: WEEK }), list({ id: 'mine', name: 'My list' })],
      items: [{ id: 't', list_id: 'plan-list', source: 'plan', name: 'Tofu', amount: null, plan_key: 'g:tofu', checked: true, created_at: 'x' }],
    });
    const s = await open();
    expect(s().rows.have.map((r) => r.name)).toEqual(['Tofu']);
    s().select('mine');
    expect(s().rows.total).toBe(0);
  });
});

// A recipe of 2 servings: 200 g tofu and 100 g rice.
const BAKE = { book: [{ recipeId: 'r1', versionId: 'v1', name: 'Tofu bake' }], versions: { v1: { totalGrams: 300, yieldServings: 2, ingredients: [{ name: 'Tofu', grams: 200 }, { name: 'Rice', grams: 100 }] } } };
const entry = (listId: string, servings = 6) => ({ listId, recipeId: 'r1', servings });
const planList = list({ id: 'plan-list', kind: 'plan', week_start: WEEK });
const myList = list({ id: 'mine', name: 'My list' });
const tick = (id: string, listId: string, key: string): ShoppingItemRow => ({ id, list_id: listId, source: 'plan', name: key, amount: null, plan_key: key, checked: true, created_at: 'x' });
const amounts = (s: State) => s.rows.toBuy.map((r) => [r.name, r.amount, r.sub]);
const settle = async () => {
  for (let n = 0; n < 10; n++) await flush();
};

describe('recipes on a list', () => {
  beforeEach(() => {
    api.fetchEntryRecipes.mockResolvedValue(BAKE);
    api.setListRecipe.mockResolvedValue(undefined);
    api.removeListRecipe.mockResolvedValue(undefined);
    api.ensurePlanList.mockResolvedValue(planList);
    api.createList.mockResolvedValue(myList);
  });

  it('adds on top of the plan on the Plan list, and the sub-line shows both', async () => {
    api.fetchMyLists.mockResolvedValue({ lists: [planList], items: [] });
    api.fetchListRecipes.mockResolvedValue({ entries: [entry('plan-list')], ...BAKE });
    const s = await open();
    expect(amounts(s())).toEqual([
      ['Rice', '300 g', 'Tofu bake · 6 servings'],
      ['Tofu', '1.3 kg', 'Tofu, Tofu bake · 7 meals in your plan + 6 servings added'],
    ]);
    expect(s().rows.toBuy[0].added).toEqual([{ recipeId: 'r1', name: 'Tofu bake', servings: 6 }]);
    expect(api.fetchListRecipes).toHaveBeenCalledWith(['plan-list']);
  });

  it('without a plan: the recipe is still read, and the screen opens on My list', async () => {
    api.fetchWeekPlan.mockResolvedValue(null);
    api.fetchMyLists.mockResolvedValue({ lists: [myList], items: [] });
    api.fetchListRecipes.mockResolvedValue({ entries: [entry('mine', 2)], ...BAKE });
    const s = await open();
    expect([s().hasPlan, s().selected]).toEqual([false, 'mine']);
    expect(amounts(s())).toEqual([
      ['Rice', '100 g', 'Tofu bake · 2 servings'],
      ['Tofu', '200 g', 'Tofu bake · 2 servings'],
    ]);
    s().select('plan');
    expect(s().rows.total).toBe(0);
  });

  it('takes a whole recipe off the open list', async () => {
    api.fetchMyLists.mockResolvedValue({ lists: [planList], items: [] });
    api.fetchListRecipes.mockResolvedValue({ entries: [entry('plan-list')], ...BAKE });
    const s = await open();
    expect(await s().removeRecipe('r1')).toBe(true);
    expect(api.removeListRecipe).toHaveBeenCalledWith('plan-list', 'r1');
    expect(amounts(s())).toEqual([['Tofu', '700 g', 'Tofu · 7 meals']]);
  });

  it('keeps the recipe when taking it off fails', async () => {
    api.fetchMyLists.mockResolvedValue({ lists: [planList], items: [] });
    api.fetchListRecipes.mockResolvedValue({ entries: [entry('plan-list')], ...BAKE });
    api.removeListRecipe.mockRejectedValue(new FoodCallError(null, true));
    const s = await open();
    expect(await s().removeRecipe('r1')).toBe(false);
    expect(s().lastError()).toBe('No signal. Try again when you are back online.');
    expect(s().rows.total).toBe(2);
  });
});

type OnList = ReturnType<typeof useRecipeOnList>;
const onList = async (): Promise<() => OnList> => {
  const view = mount(() => useRecipeOnList('r1'));
  await settle();
  return () => view.result() as OnList;
};
const count = async (): Promise<number | null> => {
  const view = mount(() => useShoppingCount());
  await settle();
  return view.result() as number | null;
};

describe('useShoppingCount', () => {
  it('is nothing until the list is read', () => {
    api.fetchWeekPlan.mockReturnValue(new Promise(() => {}));
    expect(mount(() => useShoppingCount()).result()).toBeNull();
  });
  it('counts what is still to buy on the list: plan lines, recipe lines and own items', async () => {
    api.fetchMyLists.mockResolvedValue({
      lists: [planList],
      items: [tick('t1', 'plan-list', 'g:tofu'), { id: 'o1', list_id: 'plan-list', source: 'own', name: 'Milk', amount: null, plan_key: null, checked: false, created_at: 'x' }],
    });
    api.fetchListRecipes.mockResolvedValue({ entries: [entry('plan-list')], ...BAKE });
    expect(await count()).toBe(2);
  });
  it('shares one read with the screen and the other pages', async () => {
    await open();
    expect(await count()).toBe(1);
    expect(await count()).toBe(1);
    expect(api.fetchWeekPlan).toHaveBeenCalledTimes(1);
  });
  it('the button and the badge of one page make one first read between them', async () => {
    mount(() => [useShoppingCount(), useRecipeOnList('r1')]);
    await settle();
    expect(api.fetchWeekPlan).toHaveBeenCalledTimes(1);
  });
  it('reads again once the copy is old', async () => {
    await count();
    vi.setSystemTime(new Date(Date.now() + 6 * 60 * 1000));
    await count();
    expect(api.fetchWeekPlan).toHaveBeenCalledTimes(2);
  });
});

describe('useRecipeOnList', () => {
  beforeEach(() => {
    api.fetchEntryRecipes.mockResolvedValue(BAKE);
    api.setListRecipe.mockResolvedValue(undefined);
    api.ensurePlanList.mockResolvedValue(planList);
    api.createList.mockResolvedValue(myList);
  });

  it('with a plan: adds to this week’s Plan list and clears the ticks of the lines it changes', async () => {
    api.fetchMyLists.mockResolvedValue({ lists: [planList], items: [tick('t1', 'plan-list', 'g:tofu')] });
    const s = await onList();
    expect(s().savedServings).toBeNull();
    expect(await s().add(6)).toEqual({ ingredients: 2 });
    expect(api.setListRecipe).toHaveBeenCalledWith('plan-list', 'r1', 6, ['g:rice', 'g:tofu']);
    expect(s().savedServings).toBe(6);
    expect(await count()).toBe(2);
    expect(api.createList).not.toHaveBeenCalled();
  });
  it('makes this week’s Plan list on the first add', async () => {
    const s = await onList();
    await s().add(2);
    expect(api.ensurePlanList).toHaveBeenCalledWith('u1', 'w1', WEEK);
    expect(api.setListRecipe).toHaveBeenCalledWith('plan-list', 'r1', 2, ['g:rice', 'g:tofu']);
  });
  it('without a plan: makes “My list” once, then adds to it; adding again replaces', async () => {
    api.fetchWeekPlan.mockResolvedValue(null);
    const s = await onList();
    await s().add(2);
    await s().add(4);
    expect(api.createList).toHaveBeenCalledTimes(1);
    expect(api.createList).toHaveBeenCalledWith('u1', 'w1', 'My list');
    expect(api.setListRecipe).toHaveBeenLastCalledWith('mine', 'r1', 4, ['g:rice', 'g:tofu']);
    expect(s().savedServings).toBe(4);
    expect(await count()).toBe(2);
  });
  it('no signal: says so and saves nothing', async () => {
    api.fetchEntryRecipes.mockRejectedValue(new FoodCallError(null, true));
    const s = await onList();
    expect(await s().add(6)).toEqual({ error: 'No signal. Try again when you are back online.' });
    expect(api.setListRecipe).not.toHaveBeenCalled();
    expect(s().savedServings).toBeNull();
  });
  it('a recipe that can no longer be read is not added', async () => {
    api.fetchEntryRecipes.mockResolvedValue({ book: [], versions: {} });
    const s = await onList();
    expect(await s().add(6)).toEqual({ error: "Couldn't save that change. Please try again." });
    expect(api.setListRecipe).not.toHaveBeenCalled();
  });
  it('a full list says how many recipes it holds', async () => {
    api.setListRecipe.mockRejectedValue(new FoodCallError('54000', false));
    const s = await onList();
    expect(await s().add(6)).toEqual({ error: 'A list can hold up to 50 recipes. Remove one to add another.' });
  });
});
