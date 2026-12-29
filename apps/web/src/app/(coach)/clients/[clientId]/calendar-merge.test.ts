import { ActionRefusedError } from '@/lib/action-errors';
import { describe, expect, it } from 'vitest';
import { movableEntry, onAnyDay, withUnsaved, withoutDeleted, type UnsavedChange, goneMeanwhile } from './calendar-merge';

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

describe('withUnsaved', () => {
  type Row = typeof a;
  const movedTo = (date: string): UnsavedChange<Row> => ({ key: Symbol('move'), id: 'a', entry: { ...a, date }, show: (x) => ({ ...x, date }), saved: false });
  it('keeps a move still saving when the refresh of an earlier save has the old day', () => {
    expect(withUnsaved([a, b], [movedTo('2026-12-09')])).toEqual([{ id: 'a', date: '2026-12-09' }, b]);
  });
  it('shows the last of two moves', () => {
    expect(withUnsaved([a, b], [movedTo('2026-12-09'), movedTo('2026-12-10')])).toEqual([{ id: 'a', date: '2026-12-10' }, b]);
  });
  it('keeps an add still saving that the refresh does not have yet', () => {
    expect(withUnsaved([b], [movedTo('2026-12-09')])).toEqual([b, { id: 'a', date: '2026-12-09' }]);
  });
  it("is the server's list when nothing is saving", () => {
    expect(withUnsaved([a, b], [])).toEqual([a, b]);
  });
});

describe('onAnyDay', () => {
  const week = { start: '2026-12-07', end: '2026-12-13' };
  it('counts a workout moved off the days on screen once when the server list already has it there', () => {
    const moved = { ...a, date: '2026-12-16' };
    expect(onAnyDay([moved, b], [moved, b], week)).toEqual([moved, b]);
  });
  it('believes this page, not the server list, about a workout moved back on screen', () => {
    expect(onAnyDay([a], [{ ...a, date: '2026-12-16' }], week)).toEqual([a]);
  });
  it('adds the days beyond the screen, and nothing the screen no longer shows on its own days', () => {
    const later = { id: 'c', date: '2026-12-20' };
    expect(onAnyDay([a], [b, later], week)).toEqual([a, later]);
  });
});

describe('goneMeanwhile', () => {
  it('is only a started or removed refusal', () => {
    expect(goneMeanwhile(new ActionRefusedError('added_started'))).toBe(true);
    expect(goneMeanwhile(new ActionRefusedError('added_removed'))).toBe(true);
    expect(goneMeanwhile(new ActionRefusedError('added_save_failed'))).toBe(false);
    expect(goneMeanwhile(new Error('added_started'))).toBe(false);
  });
});
