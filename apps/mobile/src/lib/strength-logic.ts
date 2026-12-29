// What the Progress tab shows for strength. Presentation only (no network, no React), so it is unit tested.
// The maths (estimated 1RM, warm-ups, best set) comes from @caltracker/shared.
import { addDays, diffDays, formatWeight, heaviestChart, rangeWindow, shortDate, type HeaviestSession, type LoadStyle, type StrengthPoint, type StrengthRange, type Units } from '@caltracker/shared';
import type { ChartPoint } from '@/components/charts/line-chart';

export type StrengthExercise = { exerciseId: string; name: string; points: StrengthPoint[] };
export type StrengthData = { exercises: StrengthExercise[] };

export const strengthCacheKey = (userId: string) => `caltracker.strength.${userId}`;

/** The saved series, or null when there is none or it is not readable. */
export function parseStrengthCache(raw: string | null): StrengthData | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { exercises?: unknown };
    if (!Array.isArray(v.exercises)) return null;
    const ok = (v.exercises as unknown[]).every((e) => {
      const x = e as { exerciseId?: unknown; name?: unknown; points?: unknown };
      return typeof x?.exerciseId === 'string' && typeof x.name === 'string' && Array.isArray(x.points);
    });
    return ok ? (v as StrengthData) : null;
  } catch {
    return null;
  }
}

const EPOCH = '2000-01-01';

/**
 * Chart points and texts for one exercise's sessions in the range, in the client's units: the heaviest weight per
 * session (the headline, product owner 2026-11-19), each point's readout also naming the estimated 1-rep max.
 */
export function chartModel(name: string, sessions: readonly HeaviestSession[], style: LoadStyle, units: Units, today: string, range: StrengthRange = 'all') {
  const chart = heaviestChart(name, sessions, units, style, today);
  const points = chart.points.map<ChartPoint>((p) => ({ x: diffDays(EPOCH, p.date), y: p.heaviestKg, label: p.label }));
  // 1 mo / 3 mo span their whole window (empty lead-in before the first session); All runs from the first session
  // to today.
  const window = rangeWindow(range, today);
  const xDomain: [number, number] | undefined = window
    ? [diffDays(EPOCH, window.from), diffDays(EPOCH, window.to)]
    : points.length > 0
      ? [points[0].x, diffDays(EPOCH, today)]
      : undefined;
  return {
    points,
    xDomain,
    summary: chart.summary,
    yLabel: (y: number) => formatWeight(y, units),
    xLabel: (x: number) => shortDate(addDays(EPOCH, x)),
  };
}

/** "40 lb assist × 8" may wrap before the ×, never inside "× 8" (approved 25 Dec 2026; the screen uses it for assisted rows only). */
export const keepTimesTogether = (set: string): string => set.replace(/ × (\d+)$/, ' ×\u00A0$1');
