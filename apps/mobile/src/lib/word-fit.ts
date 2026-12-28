import { isLargeText } from './large-text';

/**
 * About how wide a letter of our bold sans is, as a share of its font size. On the wide side, so a word is never
 * thought narrower than it is drawn.
 */
function letterWidth(letter: string): number {
  if (/[mwMW@%]/.test(letter)) return 0.98;
  if (/[iljtfrI.,:;'’!|()]/.test(letter)) return 0.42;
  return /[A-Z0-9&]/.test(letter) ? 0.74 : 0.64;
}

/**
 * The text size (as a scale) at which the longest word still fits its line, for a text of several words at large text:
 * past it the phone breaks inside the word ("Coachi/ng"). Undefined when nothing needs to change: at normal sizes, and
 * whenever every word fits as it is. Never below 1, the size everybody else sees.
 */
export function longWordMaxScale(words: string, fontSize: number, lineWidth: number, fontScale: number): number | undefined {
  if (!isLargeText(fontScale) || !(lineWidth > 0) || !(fontSize > 0)) return undefined;
  const widest = Math.max(0, ...words.split(/[\s-]+/).map((word) => [...word].reduce((sum, letter) => sum + letterWidth(letter), 0)));
  const fits = lineWidth / (widest * fontSize);
  return fits >= fontScale ? undefined : Math.max(1, Math.floor(fits * 100) / 100);
}
