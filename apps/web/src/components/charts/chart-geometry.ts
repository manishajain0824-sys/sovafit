// Layout sums for the line chart, kept apart so they can be tested without a browser (jsdom has no text layout).

/**
 * About how wide `text` draws in the site's sans font at `fontPx`: a little over half the font size per character, a
 * safe overestimate for digits and lowercase letters (an underestimate is what cut "45 mL/kg/min" off at the left).
 */
export function textWidth(text: string, fontPx: number): number {
  return Math.ceil(text.length * fontPx * 0.58);
}

/** The space left of the y-axis: the widest value label plus a gap, at least 40, at most 40% of the chart. */
export function leftPadFor(labels: readonly string[], fontPx: number, chartWidth: number): number {
  const widest = Math.max(0, ...labels.map((l) => textWidth(l, fontPx)));
  return Math.round(Math.min(Math.max(widest + 12, 40), chartWidth * 0.4));
}

/** "6 Dec: 49.9 mL/kg/min" → date "6 Dec", value "49.9 mL/kg/min" (the chart's point labels read this way). */
export function splitPointLabel(label: string): { date: string; value: string } {
  const at = label.indexOf(': ');
  return at < 0 ? { date: '', value: label } : { date: label.slice(0, at), value: label.slice(at + 2) };
}

/** Height of the band above the plot that holds the chosen point's value bubble. */
export const TIP_BAND = 52;

/**
 * Where the chosen point's value bubble goes: in the band above the plot (so it never covers a dot or the line),
 * centred over the point and pushed back inside the plot's width at either end.
 */
export function calloutBox(
  pointX: number,
  width: number,
  height: number,
  area: { left: number; right: number; top: number },
): { x: number; y: number; width: number; height: number } {
  const x = Math.min(Math.max(pointX - width / 2, area.left), area.right - width);
  return { x, y: area.top, width, height };
}

const TICK_STEPS = [1, 1.5, 2, 2.5, 5];

/**
 * Five evenly spaced round values for a chart's grid lines, holding `lo` to `hi` with a little room above and below
 * (so no dot sits on the top or bottom line). Never below zero for values that are not. `minStep`: the smallest gap
 * between lines (1 keeps weights to whole and half numbers).
 */
export function niceTicks(lo: number, hi: number, minStep = 0): number[] {
  const span = hi - lo;
  const pad = span > 0 ? span * 0.04 : Math.max(Math.abs(hi) * 0.05, 1);
  const lower = lo >= 0 ? Math.max(lo - pad, 0) : lo - pad;
  const upper = hi + pad;
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  for (let exp = Math.floor(Math.log10((upper - lower) / 4)) - 1; ; exp++) {
    for (const m of TICK_STEPS) {
      const step = m * 10 ** exp;
      if (step < minStep) continue;
      const start = Math.floor(round(lower / step)) * step;
      if (start + step * 4 >= upper) return [0, 1, 2, 3, 4].map((i) => round(start + step * i));
    }
  }
}

/** The index of the dot nearest to `x` (the earlier one when two are equally near); -1 when there are none. */
export function nearestIndex(xs: readonly number[], x: number): number {
  let best = -1;
  xs.forEach((dotX, i) => {
    if (best < 0 || Math.abs(dotX - x) < Math.abs(xs[best]! - x)) best = i;
  });
  return best;
}
