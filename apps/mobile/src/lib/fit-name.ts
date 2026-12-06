// Exercise names on logger v2's cards: never split a word across lines ("Dumbbel / l Bench Press" on iPhone 17, device
// check of #140). Pure, so tested; FitName (components/log-v2/fit-name.tsx) draws it.

/** One laid-out line, as onTextLayout reports it. */
export type LaidLine = { text: string };

/** Characters a line may end with at a legal break (iOS breaks after spaces, hyphens, dashes, slashes, closers). */
const BREAK_AFTER = /[\s\-‐–—/)\]}>,;:!?.]/;
/** Characters a line may start with at a legal break (iOS breaks before openers). */
const BREAK_BEFORE = /[\s([{<]/;

/**
 * Whether iOS broke a word between two lines: a line (not the last) that ends inside a word of `name`, i.e. the line
 * neither ends at a legal break point nor the next line starts at one.
 */
export function splitsWord(name: string, lines: readonly LaidLine[]): boolean {
  let at = 0;
  for (let i = 0; i < lines.length - 1; i += 1) {
    at += lines[i].text.length;
    if (at <= 0 || at >= name.length) continue;
    if (!BREAK_AFTER.test(name[at - 1]) && !BREAK_BEFORE.test(name[at])) return true;
  }
  return false;
}

/** The next, smaller scale to try (steps of 8%), never under `min`; null once at `min` (then the name ends in "…"). */
export function nextScale(scale: number, min: number): number | null {
  if (scale <= min + 1e-6) return null;
  return Math.max(min, Math.round((scale - 0.08) * 100) / 100);
}

/** What resets the fit to full size: the name, its size, its lines and the system text size. */
export function fitKey(name: string, fontSize: number, lines: number, fontScale: number): string {
  return `${name}|${fontSize}|${lines}|${fontScale}`;
}
