import { describe, expect, it } from 'vitest';
import { isClientAdded, planLinks } from './plan-links';

const log = (...links: Array<string | null>) => ({ id: 'log-1', any_time_workout_id: null as string | null, log_blocks: [{ log_exercises: links.map((l) => ({ planned_workout_exercise_id: l })) }] });

describe('isClientAdded', () => {
  it('counts a workout with no plan links as client-added', () => {
    expect(isClientAdded(log(null, null), new Set(), new Set())).toBe(true);
  });

  it('counts a coach copy whose links resolve as client-added (shown once, on its finish day)', () => {
    expect(planLinks(log(null, 'we-1', 'we-2', 'we-1'))).toEqual(['we-1', 'we-2']);
    expect(isClientAdded(log(null, 'we-1', 'we-2'), new Set(['we-1', 'we-2']), new Set())).toBe(true);
  });

  it('keeps a copy whose first linked exercise the coach removed from the plan (any link counts)', () => {
    expect(isClientAdded(log('we-removed', 'we-2'), new Set(['we-2']), new Set())).toBe(true);
  });

  it('leaves off a log whose plan was deleted (none of its links resolve)', () => {
    expect(isClientAdded(log('we-gone', 'we-gone-2'), new Set(), new Set())).toBe(false);
  });

  it('keeps a session of a workout shared without a day when the coach took all its exercises out since', () => {
    expect(isClientAdded({ ...log('we-gone', 'we-gone-2'), any_time_workout_id: 'item' }, new Set(), new Set())).toBe(true);
  });

  it('keeps a session started from a workout the client added, even once its original is deleted', () => {
    expect(isClientAdded(log('we-gone'), new Set(), new Set(['log-1']))).toBe(true);
    expect(isClientAdded(log('we-gone'), new Set(), new Set(['log-2']))).toBe(false);
  });
});
