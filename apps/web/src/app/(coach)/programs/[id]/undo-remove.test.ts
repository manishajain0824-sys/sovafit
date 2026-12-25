import { describe, expect, it } from 'vitest';
import { removedMessage, restoreSlot, slotToRestore, undoFailedMessage, UNDO_SECONDS } from './undo-remove';

const slot = (id: string, position: number, week = 2, day = 3) => ({ id, week, day, position, workoutId: `w-${id}`, workoutName: id });

describe('removedMessage', () => {
  it('names the workout, week and day', () => {
    expect(removedMessage('Lower A', 2, 3)).toBe('Lower A removed from Week 2, Day 3');
  });
  it('offers 5 seconds', () => expect(UNDO_SECONDS).toBe(5));
});

describe('restoreSlot', () => {
  it('puts the slot back in its old place among the others on that day', () => {
    const a = slot('a', 0);
    const b = slot('b', 1);
    const c = slot('c', 1);
    const after = restoreSlot([a, c], b);
    const order = [...after].sort((x, y) => x.position - y.position).map((s) => s.id);
    expect(order).toEqual(['a', 'b', 'c']);
    expect(after.find((s) => s.id === 'c')?.position).toBe(2);
    expect(after.find((s) => s.id === 'b')).toEqual(b);
  });
  it('moves nothing when its old place is free (after a plain Remove)', () => {
    const a = slot('a', 0);
    const c = slot('c', 2);
    const b = slot('b', 1);
    const after = restoreSlot([a, c], b);
    expect(after.find((s) => s.id === 'c')).toEqual(c);
    expect(after.find((s) => s.id === 'a')).toEqual(a);
  });
  it('goes before a workout added into its old place, and leaves other days alone', () => {
    const removed = slot('r', 1);
    const added = slot('n', 1);
    const other = slot('o', 1, 2, 4);
    const after = restoreSlot([added, other], removed);
    const order = after.filter((s) => s.day === 3).sort((x, y) => x.position - y.position).map((s) => s.id);
    expect(order).toEqual(['r', 'n']);
    expect(after.find((s) => s.id === 'o')).toEqual(other);
  });
  it('does nothing when the slot is already there (Undo twice)', () => {
    const a = slot('a', 0);
    const list = [a];
    expect(restoreSlot(list, a)).toBe(list);
  });
});

describe('undoFailedMessage', () => {
  it('names the workout and says where to add it again', () => {
    expect(undoFailedMessage('Lower A')).toBe("Couldn't put Lower A back. Add it again from the Library.");
  });
});

describe('slotToRestore', () => {
  const page = slot('a', 0, 2, 3);
  it('follows the row the database deleted, including a different place and workout', () => {
    const restored = slotToRestore(page, { week: 1, day: 5, position: 4, workoutId: 'w-new', workoutName: 'Upper B' });
    expect(restored).toEqual({ id: 'a', week: 1, day: 5, position: 4, workoutId: 'w-new', workoutName: 'Upper B' });
  });
  it('is null when nothing was deleted (already gone elsewhere)', () => {
    expect(slotToRestore(page, null)).toBeNull();
  });
  it('uses the page\'s name when the name could not be read and it is the same workout', () => {
    const restored = slotToRestore(page, { week: 2, day: 3, position: 0, workoutId: page.workoutId, workoutName: '' });
    expect(restored).toEqual(page);
  });
  it('is null rather than show a wrong or empty name', () => {
    expect(slotToRestore(page, { week: 2, day: 3, position: 0, workoutId: 'w-other', workoutName: '' })).toBeNull();
  });
});
