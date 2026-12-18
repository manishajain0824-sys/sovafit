import { describe, expect, it } from 'vitest';
import { extraWorkoutDayHref, extraWorkoutDayLine } from '../../src/metrics/notifications';

describe('extra workout day bell line (energy loop)', () => {
  it('names the client, the lower day and the workout', () => {
    expect(extraWorkoutDayLine('Sam', '2026-12-17', 'Upper body')).toBe('Sam trained on a lower day (Thu): Upper body');
  });
  it('falls back without a workout name or first name', () => {
    expect(extraWorkoutDayLine(' ', '2026-12-17', null)).toBe('A client trained on a lower day (Thu)');
  });
  it('leads to the client’s Nutrition tab, where the energy week lives', () => {
    expect(extraWorkoutDayHref('c1')).toBe('/clients/c1/nutrition');
  });
});
