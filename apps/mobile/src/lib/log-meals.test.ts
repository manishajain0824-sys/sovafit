import { describe, expect, it } from 'vitest';
import type { MealSearchItem } from '@caltracker/shared';
import { memoryStorage } from './log-fixtures';
import { copyMarksKey, createCopyMarks } from './copy-marks';
import { createFoodQueue, type FoodOp } from './food-queue';
import { logMealsVia } from './log-meals';

const none = { calories: null, protein: null, carbs: null, fat: null };
const item = (id: string): MealSearchItem => ({ key: `copy:${id}`, source: 'own', name: id, macros: { ...none, calories: 400 }, coachMealId: null, count: 1, lastEatenAt: null, lastEatenOn: null });
let n = 0;
const build = (it: MealSearchItem): FoodOp & { kind: 'save' } => {
  n += 1;
  return {
    opId: `op${n}`,
    createdAt: '2026-11-19T12:00:00.000Z',
    state: 'sending',
    kind: 'save',
    meal: { id: `m${n}`, workspaceId: 'ws', eatenAt: '2026-11-19T12:30:00.000Z', eatenOn: '2026-11-19', name: it.name, note: '', macros: it.macros, photo: null, coachMealId: null },
    localPhoto: null,
    dropPaths: [],
  };
};

describe('logMealsVia (copy yesterday wiring)', () => {
  it('a refused queue write takes the mark back; trying again queues exactly one meal', async () => {
    const marks = createCopyMarks(memoryStorage(), copyMarksKey('u', 'ws'));
    const queued: string[] = [];
    let refuse = true;
    const deps = {
      marks,
      enqueue: (op: FoodOp & { kind: 'save' }) => {
        if (refuse) return Promise.reject(new Error('disk full'));
        queued.push(op.meal.id);
        return Promise.resolve();
      },
    };
    await expect(logMealsVia(deps, [item('a')], build)).rejects.toThrow('disk full');
    expect(marks.keys().size).toBe(0);
    expect(queued).toEqual([]);
    refuse = false;
    const out = await logMealsVia(deps, [item('a')], build);
    expect(out).toHaveLength(1);
    expect(queued).toHaveLength(1);
    expect(marks.keys().size).toBe(1);
    expect((await logMealsVia(deps, [item('a')], build))).toEqual([]);
    expect(queued).toHaveLength(1);
  });
  it('a copy that is already marked is not queued again', async () => {
    const storage = memoryStorage();
    const marks = createCopyMarks(storage, copyMarksKey('u', 'ws'));
    const q = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send: () => Promise.resolve() });
    const deps = { marks, enqueue: (op: FoodOp & { kind: 'save' }) => q.enqueue(op) };
    await logMealsVia(deps, [item('a'), item('b')], build);
    expect(q.items()).toHaveLength(2);
    const again = await logMealsVia(deps, [item('a'), item('b')], build);
    expect(again).toEqual([]);
    expect(q.items()).toHaveLength(2);
  });
  it('a marks file that loads late (after a restart) still blocks the duplicate', async () => {
    const storage = memoryStorage();
    const first = createCopyMarks(storage, copyMarksKey('u', 'ws'));
    const q = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send: () => Promise.resolve() });
    await logMealsVia({ marks: first, enqueue: (op) => q.enqueue(op) }, [item('a')], build);
    const restarted = createCopyMarks(storage, copyMarksKey('u', 'ws')); // not loaded yet
    const out = await logMealsVia({ marks: restarted, enqueue: (op) => q.enqueue(op) }, [item('a')], build);
    expect(out).toEqual([]);
    expect(q.items()).toHaveLength(1);
  });
  it('log again (not a copy) is never marked or skipped', async () => {
    const storage = memoryStorage();
    const marks = createCopyMarks(storage, copyMarksKey('u', 'ws'));
    const q = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send: () => Promise.resolve() });
    const deps = { marks, enqueue: (op: FoodOp & { kind: 'save' }) => q.enqueue(op) };
    const plain = { ...item('a'), key: 'own:x' };
    await logMealsVia(deps, [plain], build);
    await logMealsVia(deps, [plain], build);
    expect(q.items()).toHaveLength(2);
    expect(marks.keys().size).toBe(0);
  });
});
