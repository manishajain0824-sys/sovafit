// Exercise names on logger v2's cards: never split a word across lines ("Dumbbel / l Bench Press" on iPhone 17, device
// check of #140). Pure, so tested; FitName (components/log-v2/fit-name.tsx) draws it.

/** One laid-out line, as onTextLayout reports it. */
export type LaidLine = { text: string };

/**
 * Whether iOS broke a word between two lines: a line (not the last) that ends inside a word of `name`, i.e. neither
 * the line ends in whitespace nor the next line starts at a word's start.
 */
export function splitsWord(name: string, lines: readonly LaidLine[]): boolean {
  let at = 0;
  for (let i = 0; i < lines.length - 1; i += 1) {
    at += lines[i].text.length;
    if (at <= 0 || at >= name.length) continue;
    const before = name[at - 1];
    const after = name[at];
    if (!/\s|-/.test(before) && !/\s/.test(after)) return true;
  }
  return false;
}

/** The next, smaller scale to try (steps of 8%), never under `min`; null once at `min` (then the name ends in "…"). */
export function nextScale(scale: number, min: number): number | null {
  if (scale <= min + 1e-6) return null;
  return Math.max(min, Math.round((scale - 0.08) * 100) / 100);
}
