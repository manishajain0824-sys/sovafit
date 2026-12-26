import { describe, expect, it } from 'vitest';
import { hiddenFrom, hiddenIn, hiddenKey, laterOf } from '../../src/food/hidden-items';
import { mealsYouLogged, recentFrequentFoods, type LoggedItem } from '../../src/food/recent-foods';

const item = (id: string, mealId: string, foodId: string, day: string, over: Partial<LoggedItem> = {}): LoggedItem => ({
  id, mealId, foodId, versionId: `v-${foodId}`, position: 0, name: foodId, servingLabel: 'g', quantity: 100, kcal: 100, protein: 1, carbs: 2, fat: 3, eatenOn: day, eatenAt: `${day}T08:00:00Z`, ...over,
});
const today = '2026-12-24';
const now = new Date('2026-12-24T09:00:00Z');

describe('hidden rows', () => {
  it('keys are short, stable and never the name', () => {
    expect(hiddenKey('own:poha|220')).toBe(hiddenKey('own:poha|220'));
    expect(hiddenKey('own:poha|220')).not.toBe(hiddenKey('own:poha|221'));
    expect(hiddenKey('own:poha|220')).toMatch(/^h1:[0-9a-z]{1,11}$/);
    expect(new Set(Array.from({ length: 5000 }, (_, i) => hiddenKey(`own:meal ${i}`))).size).toBe(5000);
  });
  it('hide one list only, until the row is logged again', () => {
    const marks = [{ kind: 'recent_food' as const, key: 'a', hiddenAt: '2026-12-24T09:00:00Z' }];
    const hidden = hiddenIn(marks, 'recent_food');
    expect(hidden('a', '2026-12-23T08:00:00Z')).toBe(true);
    expect(hidden('a', null)).toBe(true);
    expect(hidden('a', '2026-12-24T12:00:00Z')).toBe(false);
    expect(hidden('b', '2026-12-23T08:00:00Z')).toBe(false);
    expect(hiddenIn(marks, 'saved_food')('a', '2026-12-23T08:00:00Z')).toBe(false);
  });
  it('a meal planned for tomorrow is hidden too', () => {
    const at = '2026-12-25T08:00:00Z';
    expect(hiddenIn([{ kind: 'past_meal', key: 'k', hiddenAt: hiddenFrom(now, at) }], 'past_meal')('k', at)).toBe(true);
    expect(hiddenFrom(now, null)).toBe(now.toISOString());
  });
  it('Recent & frequent: the row goes, the next one moves up, the items are untouched', () => {
    const items = Array.from({ length: 11 }, (_, i) => item(`i${i}`, `m${i}`, `f${i}`, `2026-12-${10 + i}`));
    const before = JSON.stringify(items);
    expect(recentFrequentFoods(items, today).map((f) => f.foodId)).not.toContain('f0');
    const hidden = hiddenIn([{ kind: 'recent_food', key: 'f10', hiddenAt: hiddenFrom(now, null) }], 'recent_food');
    const ids = recentFrequentFoods(items, today, { hidden }).map((f) => f.foodId);
    expect(ids).toHaveLength(10);
    expect(ids).not.toContain('f10');
    expect(ids).toContain('f0');
    expect(JSON.stringify(items)).toBe(before);
  });
  it('Meals you logged: the same foods on an older day do not take its place', () => {
    const two = (m: string, day: string, q = 100) => [item(`${m}a`, m, 'kadhi', day, { quantity: q }), item(`${m}b`, m, 'rice', day, { position: 1 })];
    const items = [...two('m1', '2026-12-22'), ...two('m2', '2026-12-20'), ...two('m3', '2026-12-19', 200)];
    const first = mealsYouLogged(items, today)[0]!;
    const hidden = hiddenIn([{ kind: 'past_meal', key: first.hideKey, hiddenAt: hiddenFrom(now, first.eatenAt) }], 'past_meal');
    expect(mealsYouLogged(items, today, { hidden }).map((m) => m.mealId)).toEqual(['m3']);
  });

  // Remove Banana at 12:50, then log it again: it is back whatever time or day the meal says it was eaten.
  const at1250 = new Date('2026-12-24T12:50:10Z');
  const old = item('i0', 'm0', 'banana', '2026-12-20', { loggedAt: '2026-12-20T08:00:05Z' });
  const removed = hiddenIn([{ kind: 'recent_food', key: 'banana', hiddenAt: hiddenFrom(at1250, old.loggedAt!) }], 'recent_food');
  it.each([
    ['to a 12:30 lunch today', '2026-12-24', '2026-12-24T12:30:00Z', '2026-12-24T12:55:00Z'],
    ['to an earlier day', '2026-12-18', '2026-12-18T12:30:00Z', '2026-12-24T12:55:00Z'],
    ['in the same minute', '2026-12-24', '2026-12-24T12:50:00Z', '2026-12-24T12:50:40Z'],
  ])('Recent & frequent: a removed food logged again %s is back', (_, day, eatenAt, loggedAt) => {
    expect(recentFrequentFoods([old], today, { hidden: removed })).toEqual([]);
    const again = item('i1', 'm1', 'banana', day, { eatenAt, loggedAt });
    expect(recentFrequentFoods([old, again], today, { hidden: removed }).map((f) => f.foodId)).toEqual(['banana']);
  });
  it('Meals you logged: the same foods logged again to an earlier day bring the row back', () => {
    const two = (m: string, day: string, loggedAt: string) => ['kadhi', 'rice'].map((f, position) => item(`${m}${f}`, m, f, day, { position, loggedAt }));
    const items = two('m1', '2026-12-22', '2026-12-22T08:00:00Z');
    const first = mealsYouLogged(items, today)[0]!;
    const hidden = hiddenIn([{ kind: 'past_meal', key: first.hideKey, hiddenAt: hiddenFrom(at1250, first.lastLoggedAt) }], 'past_meal');
    expect(mealsYouLogged(items, today, { hidden })).toEqual([]);
    const again = two('m2', '2026-12-20', '2026-12-24T12:55:00Z');
    expect(mealsYouLogged([...items, ...again], today, { hidden }).map((m) => m.mealId)).toEqual(['m1']);
  });
  it('a food logged to a past time before it was removed stays hidden', () => {
    const late = item('i2', 'm2', 'banana', '2026-12-24', { eatenAt: '2026-12-24T20:00:00Z', loggedAt: '2026-12-24T12:40:00Z' });
    expect(recentFrequentFoods([old, late], today, { hidden: removed })).toEqual([]);
  });
  it('laterOf takes the later time, or the only one', () => {
    expect(laterOf('2026-12-24T12:00:00Z', '2026-12-24T14:00:00+05:30')).toBe('2026-12-24T12:00:00Z');
    expect(laterOf(null, 'x')).toBe('x');
    expect(laterOf(undefined, null)).toBeNull();
  });
});
