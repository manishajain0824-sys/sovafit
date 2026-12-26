// Bug audit 2026-12-19, mobile items 1, 2, 3, 4, 5, 9, 10 and 11 (~/sovafit-ops/reviews/audit-2026-12-19/mobile.md).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';


const logic = await import('./food-logic');
const { countedMeals, deleteWhenEmptied, applySentOp, dayAfterFailedLoad, foodEmptyText, missingMealView, savedMacros, createDayTickets, createWriteChain } = logic;
const { toHistoryMeal } = await import('./coach-meals-map');
type MealRecord = import('./food-queue').MealRecord;
type FoodOp = import('./food-queue').FoodOp;

const none = { calories: null, protein: null, carbs: null, fat: null };
const zero = { calories: 0, protein: 0, carbs: 0, fat: 0 };
const rec = (id: string, over: Partial<MealRecord> = {}): MealRecord => ({
  id,
  workspaceId: 'ws',
  eatenAt: '2026-12-19T12:00:00.000Z',
  eatenOn: '2026-12-19',
  name: null,
  note: '',
  macros: { calories: 400, protein: 20, carbs: null, fat: null },
  photo: null,
  coachMealId: null,
  ...over,
});
const src = (p: string) => readFileSync(join(__dirname, p), 'utf8');

describe('1: a meal emptied of every food is not counted (MJ, 19 Dec: "1 meal logged · Meal" at 0 kcal)', () => {
  it('leaves out a meal with no foods, no photo and no numbers; keeps black coffee, a photo log and an older copy', () => {
    const emptied = rec('e', { hasItems: false, macros: zero });
    const blank = rec('b', { hasItems: false, macros: none });
    const coffee = rec('c', { hasItems: true, macros: zero });
    const photo = rec('p', { hasItems: false, macros: none, photo: { path: 'a', thumbPath: 'b', width: 1, height: 1 } });
    const old = rec('o', { macros: zero }); // hasItems missing: an older cached copy, not known to be empty
    const lunch = rec('l', { hasItems: true });
    expect(countedMeals([emptied, blank, coffee, photo, old, lunch]).map((m) => m.id)).toEqual(['c', 'p', 'o', 'l']);
    expect(countedMeals([{ ...emptied, localPhoto: { uri: 'file://x', thumbUri: 'file://t', ext: 'jpg' } }])).toHaveLength(1);
  });

  it('a named or noted meal with nothing else still counts (Manager, 19 Dec)', () => {
    const named = rec('n', { hasItems: false, macros: zero, name: 'Lunch' });
    const noted = rec('t', { hasItems: false, macros: none, note: 'ate out' });
    expect(countedMeals([named, noted])).toHaveLength(2);
  });

  it('removing the last food deletes a meal with nothing else in it (through the queue); a name, note or photo keeps it', () => {
    expect(deleteWhenEmptied({ name: '', note: '', hasPhoto: false })).toBe(true);
    expect(deleteWhenEmptied({ name: ' ', note: '', hasPhoto: false })).toBe(true);
    expect(deleteWhenEmptied({ name: 'Lunch', note: '', hasPhoto: false })).toBe(false);
    expect(deleteWhenEmptied({ name: '', note: 'ate out', hasPhoto: false })).toBe(false);
    expect(deleteWhenEmptied({ name: '', note: '', hasPhoto: true })).toBe(false);
    const m = src('../app/(app)/food/meal.tsx');
    expect(m).toMatch(/deleteWhenEmptied\(\{ name, note, hasPhoto: picked !== null \|\| \(!removedPhoto && Boolean\(before\?\.photo\)\) \}\)/);
    expect(m).toMatch(/food\.remove\(before\)/);
  });

  it('one rule everywhere: Add food picks the emptied meal by it too', () => {
    expect(src('food-items-api.ts')).toMatch(/empty: isEmptyMeal\(\{/);
  });

  it('strip dots: a history meal known to be empty gets no dot, on days not loaded too', () => {
    const row = { id: 'h', eaten_on: '2026-12-10', eaten_at: '2026-12-10T12:00:00Z', name: null, note: '', calories: 0, protein_g: null, carbs_g: null, fat_g: null, photo_path: null, photo_thumb_path: null, coach_meal_id: null };
    expect(toHistoryMeal({ ...row, meal_items: [] }).empty).toBe(true);
    expect(toHistoryMeal({ ...row, meal_items: [{ position: 0 }] }).empty).toBe(false);
    expect(toHistoryMeal({ ...row, name: 'Lunch', meal_items: [] }).empty).toBe(false);
    expect(toHistoryMeal(row).empty).toBeUndefined(); // not read with its foods: not known to be empty
    expect(src('use-food.tsx')).toMatch(/shownHistory\.filter\(\(m\) => !m\.empty && !emptyIds\.has\(m\.id\)\)/);
  });

  it('the food store counts with it everywhere (Today, the Food tab, the week, the strip dots); the meal screen still finds it', () => {
    const s = src('use-food.tsx');
    expect(s).toMatch(/const counted = countedMeals\(shown\);/);
    expect(s).toMatch(/mealsOn: \(day\) => sortByTime\(counted\.filter/);
    expect(s).toMatch(/foodWeekOf\(\{[^}]*shown: counted/);
        expect(s).toMatch(/const byId = new Map\(shown\.map/);
  });

  it('Progress reads whether each meal has foods and leaves the empty ones out', () => {
    const s = src('progress-hub-api.ts');
    expect(s).toMatch(/\.select\('eaten_on, name, note, calories, protein_g, carbs_g, fat_g, photo_path, meal_items\(position\)'\)/);
    expect(s).toMatch(/isEmptyMeal\(/);
  });
});

describe('2: a sent operation reaches the day before it leaves the queue', () => {
  const days = () => ({
    '2026-12-19': { meals: [rec('a'), rec('b')], status: 'ready' as const },
    '2026-12-18': { meals: [rec('m', { eatenOn: '2026-12-18' })], status: 'ready' as const },
  });
  it('a sent delete is gone from the day at once (no flash back while the day is read again, none left on a failed read)', () => {
    const op: FoodOp = { opId: 'o', createdAt: '', state: 'sending', kind: 'delete', mealId: 'a', dropPaths: [] };
    expect(applySentOp(days(), op)['2026-12-19'].meals.map((m) => m.id)).toEqual(['b']);
  });
  it('a sent save is in its day at once, and leaves the day it moved from', () => {
    const moved = rec('m', { name: 'Moved', eatenOn: '2026-12-19' });
    const op: FoodOp = { opId: 'o', createdAt: '', state: 'sending', kind: 'save', meal: moved, localPhoto: null, dropPaths: [] };
    const next = applySentOp(days(), op);
    expect(next['2026-12-18'].meals).toEqual([]);
    expect(next['2026-12-19'].meals.find((m) => m.id === 'm')?.name).toBe('Moved');
    const fresh = applySentOp({}, { ...op, meal: rec('n', { eatenOn: '2026-12-17' }) });
    expect(fresh['2026-12-17']).toEqual({ meals: [rec('n', { eatenOn: '2026-12-17' })], status: 'loading' });
  });
  it('the queue tells the store a send went through before it drops the operation (one render, no gap)', () => {
    const q = src('food-queue.ts');
    expect(q).toMatch(/await persist\(\(l\) => l\.filter\(\(o\) => o\.opId !== next\.opId\), \(\) => deps\.onSent\?\.\(next\)\);/);
    const s = src('use-food.tsx');
    expect(s).toMatch(/onSent: \(op\) => \{[\s\S]*?setDays\(\(d\) => applySentOp\(d, op\)\);/);
  });
});

describe('3: an older read of a day never lands after a newer one', () => {
  it('only the latest ticket for a day is current', () => {
    const t = createDayTickets();
    const first = t.next('2026-12-19');
    const other = t.next('2026-12-18');
    const second = t.next('2026-12-19');
    expect(t.isCurrent('2026-12-19', first)).toBe(false);
    expect(t.isCurrent('2026-12-19', second)).toBe(true);
    expect(t.isCurrent('2026-12-18', other)).toBe(true);
  });
  it('refreshDay drops a stale answer, both the meals and the failure', () => {
    const s = src('use-food.tsx');
    expect(s).toMatch(/const ticket = tickets\.current\.next\(day\);/);
    expect(s.match(/if \(!tickets\.current\.isCurrent\(day, ticket\)\) return;/g)).toHaveLength(2);
    // The phone's copy is written only by the read that lands (a stale one could put a deleted meal back in it).
    expect(s).toMatch(/isCurrent\(day, ticket\)\) return;\s*void keepDayCopy\(me, workspaceId, day, meals\);/);
    const api = src('food-api.ts');
    const start = api.indexOf('export async function fetchMealsOn');
    expect(api.slice(start, api.indexOf('\n}\n', start))).not.toMatch(/writeCache/);
    expect(api).toMatch(/export function keepDayCopy\(/);
  });
});

describe('4: the food copy on the phone never loses a write', () => {
  it('two writes started together run one after the other, so both land', async () => {
    let saved: string[] = [];
    const read = async () => {
      await new Promise((r) => setTimeout(r, 5));
      return [...saved];
    };
    const run = createWriteChain();
    await Promise.all([run(async () => void (saved = [...(await read()), 'a'])), run(async () => void (saved = [...(await read()), 'b']))]);
    expect(saved).toEqual(['a', 'b']);
  });
  it('a write that throws does not stop the next one', async () => {
    const run = createWriteChain();
    let done = false;
    await expect(run(async () => Promise.reject(new Error('bad')))).rejects.toThrow('bad');
    await run(() => Promise.resolve(void (done = true)));
    expect(done).toBe(true);
  });
  it('the food copy writes through one chain', () => {
    const s = src('food-api.ts');
    expect(s).toMatch(/const cacheWrites = createWriteChain\(\);/);
    expect(s).toMatch(/return cacheWrites\(async \(\) => \{/);
  });
});

describe('5: the Food card reads today again whenever Today comes back into view', () => {
  it('uses useFocusEffect, still keyed on pull-to-refresh', () => {
    const s = src('../components/today/today-cards.tsx');
    expect(s).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{\s*void loadDay\?\.\(today\);\s*\}, \[loadDay, today, refreshKey\]\),?\s*\);/);
  });
});

describe('9: a meal the phone could not read yet is not "gone" (no second copy re-added)', () => {
  it('says gone only once the day was read; loading or offline say so and offer a retry', () => {
    expect(missingMealView(undefined)).toBe('gone');
    expect(missingMealView('ready')).toBe('gone');
    expect(missingMealView('loading')).toBe('loading');
    expect(missingMealView('offline')).toBe('offline');
    expect(missingMealView('failed')).toBe('offline');
  });
  it('the add screens open the meal with its day; the meal screen uses it', () => {
    // The food screen opens the meal only when the add was started from it (MJ, 24 Dec: back to Food otherwise).
    expect(src('../app/(app)/food/detail.tsx')).toMatch(/router\.dismissTo\(\{ pathname: '\/food\/meal', params: \{ id: mealId, day: day \} \}\)/);
    expect(src('../app/(app)/food/logged-meal.tsx')).toMatch(/router\.push\(\{ pathname: '\/food\/meal', params: \{ id: mealId, day: [a-zA-Z.]+ \} \}\)/);
    const m = src('../app/(app)/food/meal.tsx');
    expect(m).toMatch(/missingMealView\(params\.day \? food\.statusOf\(params\.day\) : undefined\)/);
    expect(m).toMatch(/testID="meal-missing-retry"/);
  });
});

describe('10: saving a meal made of foods sends the foods\' total, not the numbers from when the screen opened', () => {
  it('uses the meal\'s current numbers when it has foods, the typed ones otherwise', () => {
    const typed = { calories: 900, protein: 10, carbs: null, fat: null };
    expect(savedMacros(true, typed, rec('a', { macros: { calories: 120, protein: 3, carbs: 1, fat: 1 } }))).toEqual({ calories: 120, protein: 3, carbs: 1, fat: 1 });
    expect(savedMacros(false, typed, rec('a'))).toBe(typed);
    expect(savedMacros(true, typed, null)).toBe(typed);
  });
  it('the meal screen saves with it', () => {
    expect(src('../app/(app)/food/meal.tsx')).toMatch(/macros: savedMacros\(hasItems, parsed\.macros, before\)/);
  });
});

describe('11: offline with nothing kept says it could not load, not "No meals yet"', () => {
  it('a failed read with no copy is "failed"; with a copy it stays offline with the copy', () => {
    expect(dayAfterFailedLoad(undefined)).toEqual({ meals: [], status: 'failed' });
    expect(dayAfterFailedLoad({ meals: [rec('a')], status: 'loading' })).toEqual({ meals: [rec('a')], status: 'offline' });
  });
  it('the empty line for each state', () => {
    expect(foodEmptyText('loading', true)).toBe('Loading…');
    expect(foodEmptyText('failed', true)).toBe("Couldn't load your meals. Check your connection and try again.");
    expect(foodEmptyText('ready', true)).toBe('No meals yet today.');
    expect(foodEmptyText('offline', false)).toBe('No meals logged this day.');
  });
  it('the Food tab shows it with a retry', () => {
    const s = src('../app/(app)/(tabs)/(food)/food.tsx');
    expect(s).toMatch(/foodEmptyText\(status, day === today\)/);
    expect(s).toMatch(/testID="food-load-retry"/);
  });
});
