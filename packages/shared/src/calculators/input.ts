/** Reading the calculators' number boxes: blank, a number in range, or a fixed message saying what is allowed. */

export type NumberCheck = { ok: true; value: number | null } | { ok: false; error: string };

/** A typed decimal ("12.5", "12,5", " 12 "): the number, null when blank, NaN when not a number. */
export function parseDecimal(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  return /^\d*\.?\d+$|^\d+\.$/.test(t) ? Number(t) : Number.NaN;
}

/**
 * Checks one box. `what` names the value in the message ("Age"), `unit` follows the range ("mm"). Blank is fine when
 * the box is optional (value null), else "Enter …". Messages are fixed copy (never the typed text).
 */
export function checkNumber(
  text: string,
  { what, min, max, unit = '', required = true, whole = false }: { what: string; min: number; max: number; unit?: string; required?: boolean; whole?: boolean },
): NumberCheck {
  const v = parseDecimal(text);
  const range = `${min}–${max}${unit ? ` ${unit}` : ''}`;
  if (v === null) return required ? { ok: false, error: `Enter ${what.toLowerCase()} (${range}).` } : { ok: true, value: null };
  if (Number.isNaN(v)) return { ok: false, error: `${what} must be a number.` };
  if (whole && !Number.isInteger(v)) return { ok: false, error: `${what} must be a whole number.` };
  if (v < min || v > max) return { ok: false, error: `${what} must be ${range}.` };
  return { ok: true, value: v };
}
