import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { heaviestSessions, sessionsSince, strengthChartView, type LoadStyle, type StrengthPoint } from '@caltracker/shared';
import { StrengthChart } from './strength-chart';

const today = '2026-12-26';
const pt = (date: string, weightKg: number, reps: number): StrengthPoint => ({
  date,
  e1rmKg: Math.round(weightKg * (1 + reps / 30) * 10) / 10,
  bestSet: { weightKg, reps },
  heaviestSet: { weightKg, reps },
  logId: `log-${date}`,
  logName: 'Lower Body',
});
const html = (points: StrengthPoint[], style: LoadStyle = 'weight', name = 'Barbell Squat') => {
  const all = heaviestSessions(points, style);
  const view = strengthChartView({ name, all, inRange: sessionsSince(all, null, today), range: 'all', days: null, units: 'kg', style, today });
  return renderToStaticMarkup(<StrengthChart view={view} units="kg" />);
};
const count = (text: string, part: string) => text.split(part).length - 1;

describe('StrengthChart (Metrics › Strength › exercise)', () => {
  it('opens on the latest session: its weight, reps and day in the bubble and for a screen reader', () => {
    const out = html([pt('2026-11-26', 100, 5), pt('2026-12-14', 105, 5), pt('2026-12-21', 102.5, 8)]);
    expect(out).toContain('data-testid="strength-chart-card"');
    expect(out).toMatch(/data-testid="chart-heading"[^>]*>Heaviest per session</);
    expect(out).toMatch(/role="application"[^>]*aria-label="Barbell Squat, heaviest weight per session and estimated 1-rep max\. 3 points\./);
    expect(count(out, 'data-testid="chart-point')).toBe(3);
    expect(count(out, 'data-testid="chart-point-active"')).toBe(1);
    expect(out).toMatch(/data-testid="chart-tip"[\s\S]*102\.5 kg × 8[\s\S]*Mon 21 Dec/);
    expect(out).toMatch(/data-testid="chart-readout"[^>]*>102\.5 kg × 8, Mon 21 Dec</);
    // The key and the dashed line come together.
    expect(count(out, 'data-testid="chart-line-secondary"')).toBe(1);
    expect(out).toMatch(/data-testid="chart-key"[\s\S]*Heaviest[\s\S]*Estimated 1-rep max/);
  });

  it('an assisted lift: "least help", no dashed line and no key', () => {
    const out = html([pt('2026-11-26', 25, 8), pt('2026-12-14', 15, 8), pt('2026-12-21', 20, 8)], 'assisted', 'Assisted Pull-Up');
    expect(out).toMatch(/data-testid="chart-heading"[^>]*>Least help per session</);
    expect(out).toMatch(/aria-label="Assisted Pull-Up, least help per session\. 3 points\./);
    expect(out).not.toContain('chart-line-secondary');
    expect(out).not.toContain('chart-key');
    expect(out).not.toMatch(/heaviest/i);
    expect(out).toMatch(/data-testid="chart-readout"[^>]*>20 kg × 8, Mon 21 Dec</);
  });

  it('one session: one dot with its bubble, no line and no key', () => {
    const out = html([pt('2026-12-20', 120, 3)]);
    expect(count(out, 'data-testid="chart-point')).toBe(1);
    expect(out).toMatch(/data-testid="chart-readout"[^>]*>120 kg × 3, Sun 20 Dec</);
    expect(out).toMatch(/aria-label="Barbell Squat, heaviest weight per session\. 1 point\./);
    expect(out).not.toContain('data-testid="chart-line"');
    expect(out).not.toContain('chart-line-secondary');
    expect(out).not.toContain('chart-key');
  });
});
