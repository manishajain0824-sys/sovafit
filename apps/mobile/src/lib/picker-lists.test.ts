import { describe, expect, it, vi } from 'vitest';
import type { HiddenItem, IsoDate, LoggableFood, LoggedItem } from '@caltracker/shared';

vi.mock('./food-items-api', () => ({}));
const { pickerLists, recentFoodMeta, rowMeta } = await import('./picker-lists');
const { recentFrequentFoods } = await import('@caltracker/shared');

const today: IsoDate = '2026-12-24';
const food = (id: string, name: string, o: Partial<LoggableFood> = {}) =>
  ({
    versionId: `v-${id}`,
    foodId: id,
    dbFoodId: id,
    source: 'custom',
    attribution: null,
    snapshot: { name, brand: null, source: 'custom', per100g: { kcal: 100, protein: 10, carbs: 5, fat: 2, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [{ label: 'g', grams: 1 }] },
    last: { servingLabel: 'g', quantity: 150 },
    addedAt: '2026-12-01T10:00:00Z',
    ...o,
  }) as unknown as LoggableFood & { dbFoodId: string; addedAt: string };
const log = (foodId: string, quantity: number, at: string, o: Partial<LoggedItem> = {}): LoggedItem => ({
  id: `${foodId}-${at}`, versionId: `v-${foodId}`, mealId: `m-${foodId}-${at}`, position: 0, foodId, name: foodId, servingLabel: 'g', quantity,
  kcal: quantity, protein: quantity / 10, carbs: quantity / 20, fat: quantity / 50, eatenOn: at.slice(0, 10), eatenAt: at, loggedAt: at, mealType: 'Lunch', ...o,
});
const mark = (kind: HiddenItem['kind'], key: string, hiddenAt = '2026-12-24T09:00:00Z'): HiddenItem => ({ kind, key, hiddenAt });
const lists = (o: Partial<Parameters<typeof pickerLists>[0]>) => {
  const favs = o.favs ?? [];
  return pickerLists({ mine: [], recent: [], favs, isFav: (id) => favs.some((f) => f.dbFoodId === id), marks: [], logged: [], today, scannedAt: new Map(), packets: {}, term: '', ...o });
};
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe('Search foods lists', () => {
  const rice = food('rice', 'Rice');
  const dal = food('dal', 'Dal');
  // 200 g twice, then 150 g once: usually 200, last 150.
  const riceLogs = [log('rice', 200, '2026-12-20T12:00:00Z'), log('rice', 200, '2026-12-21T12:00:00Z'), log('rice', 150, '2026-12-22T12:00:00Z')];

  it('Recent shows and starts at the usual amount, word for word the main page line', () => {
    const [r] = lists({ recent: [rice], logged: riceLogs }).recent;
    const main = recentFrequentFoods(riceLogs, today, { limit: Infinity })[0];
    expect(r.amount).toBe(recentFoodMeta(main));
    expect(r.amount).toContain('200 g');
    expect(r.add).toMatchObject({ versionId: 'v-rice', servingLabel: 'g', quantity: 200 });
    expect(r.atAmount?.last).toEqual({ servingLabel: 'g', quantity: 200 });
  });

  it('a food usually logged at an older version is read first, at that version', () => {
    const old = riceLogs.map((l) => ({ ...l, versionId: 'v-old' }));
    const [r] = lists({ recent: [rice], logged: old }).recent;
    expect(r.add).toMatchObject({ versionId: 'v-old', quantity: 200 });
    expect(r.atAmount).toBeNull();
  });

  it('a food not logged in 90 days keeps its last amount', () => {
    const [r] = lists({ recent: [rice] }).recent;
    expect(r.add).toMatchObject({ quantity: 150 });
    expect(r.amount).toContain('150 g');
  });

  it('a favorite is listed once, in Favorites; taking the heart off puts it back in Recent at once', () => {
    const all = { recent: [rice, dal], favs: [rice] };
    expect(ids(lists(all).favs)).toEqual(['rice']);
    expect(ids(lists(all).recent)).toEqual(['dal']);
    const off = lists({ ...all, isFav: () => false });
    expect(ids(off.favs)).toEqual([]);
    expect(ids(off.recent)).toEqual(['rice', 'dal']);
  });

  it('removed from Recent: gone from Recent only, and back once logged again', () => {
    const removed = { recent: [rice, dal], mine: [rice], logged: riceLogs, marks: [mark('recent_food', 'rice')] };
    expect(ids(lists(removed).recent)).toEqual(['dal']);
    expect(ids(lists(removed).mine)).toEqual(['rice']);
    expect(ids(lists({ ...removed, logged: [...riceLogs, log('rice', 100, '2026-12-24T10:00:00Z')] }).recent)).toEqual(['rice', 'dal']);
  });

  it("removed from My foods: gone there only, a coach's food too, and back once logged or scanned again", () => {
    const coach = food('coach', 'Coach oats', { ownerId: 'coach' });
    const removed = { recent: [rice], mine: [rice, coach], marks: [mark('saved_food', 'rice'), mark('saved_food', 'coach')] };
    expect(ids(lists(removed).mine)).toEqual([]);
    expect(ids(lists(removed).recent)).toEqual(['rice']);
    expect(ids(lists({ ...removed, logged: [log('coach', 40, '2026-12-24T10:00:00Z')] }).mine)).toEqual(['coach']);
    expect(ids(lists({ ...removed, scannedAt: new Map([['rice', '2026-12-24T10:00:00Z']]) }).mine)).toEqual(['rice']);
  });

  it('typing finds a removed food again', () => {
    const r = lists({ recent: [rice, dal], mine: [rice, dal], marks: [mark('recent_food', 'rice'), mark('saved_food', 'rice')], term: 'RIC' });
    expect(ids(r.recent)).toEqual(['rice']);
    expect(ids(r.mine)).toEqual(['rice']);
  });

  it('My foods starts at the favorite amount, as on the main page, else at the first serving', () => {
    const made = food('dal', 'Dal', { last: undefined });
    expect(lists({ mine: [made], favs: [food('dal', 'Dal', { last: { servingLabel: 'g', quantity: 80 } })] }).mine[0].add).toMatchObject({ quantity: 80 });
    expect(lists({ mine: [made], recent: [dal] }).mine[0].add).toMatchObject({ servingLabel: 'g', quantity: 100 });
  });

  it('a food with no serving of its own starts at 100 g', () => {
    const none = food('x', 'X', { last: undefined, snapshot: { ...rice.snapshot, name: 'X', servings: [] } });
    const [r] = lists({ mine: [none] }).mine;
    expect(r.add).toMatchObject({ servingLabel: '100 g', quantity: 1 });
    expect(r.amount).toContain('100 kcal');
  });
});

it('rowMeta joins what is known and keeps a number with its unit', () => {
  expect(rowMeta('Gopi', null, '150 g · 99 kcal')).toBe('Gopi · 150\u00A0g · 99\u00A0kcal');
  expect(rowMeta(null, null)).toBe('');
});

it('rowMeta keeps the macros together so a long line breaks before them, and reads the same aloud', () => {
  const NB = '\u00A0';
  expect(rowMeta('2 × 1 medium · 210 kcal · 2.4 P · 54.3 C · 0.7 F')).toBe(`2 × 1 medium · 210${NB}kcal · 2.4${NB}P${NB}·${NB}54.3${NB}C${NB}·${NB}0.7${NB}F`);
  // Only the macros that are known stay together; the break before them is a normal space.
  expect(rowMeta('574 kcal · 28 P · 26 F')).toBe(`574${NB}kcal · 28${NB}P${NB}·${NB}26${NB}F`);
  expect(rowMeta('Gopi', '150 g · 99 kcal')).toBe(`Gopi · 150${NB}g · 99${NB}kcal`);
});

it('a Recent food line through rowMeta breaks before the macros, never inside them', () => {
  const NB = '\u00A0';
  const loaf = { usual: { servingLabel: 'g', quantity: 1250 }, macros: { kcal: 3125, protein: 112.5, carbs: 575, fat: 37.5 } } as unknown as Parameters<typeof recentFoodMeta>[0];
  expect(rowMeta(recentFoodMeta(loaf))).toBe(`1250${NB}g · 3,125${NB}kcal · 112.5${NB}P${NB}·${NB}575${NB}C${NB}·${NB}37.5${NB}F`);
  // Passing a line through twice changes nothing (Search foods wraps the same line again).
  expect(rowMeta(rowMeta(recentFoodMeta(loaf)))).toBe(rowMeta(recentFoodMeta(loaf)));
});
