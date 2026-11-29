import { describe, expect, it } from 'vitest';
import { lastAndNextWorkout } from '../../src/dates/last-next-workout';

const TODAY = '2026-11-28';
const w = (id: string, date: string, done = false) => ({ id, date, done });

describe('lastAndNextWorkout', () => {
  it('is empty with no workouts', () => {
    expect(lastAndNextWorkout([], TODAY)).toEqual({ last: null, next: null });
  });

  it('last is the most recent past workout, done or missed; next the first from today on', () => {
    const list = [w('a', '2026-11-20', true), w('b', '2026-11-23'), w('c', '2026-12-01'), w('d', '2026-12-05')];
    const { last, next } = lastAndNextWorkout(list, TODAY);
    expect(last?.id).toBe('b');
    expect(next?.id).toBe('c');
  });

  it('does not depend on the order of the list', () => {
    const list = [w('d', '2026-12-05'), w('b', '2026-11-23', true), w('c', '2026-12-01'), w('a', '2026-11-20')];
    expect(lastAndNextWorkout(list, TODAY)).toMatchObject({ last: { id: 'b' }, next: { id: 'c' } });
  });

  it("today's workout not yet done is next (not missed); once done it is the last one", () => {
    expect(lastAndNextWorkout([w('t', TODAY)], TODAY)).toMatchObject({ last: null, next: { id: 't' } });
    expect(lastAndNextWorkout([w('t', TODAY, true)], TODAY)).toMatchObject({ last: { id: 't' }, next: null });
  });

  it('a done workout on a later day (logged early) is neither last nor next', () => {
    expect(lastAndNextWorkout([w('f', '2026-11-30', true)], TODAY)).toEqual({ last: null, next: null });
  });

  it('only history: next is null; only plans: last is null', () => {
    expect(lastAndNextWorkout([w('p', '2026-11-01', true)], TODAY)).toMatchObject({ last: { id: 'p' }, next: null });
    expect(lastAndNextWorkout([w('n', '2026-12-09')], TODAY)).toMatchObject({ last: null, next: { id: 'n' } });
  });

  it('two on the same past day: the done one is the last; otherwise the later in the list', () => {
    expect(lastAndNextWorkout([w('x', '2026-11-27', true), w('y', '2026-11-27')], TODAY).last?.id).toBe('x');
    expect(lastAndNextWorkout([w('y', '2026-11-27'), w('x', '2026-11-27', true)], TODAY).last?.id).toBe('x');
    expect(lastAndNextWorkout([w('x', '2026-11-27'), w('y', '2026-11-27')], TODAY).last?.id).toBe('y');
  });

  it('two done on the same day: the one finished later is the last, whatever the list order', () => {
    const early = { id: 'e', date: '2026-11-27', done: true, finishedAt: '2026-11-27T08:00:00Z' };
    const late = { id: 'l', date: '2026-11-27', done: true, finishedAt: '2026-11-27T18:00:00Z' };
    expect(lastAndNextWorkout([late, early], TODAY).last?.id).toBe('l');
    expect(lastAndNextWorkout([early, late], TODAY).last?.id).toBe('l');
  });

  it('two on the same upcoming day: the first in the list (the calendar order) is next', () => {
    expect(lastAndNextWorkout([w('x', '2026-11-29'), w('y', '2026-11-29')], TODAY).next?.id).toBe('x');
  });

  it('keeps the caller’s extra fields', () => {
    const { next } = lastAndNextWorkout([{ id: 'n', date: '2026-12-01', done: false, name: 'Push' }], TODAY);
    expect(next?.name).toBe('Push');
  });
});
