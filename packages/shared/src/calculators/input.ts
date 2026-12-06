import { KG_PER_LB } from '../units/units';

/** Reading the calculators' number boxes: blank, a number in range, or a fixed message saying what is allowed. */

export type NumberCheck = { ok: true; value: number | null } | { ok: false; error: string };

/**
 * A typed number with any comma read the way it was meant, so the number checks only see "." decimals. The iPad's
 * docked keyboard (numbers page) has a comma key: "1,200" and "9,000" group thousands (were read as 1.2 and 9, PR
 * #211 review), "80,5" is a decimal comma. Anything else with a comma ("1,234,5", "1.200,5")
 * is left with a comma, so the caller's check rejects it as not a number. Trimmed; "" stays "".
 */
export function typedNumberText(text: string): string {
  const t = text.trim();
  if (!t.includes(',')) return t;
  // Thousands: 1–3 digits (no leading zero), then groups of exactly three ("1,200", "12,345,678", "-1,500.5").
  if (/^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(t)) return t.replace(/,/g, '');
  // One decimal comma and no point ("80,5", "0,25", ",5").
  if (/^-?\d*,\d+$|^-?\d+,$/.test(t)) return t.replace(',', '.');
  return t;
}

/** A typed decimal ("12.5", "12,5", "1,200", " 12 "): the number, null when blank, NaN when not a number. */
export function parseDecimal(text: string): number | null {
  const t = typedNumberText(text);
  if (t === '') return null;
  // No overlapping quantifiers (CodeQL js/polynomial-redos): "12", "12.5", "12." or ".5".
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(t) ? Number(t) : Number.NaN;
}

/** A kilogram range shown in pounds to 1 decimal, widened outward so a converted edge value (30 kg → 66.1 lb) stays valid. */
export function lbRange(kg: { min: number; max: number }): { min: number; max: number } {
  return { min: Math.floor((kg.min / KG_PER_LB) * 10) / 10, max: Math.ceil((kg.max / KG_PER_LB) * 10) / 10 };
}

/**
 * A typed weight in kilograms, kept inside the kilogram range: a pound value at the widened lbRange edge (66.1 lb is
 * 29.98 kg) counts as the edge itself (30 kg). The difference is under 0.05 lb, far below what a scale shows.
 */
export function weightInKg(value: number, unit: 'kg' | 'lb', kg: { min: number; max: number }): number {
  const v = unit === 'kg' ? value : value * KG_PER_LB;
  return Math.min(kg.max, Math.max(kg.min, v));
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
