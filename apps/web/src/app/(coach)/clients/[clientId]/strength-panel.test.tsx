import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StrengthPoint } from '@caltracker/shared';
import { StrengthPanel } from './strength-panel';

const pt = (date: string, weightKg: number, reps: number): StrengthPoint => ({
  date,
  e1rmKg: Math.round(weightKg * (1 + reps / 30) * 10) / 10,
  bestSet: { weightKg, reps },
  heaviestSet: { weightKg, reps },
  logId: `log-${date}`,
  logName: 'Lower Body',
});

describe('StrengthPanel', () => {
  // The panel reads the coach's today; pin the clock so the dates read the same every year.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-19T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('headlines the heaviest weight with the estimated 1-rep max second, like Metrics › Strength', () => {
    const html = renderToStaticMarkup(
      <StrengthPanel data={[{ exerciseId: 'sq', name: 'Barbell Squat', points: [pt('2026-09-02', 45, 8), pt('2026-11-17', 62.5, 8)] }]} units="kg" />,
    );
    expect(html).toContain('Heaviest weight 62.5 kg · +17.5 kg since 2 Sep');
    expect(html).toContain('Est. 1-rep max 79.2 kg · From 62.5 kg × 8');
    expect(html).toContain('heaviest weight per session and estimated 1-rep max');
    expect(html).not.toMatch(/est\. max\b|estimated one-rep max over time/);
  });

  it('says "least help" for an assisted exercise, with the session that needed the least', () => {
    const html = renderToStaticMarkup(
      <StrengthPanel
        data={[{ exerciseId: 'ap', name: 'Assisted Pull-Up', points: [pt('2026-09-02', 25, 8), pt('2026-10-02', 15, 8), pt('2026-11-17', 20, 8)] }]}
        units="kg"
      />,
    );
    expect(html).toContain('Least help 15 kg assist');
    expect(html).toContain('Assisted Pull-Up, least help per session');
    expect(html).not.toMatch(/heaviest (weight|yet|\d)/i);
  });

  it('says when there is nothing to chart', () => {
    expect(renderToStaticMarkup(<StrengthPanel data={[]} units="kg" />)).toContain('No lifts to chart yet');
  });
});
