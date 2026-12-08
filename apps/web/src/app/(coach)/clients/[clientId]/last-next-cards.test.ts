import { describe, expect, it } from 'vitest';
import { metaText } from './last-next-cards';

// Coach report 2026-12-08: the Last workout card said "3 exercises" (the plan) when the client logged many more.
const plan3 = { lines: [{}, {}, {}], more: 0 } as never;

describe('Last / Next workout card line', () => {
  it('a done workout counts the exercises logged, not the plan', () => {
    expect(metaText({ preview: plan3, logId: 'l1', durationS: 6240, loggedExercises: 7 })).toBe('7 exercises · 1 h 44 min');
  });
  it('a done workout with nothing counted falls back to the plan', () => {
    expect(metaText({ preview: plan3, logId: 'l1', durationS: 6240, loggedExercises: 0 })).toBe('3 exercises · 1 h 44 min');
  });
  it('a workout not done yet shows the plan', () => {
    expect(metaText({ preview: plan3, logId: null })).toBe('3 exercises');
  });
});
