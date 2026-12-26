import type { DayStatus } from './food-logic';

/** What the phone knows about the coach's targets: not read yet, read (set or none), or the read failed with nothing read before. */
export type TargetsRead = 'unknown' | 'read' | 'failed';

/**
 * Food's calorie card never says what it doesn't know yet (MJ 24 Dec, pic-2).
 * - `loading`: grey shapes in place of the numbers. While the day is being read and nothing is saved for it, and while an
 *   empty day still waits for the targets. Saved food shows at once; an offline or failed day shows what it does today.
 * - `noTargetsLine`: "Your coach hasn't set targets yet" only once the targets were really read and there are none.
 * Every read ends (the app's request timeout), so 'unknown' always becomes 'read' or 'failed'.
 */
export function kcalCardWait({ dayStatus, mealCount, hasTargets, targets }: { dayStatus: DayStatus; mealCount: number; hasTargets: boolean; targets: TargetsRead }): { loading: boolean; noTargetsLine: boolean } {
  const dayWaits = dayStatus === 'loading' && mealCount === 0;
  const targetsWait = dayStatus === 'ready' && mealCount === 0 && !hasTargets && targets === 'unknown';
  return { loading: dayWaits || targetsWait, noTargetsLine: !hasTargets && targets === 'read' };
}
