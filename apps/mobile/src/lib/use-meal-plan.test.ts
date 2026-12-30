import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real useMealPlan, rendered with the fake hook runtime: a failed save's error must not go stale (PR 714 review).
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const made = vi.hoisted(() => ({ n: 0 }));
const { tapHaptic } = vi.hoisted(() => ({ tapHaptic: vi.fn() }));
vi.mock('./log-notifications', () => ({ tapHaptic }));
vi.mock('expo-crypto', () => ({ randomUUID: () => `meal-${++made.n}` }));
vi.mock('./use-focus-effect', async () => {
  const { hooks } = await import('./fake-hooks');
  // Focused the whole test: re-runs when the callback changes, as React Navigation does.
  return { useFocusEffect: (cb: () => void) => hooks.useEffect(cb, [cb]) };
});
const { FoodCallError } = vi.hoisted(() => ({
  FoodCallError: class FoodCallError extends Error {
    constructor(
      readonly code: string | null,
      readonly offline: boolean,
      readonly noSignal: boolean = offline,
    ) {
      super('x');
    }
  },
}));
vi.mock('./food-items-api', () => ({ FoodCallError }));
const api = vi.hoisted(() => ({
  fetchPlanData: vi.fn(),
  fetchEatenRows: vi.fn(),
  swapPlannedItem: vi.fn(),
  logPlannedItem: vi.fn(),
  clearPlanChoice: vi.fn(),
  fetchRecipeBook: vi.fn(),
}));
vi.mock('./meal-plan-api', () => api);
vi.mock('./meal-plan-logic', () => ({
  dayView: () => null,
  logBlockReason: () => null,
  planErrorText: (code: string | null, noSignal: boolean) => (noSignal ? 'No signal.' : `Failed ${code ?? ''}`),
}));
vi.mock('./session', () => ({ useSession: () => ({ session: { user: { id: 'u1' } }, workspace: { workspaceId: 'w1' } }) }));
const gone = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock('./use-food', () => ({
  useFood: () => ({ loadDay: vi.fn(() => Promise.resolve()), withoutDeleted: (meals: { id: string }[]) => meals.filter((m) => !gone.ids.includes(m.id)) }),
}));

const { mount, unmount } = await import('./fake-hooks');
const { useMealPlan } = await import('./use-meal-plan');
type State = ReturnType<typeof useMealPlan>;

const PLAN = { assignment: { id: 'a1' }, choices: [] };
const flush = () => new Promise((r) => setTimeout(r, 0));
let day = '2026-12-16';

async function failedSwap() {
  const view = mount(() => useMealPlan(day));
  await flush();
  api.swapPlannedItem.mockRejectedValueOnce(new FoodCallError(null, true));
  await (view.result() as State).swap('Lunch', 'i1');
  await flush();
  expect((view.result() as State).error).toBe('No signal.');
  return view;
}

beforeEach(() => {
  day = '2026-12-16';
  made.n = 0;
  gone.ids = [];
  Object.values(api).forEach((f) => f.mockReset());
  api.fetchPlanData.mockResolvedValue(PLAN);
  api.fetchEatenRows.mockResolvedValue([]);
  api.fetchRecipeBook.mockResolvedValue([]);
});
afterEach(() => unmount());

describe('useMealPlan error (PR 714 review)', () => {
  it('a failed swap shows its error', async () => {
    await failedSwap();
  });

  it('clears when the day changes', async () => {
    const view = await failedSwap();
    day = '2026-12-17';
    view.rerender();
    expect((view.result() as State).error).toBeNull();
  });

  it('clears when the plan reloads (pull to refresh, coming back to the screen)', async () => {
    const view = await failedSwap();
    let finish: () => void = () => undefined;
    api.fetchPlanData.mockReturnValueOnce(new Promise((r) => (finish = () => r(PLAN))));
    const reloading = (view.result() as State).reload();
    expect((view.result() as State).error).toBeNull();
    finish();
    await reloading;
  });
});

