// One reader for a typed decimal number (a weight, reps, a distance), used by the phone's set boxes and the coach's
// web logger so both accept the same text. Pure.

/**
 * What was typed as a number: a dot or a comma is the decimal mark ("62,5" is 62.5). Blank is null (no value);
 * anything that isn't a plain non-negative decimal is undefined. A comma before exactly three digits ("1,250") could
 * be 1.25 or 1250, so it is refused rather than guessed; a second separator ("1,200.5", "1.200,5") also fails.
 */
export function parseDecimalText(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  if (/^\d+,\d{3}$/.test(t)) return undefined;
  const dotted = t.replace(',', '.');
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(dotted)) return undefined;
  return Number(dotted);
}
