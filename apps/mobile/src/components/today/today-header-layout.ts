import { space } from '@caltracker/design-tokens';

/** How far the first card sits over the bottom of the photo (TD1). */
export const CARD_OVERLAP = 74;
/** The header's height (buttons, greeting, date) before it is first measured: roughly its content at the default text size. */
export const TODAY_HEADER_ESTIMATE = 128;

/**
 * The mountain backdrop's height on Today: from the top of the screen (under the status bar) to just past the first
 * card's top, so the photo fades out under that card. It follows the header's measured height (`header`, 0 = not
 * measured yet), so the photo never makes the header taller: TODAY sits one section gap below the date on every phone
 * and on iPad (MJ, 19 Dec).
 */
export function todayBackdropHeight({ topInset, header, gap }: { topInset: number; header: number; gap: number }): number {
  return topInset + space[1] + (header > 0 ? header : TODAY_HEADER_ESTIMATE) + gap + CARD_OVERLAP;
}