describe('false "No signal" (Luis rule): only a request that never reached the server says it', () => {
  it('a read that failed unsure (timeout, held read) shows failed, not offline', async () => {
    api.fetchPlanData.mockReset();
    api.fetchPlanData.mockRejectedValue(new FoodCallError(null, true, false));
    const view = mount(() => useMealPlan(day));
    await flush();
    expect((view.result() as State).status).toBe('failed');
  });
  it('a read with no signal at all still shows offline', async () => {
    api.fetchPlanData.mockReset();
    api.fetchPlanData.mockRejectedValue(new FoodCallError(null, true));
    const view = mount(() => useMealPlan(day));
    await flush();
    expect((view.result() as State).status).toBe('offline');
  });
  it('a save that failed unsure shows the save error, not No signal', async () => {
    const view = mount(() => useMealPlan(day));
    await flush();
    api.swapPlannedItem.mockRejectedValueOnce(new FoodCallError(null, true, false));
    await (view.result() as State).swap('Lunch', 'i1');
    await flush();
    expect((view.result() as State).error).toBe('Failed ');
  });
});

describe('a meal deleted on the phone', () => {
  it("leaves Today's plan at once, before the next read", async () => {
    api.fetchEatenRows.mockResolvedValue([{ id: 'm1' }, { id: 'm2' }]);
    gone.ids = [];
    const view = mount(() => useMealPlan(day));
    await flush();
    expect((view.result() as State).eaten.map((m) => m.id)).toEqual(['m1', 'm2']);
    gone.ids = ['m1'];
    view.rerender();
    expect((view.result() as State).eaten.map((m) => m.id)).toEqual(['m2']);
    expect(api.fetchEatenRows).toHaveBeenCalledTimes(1);
  });
  it('"Log this" that failed on one day never shares its meal with the same item on another day', async () => {
    const view = mount(() => useMealPlan(day));
    await flush();
    const logOn = async (d: string) => {
      day = d;
      view.rerender();
      await flush();
      await (view.result() as State).log('Lunch', 'i1');
      await flush();
      return api.logPlannedItem.mock.lastCall?.[0] as { mealId: string; day: string };
    };
    api.logPlannedItem.mockRejectedValueOnce(new FoodCallError(null, true)).mockResolvedValue(undefined);
    expect(await logOn('2026-12-16')).toMatchObject({ mealId: 'meal-1', day: '2026-12-16' });
    expect(await logOn('2026-12-17')).toMatchObject({ mealId: 'meal-2', day: '2026-12-17' });
    expect(await logOn('2026-12-16')).toMatchObject({ mealId: 'meal-1', day: '2026-12-16' });
    // Another plan with the same slot and item is another meal too.
    api.logPlannedItem.mockRejectedValueOnce(new FoodCallError(null, true));
    expect(await logOn('2026-12-17')).toMatchObject({ mealId: 'meal-3' });
    api.fetchPlanData.mockResolvedValue({ ...PLAN, assignment: { id: 'a2' } });
    await (view.result() as State).reload();
    await flush();
    expect(await logOn('2026-12-17')).toMatchObject({ mealId: 'meal-4' });
  });
  it('"Log this" again after a failed try keeps the meal id, but takes a new one once that meal was deleted', async () => {
    const view = mount(() => useMealPlan(day));
    await flush();
    const log = async () => {
      await (view.result() as State).log('Lunch', 'i1');
      await flush();
    };
    const lastId = () => (api.logPlannedItem.mock.lastCall?.[0] as { mealId: string }).mealId;
    api.logPlannedItem.mockRejectedValue(new FoodCallError(null, true));
    await log();
    expect(lastId()).toBe('meal-1');
    await log();
    expect(lastId()).toBe('meal-1');
    gone.ids = ['meal-1']; // the save had landed, and the person deleted that meal
    view.rerender();
    await log();
    expect(lastId()).toBe('meal-2');
    await log();
    expect(lastId()).toBe('meal-2');
  });
});

describe('the light touch buzz on Log this', () => {
  it('buzzes once when the meal is logged; not when it failed, and not for a swap', async () => {
    tapHaptic.mockClear();
    const view = mount(() => useMealPlan(day));
    await flush();
    api.logPlannedItem.mockRejectedValueOnce(new FoodCallError(null, true));
    await (view.result() as State).log('Lunch', 'i1');
    await flush();
    api.swapPlannedItem.mockResolvedValueOnce(undefined);
    await (view.result() as State).swap('Lunch', 'i1');
    await flush();
    expect(tapHaptic).not.toHaveBeenCalled();
    api.logPlannedItem.mockResolvedValueOnce(undefined);
    await (view.result() as State).log('Lunch', 'i1');
    expect(tapHaptic).toHaveBeenCalledTimes(1);
  });
});
