import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { putAdded, withAddedFood, type AddedFood } from './added-food';
import { createDayTickets, dayAfterFailedLoad, type FoodDay } from './food-logic';
import type { MealRecord } from './food-queue';

const day = '2026-12-24' as IsoDate;
const at = '2026-12-24T17:30:00.000Z';
const food = { name: ' Mozzarella ', macros: { calories: 90, protein: 6.2, carbs: 1.1, fat: 7 } };
const fresh: AddedFood = { mealId: 'new', target: { workspaceId: 'ws', eatenAt: at, eatenOn: day }, food };
const joined: AddedFood = { mealId: 'm1', target: { mealId: 'm1' }, food };
const lunch: MealRecord = {
  id: 'm1', workspaceId: 'ws', eatenAt: at, eatenOn: day, name: 'Gym bowl', note: 'extra rice', macros: { calories: 400, protein: 30.1, carbs: 50, fat: 9 },
  photo: null, coachMealId: null, hasItems: true, foodNames: ['Rice'], foodKcals: [400], mealType: 'lunch',
};
const days = (meals: MealRecord[], status: FoodDay['status'] = 'ready') => ({ [day]: { meals, status } });

describe('a food just added is in its day before the next screen opens', () => {
  it('a new meal goes in with its food and numbers, next to the meals already there', () => {
    const want = { id: 'new', workspaceId: 'ws', eatenAt: at, eatenOn: day, name: null, note: '', macros: food.macros, photo: null, coachMealId: null, hasItems: true, foodNames: ['Mozzarella'], foodKcals: [90], mealType: null };
    expect(withAddedFood(days([lunch]), day, fresh)?.[day]).toEqual({ status: 'ready', meals: [lunch, want] });
    expect(withAddedFood(days([], 'offline'), day, fresh)?.[day]).toEqual({ status: 'offline', meals: [want] });
  });

  it('a new meal never goes into a day that was not read or failed to load (its total would miss the other meals)', () => {
    expect(withAddedFood({}, day, fresh)).toBeNull();
    expect(withAddedFood(days([], 'failed'), day, fresh)).toBeNull();
    expect(withAddedFood(days([], 'loading'), day, fresh)).toBeNull();
  });

  it('a meal that takes the food keeps its name, note and place, and adds the numbers up', () => {
    const next = withAddedFood(days([lunch, { ...lunch, id: 'm2' }]), day, joined)?.[day].meals;
    expect(next?.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(next?.[0]).toEqual({ ...lunch, macros: { calories: 490, protein: 36.3, carbs: 51.1, fat: 16 }, foodNames: ['Rice', 'Mozzarella'], foodKcals: [400, 90] });
  });

  it('a meal that takes the food keeps its five numbers as "at least": the new food is not in them yet', () => {
    const n = (sugar: number | null, partial = false) => ({ values: { fiber: 4, sugar, addedSugar: null, satFat: 1.5, sodium: 300 }, partial: { fiber: partial, sugar: false, addedSugar: false, satFat: partial, sodium: partial } });
    const next = withAddedFood(days([{ ...lunch, nutrients: n(2) }]), day, joined)?.[day].meals[0];
    expect(next?.nutrients?.values).toEqual(n(2).values);
    expect(next?.nutrients?.partial).toEqual({ fiber: true, sugar: true, addedSugar: false, satFat: true, sodium: true });
    // A meal read without the numbers stays without them.
    expect(withAddedFood(days([lunch]), day, joined)?.[day].meals[0]).not.toHaveProperty('nutrients');
  });

  it('waits for the read instead of guessing: a meal the phone hasn’t read, an old copy, or a typed meal', () => {
    expect(withAddedFood(days([]), day, joined)).toBeNull();
    expect(withAddedFood({}, day, joined)).toBeNull();
    expect(withAddedFood(days([lunch], 'loading'), day, joined)).toBeNull();
    expect(withAddedFood(days([lunch], 'offline'), day, joined)).toBeNull();
    expect(withAddedFood(days([{ ...lunch, hasItems: false }]), day, joined)).toBeNull();
  });

  it('a new meal that a read already brought in is not added twice', () => {
    const read = { ...lunch, id: 'new' };
    expect(withAddedFood(days([read]), day, fresh)?.[day].meals).toEqual([read]);
  });
});

describe('the reads around it', () => {
  /** use-food's day read, with answers given by hand. */
  function store(start: Record<IsoDate, FoodDay>) {
    const s = { days: start, reads: [] as { land: (m: MealRecord[]) => void; fail: () => void }[] };
    const tickets = createDayTickets();
    const setDays = (change: (d: Record<IsoDate, FoodDay>) => Record<IsoDate, FoodDay>) => void (s.days = change(s.days));
    const loadDay = (d: IsoDate) => {
      const ticket = tickets.next(d);
      const landing = (next: (prev: FoodDay | undefined) => FoodDay) => tickets.isCurrent(d, ticket) && setDays((all) => ({ ...all, [d]: next(all[d]) }));
      s.reads.push({ land: (meals) => landing(() => ({ meals, status: 'ready' })), fail: () => landing(dayAfterFailedLoad) });
      return Promise.resolve();
    };
    return { s, loadDay, put: (a: AddedFood) => putAdded({ days: s.days, setDays, loadDay }, day, a) };
  }
  const ids = (s: { days: Record<IsoDate, FoodDay> }) => s.days[day]?.meals.map((m) => m.id);

  it('an older read that lands late can’t take the food out; the read behind it replaces it', () => {
    const { s, loadDay, put } = store(days([lunch]));
    void loadDay(day);
    expect(put(fresh)).toBe(true);
    s.reads[0]?.land([lunch]);
    expect(ids(s)).toEqual(['m1', 'new']);
    s.reads[1]?.land([{ ...lunch, id: 'new' }]);
    expect(ids(s)).toEqual(['new']);
  });
  it('when the read behind it fails, the food stays and the day says offline', () => {
    const { s, put } = store(days([lunch]));
    expect(put(fresh)).toBe(true);
    s.reads[0]?.fail();
    expect(ids(s)).toEqual(['m1', 'new']);
    expect(s.days[day]?.status).toBe('offline');
  });
  it('puts nothing and reads nothing itself when the caller must wait', () => {
    const { s, put } = store(days([], 'failed'));
    expect(put(fresh)).toBe(false);
    expect(s.reads).toHaveLength(0);
    expect(ids(s)).toEqual([]);
  });
});

describe('how the screens use it', () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  it('the food page waits for the day only when the meal could not be put in it', () => {
    const s = read('app/(app)/food/detail.tsx');
    expect(s).toContain('const put = firstTry && sentTo.length === 1 && !!to && !!food?.putAddedFood(day,');
    expect(s).toContain('if (!put) await food?.loadDay(day);');
    expect(s.match(/loadDay\(/g)).toHaveLength(1);
  });
  it('the scanner opens the food without waiting for it to be saved', () => {
    const s = read('app/(app)/food/scan.tsx');
    expect(s).not.toContain('await keepScannedQuietly');
    expect(s.indexOf('setScannedNote(')).toBeLessThan(s.indexOf("router.replace({ pathname: '/food/detail'"));
  });
  it('one buzz each: when a barcode is read, and when a food is logged', () => {
    expect(read('app/(app)/food/scan.tsx').match(/tapHaptic\(\)/g)).toHaveLength(1);
    expect(read('app/(app)/food/detail.tsx').match(/tapHaptic\(\)/g)).toHaveLength(1);
    for (const [file, times] of [['food/search', 1], ['food/logged-meal', 1], ['recipes/[id]', 1], ['food/add', 2], ['food/create', 1]] as const) expect(read(`app/(app)/${file}.tsx`).match(/tapHaptic\(\)/g), file).toHaveLength(times);
    const add = read('app/(app)/food/add.tsx');
    // Not for a failed add, and not before one that is kept on the phone instead (log() buzzes for that one).
    expect(add.indexOf("if (r.kind !== 'added') {")).toBeLessThan(add.indexOf('tapHaptic();\n      const add ='));
  });
});
