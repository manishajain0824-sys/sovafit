/**
 * Which program the Training tab's Program button names: the one running today (the latest to start when several run),
 * else the next to start, else the last to end. Null with none on the calendar: no button.
 */
export function shownProgram<T extends { startDate: string; endDate: string }>(assignments: readonly T[], today: string): T | null {
  const latest = (list: readonly T[], key: 'startDate' | 'endDate') => list.reduce<T | null>((best, a) => (!best || a[key] > best[key] ? a : best), null);
  const running = latest(assignments.filter((a) => a.startDate <= today && a.endDate >= today), 'startDate');
  if (running) return running;
  const next = assignments.filter((a) => a.startDate > today).reduce<T | null>((best, a) => (!best || a.startDate < best.startDate ? a : best), null);
  return next ?? latest(assignments, 'endDate');
}
