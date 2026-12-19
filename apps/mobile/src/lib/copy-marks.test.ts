import { describe, expect, it } from 'vitest';
import type { HistoryMeal } from '@caltracker/shared';
import { memoryStorage } from './log-fixtures';
import { copyMarksKey, createCopyMarks, markKey, parseCopyMarks } from './copy-marks';
import { mealsToCopy } from './food-logic';

const none = { calories: null, protein: null, carbs: null, fat: null };
const lunch = (id: string, hour: number): HistoryMeal => {
  const at = new Date(2026, 10, 18, hour, 0);
  return { id, eatenOn: '2026-11-18', eatenAt: at.toISOString(), name: id, macros: { ...none, calories: 400 }, hasPhoto: false, coachMealId: null };
};
const W = { day: '2026-11-19' as const, minutes: 12 * 60 + 30 };
const KEY = copyMarksKey('u', 'ws');

describe('copy marks', () => {
  it('hide the copied meals even when history has not got the copies (stale fetch, failed refetch)', async () => {
    const m = createCopyMarks(memoryStorage(), KEY);
    const yesterday = [lunch('a', 12), lunch('b', 13)];
    expect(mealsToCopy(yesterday, W, m.keys()).map((x) => x.id)).toEqual(['a', 'b']);
    await m.add([{ day: W.day, source: 'a', mealId: 'm1' }, { day: W.day, source: 'b', mealId: 'm2' }]);
    // history is exactly what a refetch that started before the copy was sent would return: no copies in it
    expect(mealsToCopy(yesterday, W, m.keys())).toEqual([]);
  });
  it('survive a restart', async () => {
    const storage = memoryStorage();
    await createCopyMarks(storage, KEY).add([{ day: W.day, source: 'a', mealId: 'm1' }]);
    const after = createCopyMarks(storage, KEY);
    await after.load();
    expect(after.keys().has(markKey(W.day, 'a'))).toBe(true);
    expect(mealsToCopy([lunch('a', 12), lunch('b', 13)], W, after.keys()).map((x) => x.id)).toEqual(['b']);
  });
  it('a two-meal copy marks both; only the same target day is hidden', async () => {
    const m = createCopyMarks(memoryStorage(), KEY);
    await m.add([{ day: W.day, source: 'a', mealId: 'm1' }, { day: W.day, source: 'b', mealId: 'm2' }]);
    expect(mealsToCopy([lunch('a', 12)], { day: '2026-11-19', minutes: 750 }, m.keys())).toEqual([]);
    // copying yesterday's lunch into another day is still offered there
    expect(mealsToCopy([{ ...lunch('a', 12), eatenOn: '2026-11-19', eatenAt: new Date(2026, 10, 19, 12).toISOString() }], { day: '2026-11-20', minutes: 750 }, m.keys())).toHaveLength(1);
  });
  it('a failed phone write marks nothing, and Undo offers the copy again', async () => {
    const storage = memoryStorage();
    const real = storage.setItem.bind(storage);
    let fail = true;
    storage.setItem = async (k, v) => {
      if (fail) throw new Error('disk full');
      return real(k, v);
    };
    const m = createCopyMarks(storage, KEY);
    await expect(m.add([{ day: W.day, source: 'a', mealId: 'm1' }])).rejects.toThrow('disk full');
    expect(m.keys().size).toBe(0);
    fail = false;
    await m.add([{ day: W.day, source: 'a', mealId: 'm1' }]);
    expect(m.keys().size).toBe(1);
    await m.removeMeals(['m1']);
    expect(m.keys().size).toBe(0);
  });
  it('ignores a broken record', () => {
    expect(parseCopyMarks('nope')).toEqual([]);
    expect(parseCopyMarks(JSON.stringify([{ day: 'x' }, { day: '2026-11-19', source: 'a', mealId: 'm' }]))).toHaveLength(1);
  });
});
