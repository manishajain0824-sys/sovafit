import { describe, expect, it } from 'vitest';
import { coachHealth, coachWeekLabel } from './coach-health';

describe('coachHealth', () => {
  it('uses Active / Going quiet / Inactive', () => {
    expect(['good', 'quiet', 'inactive', 'unknown'].map((t) => coachHealth(t).label)).toEqual(['Active', 'Going quiet', 'Inactive', 'Inactive']);
  });
});

describe('coachWeekLabel', () => {
  const week = { workouts_built_week: 0, workouts_assigned_week: 0, programs_assigned_week: 0, clients_assigned_week: 0 };
  it('counts library workouts built; nothing assigned shows no client count', () => {
    expect(coachWeekLabel({ ...week, workouts_built_week: 1 })).toBe('1 built · 0 assigned');
  });
  it('counts calendar workouts and programs as assigned, with the clients they went to', () => {
    expect(coachWeekLabel({ workouts_built_week: 4, workouts_assigned_week: 6, programs_assigned_week: 0, clients_assigned_week: 3 }))
      .toBe('4 built · 6 assigned (3 clients)');
    expect(coachWeekLabel({ ...week, workouts_assigned_week: 1, programs_assigned_week: 1, clients_assigned_week: 1 }))
      .toBe('0 built · 2 assigned (1 client)');
  });
});
