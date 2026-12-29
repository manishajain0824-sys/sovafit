import { describe, expect, it } from 'vitest';
import { heaviestChart, heaviestSessions } from '../src/progress/heaviest';

describe('heaviestChart: the numbers written on the chart', () => {
  it('carries the set, the dot number and the estimate as shown', () => {
    const sessions = heaviestSessions(
      [{ date: '2026-12-28', e1rmKg: 44.4, bestSet: { weightKg: 31.75, reps: 12 }, heaviestSet: { weightKg: 36.29, reps: 5 }, logId: 'a', logName: 'Arms' }],
      'weight',
    );
    const [p] = heaviestChart('Barbell Curl', sessions, 'lb', 'weight', '2026-12-29').points;
    expect(p).toMatchObject({ day: '28 Dec', set: '80 lb × 5', heaviest: '80', e1rm: '98' });
  });
});
