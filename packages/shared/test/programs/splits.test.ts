import { describe, expect, it } from 'vitest';
import { MOVEMENT_PATTERNS, type MovementPattern } from '../../src/exercises/patterns';
import { SPLIT_TEMPLATES, pickSplit, type Experience, type SplitDay, type SplitGoal } from '../../src/programs/splits';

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

  // squat, hinge, lunge, h push, v push, h pull, v pull, carry, core
  it.each([
    ['full_2', [1, 2, 1, 1, 1, 1, 1, 1, 1]],
    ['full_3', [2, 2, 2, 2, 1, 1, 2, 1, 2]],
    ['ulf_3', [1, 2, 2, 1, 2, 1, 2, 1, 1]],
    ['ppl_3', [1, 1, 1, 1, 1, 1, 1, 1, 2]],
    ['ul_4', [2, 2, 2, 2, 2, 2, 2, 1, 1]],
    ['ppl_6', [2, 2, 2, 2, 2, 2, 2, 2, 4]],
  ] as const)('%s slots per pattern', (id, counts) => {
    expect(MOVEMENT_PATTERNS.filter((p) => p !== 'isolation').map((p) => count(SPLIT_TEMPLATES[id].days, [p]))).toEqual(counts);
  });

  it('gives as many days as asked, or nothing', () => {
    for (const days of [2, 3, 4, 6]) expect(pickSplit(days, 'intermediate', 'general')!.days).toHaveLength(days);
    for (const days of [0, Number.NaN, 1, 2.5, 5, 7, 8]) expect(pickSplit(days, 'advanced', 'muscle'), String(days)).toBeNull();
  });

  it('treats an unknown experience as a beginner, and an unknown goal as general', () => {
    const unknown = 'expert' as Experience;
    expect(pickSplit(3, unknown, 'muscle')!.id).toBe('full_3');
    expect(pickSplit(6, unknown, 'muscle')).toBeNull();
    expect(pickSplit(3, 'advanced', 'other' as SplitGoal)!.id).toBe('ulf_3');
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
