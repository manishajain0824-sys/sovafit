import { describe, expect, it } from 'vitest';
import { byRecentWorkout, initialChoice, lastWorkoutLabel, toggleChoice, type ChooseClient } from './choose-active';

const c = (id: string, last: string | null, joined: string, paused = false): ChooseClient => ({ id, name: id, lastWorkoutAt: last, joinedAt: joined, paused });

describe('byRecentWorkout', () => {
  it('most recent workout first, no workouts last, then newest joiner', () => {
    const sorted = byRecentWorkout([
      c('none-old', null, '2026-01-01T00:00:00Z'),
      c('mid', '2026-11-20T10:00:00Z', '2026-02-01T00:00:00Z'),
      c('none-new', null, '2026-10-01T00:00:00Z'),
      c('latest', '2026-11-28T10:00:00Z', '2026-03-01T00:00:00Z'),
    ]);
    expect(sorted.map((x) => x.id)).toEqual(['latest', 'mid', 'none-new', 'none-old']);
  });
});

describe('initialChoice', () => {
  const list = [c('a', '2026-11-28T00:00:00Z', '2026-01-01T00:00:00Z'), c('b', null, '2026-01-01T00:00:00Z', true), c('c', null, '2026-01-02T00:00:00Z')];
  it('starts from whoever is active now, capped at max', () => {
    expect(initialChoice(list, 5)).toEqual(['a', 'c']);
    expect(initialChoice(list, 1)).toEqual(['a']);
  });
  it('everyone paused: the most recently active', () => {
    expect(initialChoice(list.map((x) => ({ ...x, paused: true })), 2)).toEqual(['a', 'b']);
  });
  it('max 0: nobody', () => {
    expect(initialChoice(list, 0)).toEqual([]);
  });
});

describe('toggleChoice', () => {
  it('adds up to max and removes freely', () => {
    expect(toggleChoice(['a'], 'b', 2)).toEqual(['a', 'b']);
    expect(toggleChoice(['a', 'b'], 'c', 2)).toEqual(['a', 'b']);
    expect(toggleChoice(['a', 'b'], 'a', 2)).toEqual(['b']);
  });
});

describe('lastWorkoutLabel', () => {
  const now = Date.parse('2026-11-29T15:00:00Z');
  it('today, yesterday, a date, or none', () => {
    expect(lastWorkoutLabel('2026-11-29T01:00:00Z', now)).toBe('Last workout today');
    expect(lastWorkoutLabel('2026-11-28T23:00:00Z', now)).toBe('Last workout yesterday');
    expect(lastWorkoutLabel('2026-11-19T10:00:00Z', now)).toBe('Last workout 19 Nov');
    expect(lastWorkoutLabel(null, now)).toBe('No workouts yet');
  });
});
