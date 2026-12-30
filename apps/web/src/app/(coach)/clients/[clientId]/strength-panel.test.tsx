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

  it('writes the picked (latest) session above one chart: heaviest weight first, estimated 1-rep max second', () => {
    const html = renderToStaticMarkup(
      <StrengthPanel data={[{ exerciseId: 'sq', name: 'Barbell Squat', points: [pt('2026-09-02', 45, 8), pt('2026-11-17', 62.5, 8)] }]} units="kg" />,
    );
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    // The change since the first session and the set behind the best estimate sit beside the names.
    expect(text).toContain('Heaviest weight kg · +17.5 kg since 2 Sep 17 Nov: 62.5 kg × 8');
    expect(text).toContain('Estimated 1-rep max dashed line · from 62.5 kg × 8 79.2 kg');
    // A number on each dot.
    expect(html).toMatch(/>45<\/text>[\s\S]*>62\.5<\/text>/);
    expect(html).toContain('heaviest weight per session and estimated 1-rep max');
    expect(html).not.toMatch(/est\. max\b|estimated one-rep max over time/);
  });

  it('writes the grey notes about the picked day, not the best one', () => {
    const html = renderToStaticMarkup(
      <StrengthPanel data={[{ exerciseId: 'sq', name: 'Barbell Squat', points: [pt('2026-09-02', 45, 8), pt('2026-10-02', 62.5, 8), pt('2026-11-17', 50, 5)] }]} units="kg" />,
    );
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('Heaviest weight kg · +5 kg since 2 Sep 17 Nov: 50 kg × 5');
    expect(text).toContain('Estimated 1-rep max dashed line · from 50 kg × 5 58.3 kg');
  });

  it('says "least help" for an assisted exercise, with the session that needed the least', () => {
    const html = renderToStaticMarkup(
      <StrengthPanel
        data={[{ exerciseId: 'ap', name: 'Assisted Pull-Up', points: [pt('2026-09-02', 25, 8), pt('2026-10-02', 15, 8), pt('2026-11-17', 20, 8)] }]}
        units="kg"
      />,
    );
    expect(html).toContain('Least help');
    expect(html).toContain('20 kg assist × 8');
    expect(html).toContain('−5 kg assist since 2 Sep');
    // No dashed line for an assisted lift: the row says why, as before.
    expect(html).not.toContain('dashed line');
    expect(html).toContain('data-testid="strength-e1rm"');
    expect(html).toContain('Assisted Pull-Up, least help per session');
    expect(html).not.toMatch(/heaviest (weight|yet|\d)/i);
  });

  it('says when there is nothing to chart', () => {
    expect(renderToStaticMarkup(<StrengthPanel data={[]} units="kg" />)).toContain('No lifts to chart yet');
  });
});
