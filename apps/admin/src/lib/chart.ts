export type ChartPoint = { label: string; value: number };

/** Bar positions for an inline SVG chart: equal slots, a 10% gap each side, heights against the largest value. */
export function barRects(points: readonly ChartPoint[], width: number, height: number) {
  const max = Math.max(0, ...points.map((p) => p.value));
  const slot = width / (points.length || 1);
  return points.map((p, i) => {
    const h = max > 0 ? (Math.max(0, p.value) / max) * height : 0;
    return { x: i * slot + slot * 0.1, y: height - h, width: slot * 0.8, height: h };
  });
}

/** The chart in words, for screen readers and as the line under the picture. */
export function chartSummary(title: string, points: readonly ChartPoint[]): string {
  return `${title}: ${points.length ? points.map((p) => `${p.label} ${p.value}`).join(', ') : 'no data yet'}`;
}
