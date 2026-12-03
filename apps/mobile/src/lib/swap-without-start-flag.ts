// The switch for "swap today's workout without starting it" (#168, head coach's request, 2 Dec 2026).
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team): the same check, list and phone cache
// as logger v2 (useInternalAccount in logger-v2-flag.ts: public.analytics_internal(), which compares SHA-256 hashes of
// the signed-in email; no address is ever in the app). Every other client keeps the swap as it was before #168: a pick
// in the Swap sheet starts that workout at once, the cards are the old ones, and nothing reads or writes planned_swaps.
// - SWAP_WITHOUT_START_EVERYONE = true gives it to every client: a one-line over-the-air update, no build, no migration.
//   On for everyone since 3 Dec 2026; the old swap path goes in a follow-up.
import { useInternalAccount } from './logger-v2-flag';

/** Every client gets swap-without-start (not only internal accounts). On since 3 Dec 2026; false rolls it back: one OTA. */
export const SWAP_WITHOUT_START_EVERYONE = true;

/** Whether a pick in the Swap sheet only changes today's card (stored, with Undo) instead of starting the workout. */
export function swapWithoutStartOn({ everyone, internal }: { everyone: boolean; internal: boolean }): boolean {
  return everyone || internal;
}

/**
 * Whether a pick in the Swap sheet starts the workout at once: always when no planned workout is being swapped (Log a
 * workout), and for a planned one only while the switch is off (the behaviour before #168).
 */
export function swapPickStarts({ withoutStart, swappingPlanned }: { withoutStart: boolean; swappingPlanned: boolean }): boolean {
  return !(withoutStart && swappingPlanned);
}

/** Whether swap-without-start is on for the signed-in user now (false while their internal answer is unknown). */
export function useSwapWithoutStart(): boolean {
  return swapWithoutStartOn({ everyone: SWAP_WITHOUT_START_EVERYONE, internal: useInternalAccount() });
}
