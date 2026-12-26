import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mealSearchItems, type HistoryMeal, type LoggedAmount, type LoggedItem, type MealSearchItem } from '@caltracker/shared';

const store = new Map<string, string>();
const rpc = vi.fn();
let signedIn = true;
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: (k: string) => Promise.resolve(store.get(k) ?? null), setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)) } }));
vi.mock('./supabase', () => ({ supabase: { rpc } }));
vi.mock('./me', () => ({ isSignedInAs: () => signedIn }));
const { fetchLoggedAmounts, mealSizesKey, mealsToAsk, readKeptAmounts, sizesOfMeals } = await import('./meal-sizes');
const { loggedMeals, savedMealRows } = await import('./log-meal-logic');

const food = (mealId: string, quantity: number, over: Partial<LoggedItem> = {}): LoggedItem => ({ id: `${mealId}-${quantity}`, versionId: 'v', mealId, position: 0, foodId: 'milk', name: 'Milk', servingLabel: 'g', quantity, kcal: quantity, protein: 1, carbs: 1, fat: 1, eatenOn: '2026-12-20', eatenAt: '2026-12-20T08:00:00Z', ...over });
const saved = (id: string, calories: number) => ({ id, macros: { calories, protein: 1, carbs: 1, fat: 1 } }) as HistoryMeal;
const answer = [{ meal_ids: ['m1'], first_at: '2026-01-05T08:00:00+00:00', items: [{ food: 'milk', unit: 'g', quantity: 200 }] }];

beforeEach(() => {
  store.clear();
  rpc.mockReset();
  signedIn = true;
});

describe('meal sizes', () => {
  it('asks about the newest meal of each row and the logged meals of 28 days, newest first, at most 200', () => {
    const own = (id: string, at: string, source: 'own' | 'coach' = 'own') => ({ source, lastMealId: id, lastEatenAt: at }) as MealSearchItem;
    const items = [own('old', '2026-10-10T08:00:00Z'), own('new', '2026-12-23T08:00:00Z'), own('coach', '2026-12-23T08:00:00Z', 'coach')];
    expect(mealsToAsk(items, [food('m1', 1), food('m1', 2), food('late', 1, { eatenOn: '2026-11-01' })], '2026-12-24')).toEqual(['new', 'm1', 'old']);
    expect(mealsToAsk(Array.from({ length: 300 }, (_, i) => own(`m${i}`, '2026-12-23T08:00:00Z')), null, '2026-12-24')).toHaveLength(200);
  });
  it('a meal the phone holds only in part is not compared by its foods', () => {
    const sizes = sizesOfMeals(null, [food('m1', 200), food('m2', 400)], [saved('m1', 200), saved('m2', 900)]);
    expect([...sizes.keys()]).toEqual(['m1']);
  });
  it('keeps the answer for no signal, and reads it back', async () => {
    rpc.mockResolvedValueOnce({ data: answer, error: null });
    expect(await fetchLoggedAmounts('u', 'w', ['m1'])).toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith('first_meal_amounts', { p_meal_ids: ['m1'] });
    const kept = await readKeptAmounts('u', 'w');
    expect(sizesOfMeals(kept, [food('new', 400)], [saved('new', 400)]).get('new')?.servings).toBe(2);
    expect(await readKeptAmounts('u', 'other')).toBeNull();
  });
  it('no answer is null and leaves the kept one', async () => {
    store.set(mealSizesKey('u', 'w'), JSON.stringify(answer));
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
    expect(await fetchLoggedAmounts('u', 'w', ['m1'])).toBeNull();
    rpc.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchLoggedAmounts('u', 'w', ['m1'])).toBeNull();
    expect(await readKeptAmounts('u', 'w')).toHaveLength(1);
  });
  it('keeps nothing once this person signed out', async () => {
    signedIn = false;
    rpc.mockResolvedValueOnce({ data: answer, error: null });
    await fetchLoggedAmounts('u', 'w', ['m1']);
    expect(store.size).toBe(0);
  });
});

describe('right after a merged meal is added at another size', () => {
  const today = '2026-12-24';
  const f = (mealId: string, day: string, position: number, quantity: number) => food(mealId, quantity, { id: `${mealId}${position}`, position, foodId: `f${position}`, name: position ? 'Milk' : 'Rice', eatenOn: day, eatenAt: `${day}T13:00:00Z`, mealType: 'lunch' });
  const meal = (id: string, day: string, calories: number) => ({ id, name: null, eatenAt: `${day}T13:00:00Z`, eatenOn: day, mealType: 'lunch', macros: { calories, protein: 0, carbs: 0, fat: 0 }, coachMealId: null }) as unknown as HistoryMeal;
  it('stays one row under its foods, known by its old key too, once the logged foods are read', () => {
    const answered: LoggedAmount[] = [{ mealIds: ['m1'], firstAt: '2026-12-20T13:00:00Z', items: [{ food: 'f0', unit: 'g', quantity: 100 }, { food: 'f1', unit: 'g', quantity: 200 }] }];
    const rows = (history: HistoryMeal[], logged: LoggedItem[]) => savedMealRows(loggedMeals(mealSearchItems(history, [], today), '', undefined, sizesOfMeals(answered, logged, history)), logged);
    const [before, foods] = [[meal('m1', '2026-12-20', 300)], [f('m1', '2026-12-20', 0, 100), f('m1', '2026-12-20', 1, 200)]];
    const old = rows(before, foods)[0].item.key;
    const after = rows([...before, meal('m2', today, 600)], [...foods, f('m2', today, 0, 200), f('m2', today, 1, 400)]);
    expect(after).toMatchObject([{ title: 'Rice, Milk', item: { lastMealId: 'm2', servings: 2 } }]);
    expect(after[0].item.key).not.toBe(old);
    expect(after[0].item.keys).toContain(old);
  });
});
