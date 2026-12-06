// Logger v2's History chart (approved mock-up v16, Luis's reference 1 Dec 2026): one past session as weight bars on the
// left scale and reps as a line on the right scale, the top set's bar highlighted. Pure, so tested; the sheet draws it.
import type { LastResultSet } from './log-api';

export type ChartBar = {
  /** Centre x of the set's column. */
  x: number;
  /** Top of the bar; its foot is at `base`. Weightless sets get a 4 pt stub. */
  y: number;
  height: number;
  /** "135", "+25", "BW". */
  label: string;
  /** "Set 1", "↓ Drop", "W". */
  under: string;
  /** Reps dot. */
  repsY: number;
  reps: number | null;
  top: boolean;
};

export type ChartModel = {
  width: number;
  height: number;
  base: number;
  left: number;
  right: number;
  barWidth: number;
  bars: ChartBar[];
  /** Weight axis ticks (none when the session has no weight). */
  weightTicks: Array<{ y: number; label: string }>;
  repsTicks: Array<{ y: number; label: string }>;
  hasWeight: boolean;
};

const W = 330;
const H = 150;
const L = 34;
const R = 26;
const TOP = 18;
const BOTTOM = 22;

/**
 * The chart for one session's sets (warm-ups left out). `toUnit` turns kg into the shown unit; `bodyweight` labels the
 * weight as added ("+25", "BW"). Null when there is nothing to draw.
 */
export function historyChart(sets: readonly LastResultSet[], toUnit: (kg: number) => number, bodyweight: boolean, topIndex: number | null): ChartModel | null {
  const rows = sets.map((s, i) => ({ s, i })).filter(({ s }) => s.setType !== 'warmup');
  if (rows.length === 0) return null;
  const ih = H - TOP - BOTTOM;
  const weights = rows.map(({ s }) => (s.actualWeightKg !== null && s.actualWeightKg > 0 ? Math.round(toUnit(s.actualWeightKg)) : 0));
  const wmax = Math.max(10, ...weights);
  const step = wmax > 60 ? 50 : wmax > 20 ? 10 : 4;
  const wtop = Math.ceil((wmax * 1.15) / step) * step;
  const reps = rows.map(({ s }) => s.actualReps);
  const rmax = Math.max(0, ...reps.map((r) => r ?? 0));
  const rtop = Math.ceil((rmax + 2) / 4) * 4;
  const colW = (W - L - R) / rows.length;
  const barWidth = Math.max(6, Math.min(40, colW - 16));
  const wy = (v: number) => TOP + ih - (v / wtop) * ih;
  const ry = (v: number) => TOP + ih - (v / rtop) * ih;
  const hasWeight = weights.some((v) => v > 0);
  let working = 0;
  const bars = rows.map(({ s, i }, k): ChartBar => {
    const v = weights[k];
    const y = v > 0 ? wy(v) : TOP + ih - 4;
    const under = s.setType === 'drop' ? '↓ Drop' : `Set ${(working += 1)}`;
    const label = v > 0 ? (bodyweight ? `+${v}` : String(v)) : bodyweight ? 'BW' : '–';
    return { x: L + (k + 0.5) * colW, y, height: Math.max(4, TOP + ih - y), label, under, repsY: ry(s.actualReps ?? 0), reps: s.actualReps, top: i === topIndex };
  });
  return {
    width: W,
    height: H,
    base: TOP + ih,
    left: L,
    right: W - R,
    barWidth,
    bars,
    weightTicks: hasWeight ? [0, wtop / 2, wtop].map((v) => ({ y: wy(v), label: String(Math.round(v)) })) : [],
    repsTicks: [0, rtop / 2, rtop].map((v) => ({ y: ry(v), label: String(v) })),
    hasWeight,
  };
}
