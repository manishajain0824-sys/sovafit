// Small pure helpers for how the chat reads on screen.

import { formatTimeOfDay } from '@caltracker/shared';

/** "2:05 pm" in a time zone. Only numbers are taken from Intl (limited locale data on Hermes). */
export function clockTime(iso: string, timeZone: string): string {
  return formatTimeOfDay(iso, timeZone);
}

/** The largest text sizes (the accessibility ones): the chat gives the words the width the extras would take. */
export const isLargeText = (fontScale: number): boolean => fontScale >= 2;

/** How large chat text may grow (chat polish drawing): the words, the small print beside them, the reactions pill. */
export const CHAT_SCALE = { words: 2.6, small: 2, pill: 1.5 } as const;

/**
 * Room for the time is kept after the last words as unseen text. When that room wrapped, the last line holds nothing
 * but (a piece of the end of) the time: it then gets a short row of its own instead of a whole line of words.
 */
export function timeWrapped(lines: readonly { text: string }[], stamp: string): boolean {
  const bare = (s: string) => s.replace(/\s/g, '');
  const last = bare(lines[lines.length - 1]?.text ?? '');
  return lines.length > 1 && last !== '' && bare(stamp).endsWith(last);
}
