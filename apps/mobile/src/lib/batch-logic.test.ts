import { describe, expect, it, vi } from 'vitest';
import { chunk, createBatcher, firstWithAward, latestMessageByGroup } from './batch-logic';

describe('firstWithAward', () => {
  it('keeps the oldest-first order and skips logs without an award', () => {
    expect(firstWithAward(['a', 'b', 'c'], new Set(['c', 'b']))).toBe('b');
  });
  it('is null when none has an award', () => {
    expect(firstWithAward(['a'], new Set())).toBeNull();
    expect(firstWithAward([], new Set(['a']))).toBeNull();
  });
});

describe('latestMessageByGroup', () => {
  it('keeps the newest row per group whatever the order', () => {
    const rows = [
      { group_id: 'g1', created_at: '2026-12-01T10:00:00Z', n: 1 },
      { group_id: 'g1', created_at: '2026-12-02T10:00:00Z', n: 2 },
      { group_id: 'g2', created_at: '2026-12-01T09:00:00Z', n: 3 },
      { group_id: 'g1', created_at: '2026-12-01T12:00:00Z', n: 4 },
    ];
    const m = latestMessageByGroup(rows);
    expect(m.get('g1')?.n).toBe(2);
    expect(m.get('g2')?.n).toBe(3);
    expect(m.size).toBe(2);
  });
});

describe('chunk', () => {
  it('splits in order', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
  });
});

describe('createBatcher', () => {
  it('answers many asks in the same tick with one read, each its own value, missing ones null', async () => {
    const read = vi.fn((ids: string[]) => Promise.resolve(new Map(ids.filter((i) => i !== 'c').map((i) => [i, i.toUpperCase()]))));
    const b = createBatcher(read);
    const out = await Promise.all([b.get('a'), b.get('b'), b.get('a'), b.get('c')]);
    expect(out).toEqual(['A', 'B', 'A', null]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(['a', 'b', 'c']);
  });
  it('a later tick is a new batch', async () => {
    const read = vi.fn((ids: string[]) => Promise.resolve(new Map(ids.map((i) => [i, 1]))));
    const b = createBatcher(read);
    await b.get('a');
    await b.get('b');
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('a failed read rejects every waiter', async () => {
    const b = createBatcher(() => Promise.reject(new Error('down')));
    await expect(Promise.all([b.get('a'), b.get('b')])).rejects.toThrow('down');
  });
});
