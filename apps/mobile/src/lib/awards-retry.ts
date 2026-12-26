// The Done card on Today shows "N new bests" once the server has saved the award, about 5 s after finish: until then
// the read answers null, so the card asks again a few times (growing gaps) for a workout finished moments ago.

/** Waits before the 2nd, 3rd ... read (about a minute in all). */
export const AWARD_RETRY_GAPS_MS = [3000, 6000, 10_000, 15_000, 20_000] as const;
/** A workout finished longer ago than this is never asked about again (its award is already there or never will be). */
export const AWARD_RETRY_WINDOW_MS = 3 * 60_000;

/** How long to wait before read number `attempt` + 1 (attempt 0 is the first read), or null: stop asking. */
export function awardRetryDelayMs(finishedAt: string | null, nowMs: number, attempt: number): number | null {
  const gap = AWARD_RETRY_GAPS_MS[attempt];
  if (gap === undefined || !finishedAt) return null;
  const age = nowMs - Date.parse(finishedAt);
  // The finish time is the server's: a phone clock a little behind makes it look like the future, and that still counts.
  return Number.isNaN(age) || Math.abs(age) > AWARD_RETRY_WINDOW_MS ? null : gap;
}
