import { describe, expect, it } from 'vitest';
import { MOVEMENT_PATTERNS, type MovementPattern } from '../../src/exercises/patterns';
import { SPLIT_TEMPLATES, pickSplit, type SplitDay } from '../../src/programs/splits';

const count = (days: readonly SplitDay[], patterns: MovementPattern[]) => days.flatMap((d) => d.slots).filter((s) => patterns.includes(s)).length;
const push = (d: readonly SplitDay[]) => count(d, ['horizontal_push', 'vertical_push']);
const pull = (d: readonly SplitDay[]) => count(d, ['horizontal_pull', 'vertical_pull']);

describe('split templates', () => {
  it.each(Object.values(SPLIT_TEMPLATES))('$id is an unsigned draft that balances push with pull', ({ id, days, signedOff }) => {
    expect(signedOff, id).toBe(false);
    expect(push(days)).toBe(pull(days));
    expect(Math.abs(count(days, ['squat', 'lunge']) - 2 * count(days, ['hinge']))).toBeLessThanOrEqual(2);
    // A day that trains both push and pull trains them evenly.
    for (const d of days) if (push([d]) && pull([d])) expect(push([d])).toBe(pull([d]));
  });

  it.each(Object.values(SPLIT_TEMPLATES))('$id trains every movement in the week', ({ days }) => {
    const missing = MOVEMENT_PATTERNS.filter((p) => p !== 'isolation' && count(days, [p]) === 0);
    expect(missing).toEqual([]);
  });

  it('picks by days, experience and goal', () => {
    expect(pickSplit(2, 'advanced', 'strength')!.id).toBe('full_2');
    expect(pickSplit(3, 'beginner', 'muscle')!.id).toBe('full_3');
    expect(pickSplit(3, 'intermediate', 'muscle')!.id).toBe('ulf_3');
    expect(pickSplit(3, 'advanced', 'muscle')!.id).toBe('ppl_3');
    expect(pickSplit(4, 'beginner', 'general')!.id).toBe('ul_4');
    expect(pickSplit(6, 'advanced', 'muscle')!.id).toBe('ppl_6');
    expect(pickSplit(6, 'beginner', 'muscle')).toBeNull();
    expect(pickSplit(5, 'advanced', 'muscle')).toBeNull();
  });
});
