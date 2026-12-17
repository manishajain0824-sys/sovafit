export type ChartPoint = { label: string; value: number };

/** Each bar's height as a share (0 to 1) of the largest value. */
export function barShares(points: readonly ChartPoint[]): number[] {
  const max = Math.max(0, ...points.map((p) => p.value));
  return points.map((p) => (max > 0 ? Math.max(0, p.value) / max : 0));
}

/** The chart in words, for screen readers and as the line under the picture. */
export function chartSummary(title: string, points: readonly ChartPoint[]): string {
  return `${title}: ${points.length ? points.map((p) => `${p.label} ${p.value}`).join(', ') : 'no data yet'}`;
}
