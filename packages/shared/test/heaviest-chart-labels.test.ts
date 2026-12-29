import { describe, expect, it } from 'vitest';
import { heaviestChart, heaviestSessions, strengthNotes } from '../src/progress/heaviest';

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

describe('strengthNotes: the grey notes describe the picked day', () => {
  const pt = (date: string, weightKg: number, reps: number) => ({ date, e1rmKg: weightKg, bestSet: { weightKg, reps }, heaviestSet: { weightKg, reps }, logId: date, logName: 'Legs' });
  const notes = (points: ReturnType<typeof pt>[], i: number, style: 'weight' | 'assisted' = 'weight') => strengthNotes(heaviestSessions(points, style), i, 'kg', style, '2026-11-19');
  const squat = [pt('2026-09-02', 45, 8), pt('2026-10-02', 62.5, 8), pt('2026-11-17', 50, 5)];

  it('compares the picked day with the range\'s first session and names its own estimate\'s set, when it is not the best', () => {
    expect(notes(squat, 2)).toEqual({ change: '+5 kg since 2 Sep', source: 'from 50 kg × 5' });
    expect(notes(squat, 1)).toEqual({ change: '+17.5 kg since 2 Sep', source: 'from 62.5 kg × 8' });
  });

  it('has no change to give on the first session', () => {
    expect(notes(squat, 0)).toEqual({ change: null, source: 'from 45 kg × 8' });
  });

  it('says when the weight is the same as, or under, the first session', () => {
    expect(notes([pt('2026-09-02', 45, 8), pt('2026-10-02', 45, 6), pt('2026-11-17', 40, 8)], 1).change).toBe('No change since 2 Sep');
    expect(notes([pt('2026-09-02', 45, 8), pt('2026-11-17', 40, 8)], 1).change).toBe('−5 kg since 2 Sep');
  });

  it('has no source for a day with no estimate', () => {
    expect(notes([pt('2026-09-02', 45, 8), pt('2026-11-17', 50, 15)], 1)).toEqual({ change: '+5 kg since 2 Sep', source: null });
  });

  it('keeps the assisted direction: less help reads as help taken off', () => {
    const help = [pt('2026-09-02', 25, 8), pt('2026-10-02', 15, 8), pt('2026-11-17', 30, 8)];
    expect(notes(help, 1, 'assisted')).toEqual({ change: '−10 kg assist since 2 Sep', source: null });
    expect(notes(help, 2, 'assisted').change).toBe('+5 kg assist since 2 Sep');
  });
});
