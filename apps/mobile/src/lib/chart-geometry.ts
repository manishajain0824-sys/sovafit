// Layout sums for the app's line chart (components/charts/line-chart.tsx), kept apart so they can be unit tested.

/**
 * About how wide `text` draws in the app's system font at `fontPx`: a little over half the font size per character, a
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

const GAP = 10;

/**
 * Where the chosen point's value bubble goes: centred above the point, pushed back inside the plot at either end, and
 * below the point when the top of the chart has no room for it.
 */
export function calloutBox(
  point: { x: number; y: number },
  width: number,
  height: number,
  area: { left: number; right: number; top: number },
): { x: number; y: number; width: number; height: number } {
  const x = Math.min(Math.max(point.x - width / 2, area.left), area.right - width);
  const above = point.y - GAP - height;
  const y = above >= area.top ? above : point.y + GAP;
  return { x, y, width, height };
}
