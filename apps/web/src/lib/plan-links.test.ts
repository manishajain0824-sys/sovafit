import { describe, expect, it } from 'vitest';
import { firstPlanLink, isClientAdded } from './plan-links';

const log = (...links: Array<string | null>) => ({ log_blocks: [{ log_exercises: links.map((l) => ({ planned_workout_exercise_id: l })) }] });

describe('isClientAdded', () => {
  it('counts a workout with no plan links as client-added', () => {
    expect(isClientAdded(log(null, null), new Set())).toBe(true);
  });

  it('counts a coach copy whose links resolve as client-added (shown once, on its finish day)', () => {
    expect(firstPlanLink(log(null, 'we-1', 'we-2'))).toBe('we-1');
    expect(isClientAdded(log(null, 'we-1', 'we-2'), new Set(['we-1']))).toBe(true);
  });

  it('leaves off a log whose plan was deleted (its links no longer resolve)', () => {
    expect(isClientAdded(log('we-gone'), new Set())).toBe(false);
  });
});
