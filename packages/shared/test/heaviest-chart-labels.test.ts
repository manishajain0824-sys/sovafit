import { describe, expect, it } from 'vitest';
import { heaviestChart, heaviestSessions, strengthNotesFit } from '../src/progress/heaviest';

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

describe('strengthNotesFit: a note shows only beside the number it describes', () => {
  const pt = (date: string, weightKg: number, reps: number) => ({ date, e1rmKg: weightKg, bestSet: { weightKg, reps }, heaviestSet: { weightKg, reps }, logId: date, logName: 'Legs' });
  const sessions = heaviestSessions([pt('2026-09-02', 45, 8), pt('2026-10-02', 62.5, 8), pt('2026-11-17', 50, 5)], 'weight');
  const fits = heaviestChart('Squat', sessions, 'kg', 'weight', '2026-11-19').points.map((p) => strengthNotesFit(p, sessions, 'kg', 'weight'));

  it('keeps both notes on the session they describe and drops them on the others', () => {
    expect(fits).toEqual([
      { change: false, source: false },
      { change: true, source: true },
      { change: false, source: false },
    ]);
  });

  it('goes by the number shown, so another session at the same weight keeps the change', () => {
    const again = heaviestSessions([pt('2026-09-02', 45, 8), pt('2026-10-02', 62.5, 8), pt('2026-11-17', 62.5, 3)], 'weight');
    const last = heaviestChart('Squat', again, 'kg', 'weight', '2026-11-19').points[2]!;
    expect(strengthNotesFit(last, again, 'kg')).toEqual({ change: true, source: false });
  });
});
