import { describe, expect, it } from 'vitest';
import { movableEntry, withoutDeleted } from './calendar-merge';

const a = { id: 'a', date: '2026-12-07' };
const b = { id: 'b', date: '2026-12-08' };

describe('withoutDeleted', () => {
  it('drops a workout deleted here that a late server refresh still includes', () => {
    expect(withoutDeleted([a, b], new Set(['a']))).toEqual([b]);
  });
  it('keeps everything when nothing was deleted', () => {
    expect(withoutDeleted([a, b], new Set())).toEqual([a, b]);
  });
});

describe('movableEntry', () => {
  it('refuses a deleted workout even when it is still in the list', () => {
    expect(movableEntry([a], new Set(['a']), 'a')).toBeUndefined();
  });
  it('refuses a deleted workout when Undo holds a copy', () => {
    expect(movableEntry([], new Set(['a']), 'a', a)).toBeUndefined();
  });
  it('uses the list entry, else the known copy', () => {
    expect(movableEntry([b], new Set(), 'b', a)).toBe(b);
    expect(movableEntry([], new Set(), 'a', a)).toBe(a);
  });
});
