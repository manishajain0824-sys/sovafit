// Shared barcodes: the rules a food must pass before other people see it (the owner's five rules, 30 Dec 2026), and the words
// for a food that waits. The database applies the same rules and decides (private.community_food_reasons); both run the
// cases listed in supabase/tests/community_foods.test.sql, so they cannot drift apart. Pure rules only: no I/O here.
import { isValidBarcode } from './food-client';

/** Why a food is not shared yet. The order is the order they are shown in. */
export const COMMUNITY_HOLD_REASONS = ['calories_high', 'macros_over', 'calories_mismatch', 'barcode', 'name_length', 'name_contact', 'clash', 'reported_before'] as const;
export type CommunityHoldReason = (typeof COMMUNITY_HOLD_REASONS)[number];

/** Per 100 g. */
export type CommunityNumbers = { kcal: number; protein: number; carbs: number; fat: number };

export const COMMUNITY_KCAL_MAX = 900;
export const COMMUNITY_MACROS_MAX = 100;
const KCAL_SLACK = 25;
const KCAL_SLACK_SHARE = 0.2;
const CLASH_SHARE = 0.2;
// Below these, a difference is label rounding (0.1 g of fat against 0.2 g), not another food.
const CLASH_MIN_KCAL = 5;
const CLASH_MIN_GRAMS = 1;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Calories from protein, carbs and fat: 4, 4 and 9 kcal per gram. */
export const macroCalories = (n: CommunityNumbers): number => round2(4 * n.protein + 4 * n.carbs + 9 * n.fat);

/** The check digit of a barcode padded to 14 digits: the digits weigh 3, 1, 3, ... and the total ends in 0. */
function checkDigitOk(code14: string): boolean {
  if (!/[1-9]/.test(code14)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) sum += Number(code14[i]) * (i % 2 === 0 ? 3 : 1);
  return sum % 10 === 0;
}

/** A short UPC-E code (8 digits starting with 0) written out as the UPC-A it stands for. */
function expandUpcE(code: string): string {
  const d = code.slice(1, 7);
  const last = d[5]!;
  const middle = last <= '2' ? `${d.slice(0, 2)}${last}0000${d.slice(2, 5)}` : last === '3' ? `${d.slice(0, 3)}00000${d.slice(3, 5)}` : last === '4' ? `${d.slice(0, 4)}00000${d[4]}` : `${d.slice(0, 5)}0000${last}`;
  return `0${middle}${code[7]}`;
}

/**
 * The one key a barcode is shared under: 14 digits, zeros in front. A US pack reads as 12 digits on one phone and 13 on another,
 * and a small pack's short code stands for a long one: all three are the same food.
 */
export function communityBarcodeKey(code: string): string | null {
  if (!isValidBarcode(code)) return null;
  if (code.length === 8 && code[0] === '0') {
    const long = expandUpcE(code).padStart(14, '0');
    if (checkDigitOk(long)) return long;
  }
  return code.padStart(14, '0');
}

/** 8 to 14 digits with a correct check digit. */
export function isRealBarcode(code: string): boolean {
  const key = communityBarcodeKey(code);
  return key !== null && checkDigitOk(key);
}

const DIGIT = '[0-9\\u0660-\\u0669\\u06F0-\\u06F9\\u0966-\\u096F]';
// Invisible characters that can split a word or a number: taken out before looking.
const INVISIBLE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;
const CONTACT: readonly RegExp[] = [
  // Control and direction-changing characters never belong in a food name.
  // eslint-disable-next-line no-control-regex
  /[\u0001-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/,
  /@/,
  /:\/\/|https?:|www\./,
  /[a-z0-9]\.(com|net|org|info|biz|co|in|app|io|me|uk|us|link|shop|store|online|site|xyz|ly|gl|gg|ru|cn|br|tr|de|fr|es)([^a-z]|$)/,
  new RegExp(`(${DIGIT}[\\s().+-]*){7}`),
  /(^|[^a-z])(whats ?app|telegram|instagram|insta|snapchat|facebook|tiktok|gmail|e-?mail|phone|call me|call us|text me|dm me|dm us)([^a-z]|$)/,
];

/** A link, an address, a phone number or an invitation to get in touch. */
export function nameHasContact(name: string): boolean {
  const plain = name.normalize('NFKC').replace(INVISIBLE, '').toLowerCase();
  return CONTACT.some((r) => r.test(plain));
}

/** 2 to 80 characters, two of them letters. */
export function nameLengthOk(name: string): boolean {
  const t = name.trim();
  const length = [...t].length;
  return length >= 2 && length <= 80 && (t.match(/\p{L}/gu) ?? []).length >= 2;
}

const apart = (a: number, b: number, least: number) => Math.abs(a - b) > least && Math.abs(a - b) > CLASH_SHARE * Math.max(a, b);

/** The numbers differ by over 20% (of the larger one) from the food already shared for this barcode. */
export const communityNumbersClash = (a: CommunityNumbers, b: CommunityNumbers): boolean =>
  apart(a.kcal, b.kcal, CLASH_MIN_KCAL) || apart(a.protein, b.protein, CLASH_MIN_GRAMS) || apart(a.carbs, b.carbs, CLASH_MIN_GRAMS) || apart(a.fat, b.fat, CLASH_MIN_GRAMS);

/** Everything that stops a food from being shared at once; empty = it can be. `shared` = the food already shared for the barcode. */
export function communityHoldReasons(name: string, barcode: string, n: CommunityNumbers, shared?: CommunityNumbers | null): CommunityHoldReason[] {
  const out: CommunityHoldReason[] = [];
  if (!(n.kcal >= 0 && n.kcal <= COMMUNITY_KCAL_MAX)) out.push('calories_high');
  if (round2(n.protein + n.carbs + n.fat) > COMMUNITY_MACROS_MAX) out.push('macros_over');
  const made = macroCalories(n);
  if (Math.abs(n.kcal - made) > Math.max(KCAL_SLACK, KCAL_SLACK_SHARE * made)) out.push('calories_mismatch');
  if (!isRealBarcode(barcode)) out.push('barcode');
  if (!nameLengthOk(name)) out.push('name_length');
  if (nameHasContact(name)) out.push('name_contact');
  if (shared && communityNumbersClash(n, shared)) out.push('clash');
  return out;
}

// ---- Words ---------------------------------------------------------------------------------------------------------

const isReason = (v: unknown): v is CommunityHoldReason => (COMMUNITY_HOLD_REASONS as readonly unknown[]).includes(v);

/** The server's reasons, in order; anything this version does not know is left out. */
export function parseHoldReasons(v: unknown): CommunityHoldReason[] {
  const got = Array.isArray(v) ? v.filter(isReason) : [];
  return COMMUNITY_HOLD_REASONS.filter((r) => got.includes(r));
}

const NUMBER_REASONS: readonly CommunityHoldReason[] = ['calories_high', 'macros_over', 'calories_mismatch', 'clash'];
const whole = (n: number) => String(Math.round(n));
const oneDp = (n: number) => String(Math.round(n * 10) / 10);

/** One plain line per reason ("Why it is waiting"). */
export function holdReasonLine(reason: CommunityHoldReason, n: CommunityNumbers): string {
  switch (reason) {
    case 'calories_high':
      return `You typed ${whole(n.kcal)} kcal per 100 g. No food has more than ${COMMUNITY_KCAL_MAX}.`;
    case 'macros_over':
      return `Protein, carbs and fat add up to ${oneDp(n.protein + n.carbs + n.fat)} g in 100 g.`;
    case 'calories_mismatch':
      return `Protein, carbs and fat add up to about ${whole(macroCalories(n))} kcal. You typed ${whole(n.kcal)}.`;
    case 'barcode':
      return "The barcode's last digit doesn't match the others.";
    case 'name_length':
      return 'The name needs 2 to 80 letters.';
    case 'name_contact':
      return 'The name looks like it has a link or contact details in it.';
    case 'clash':
      return 'Someone already shared this barcode with different numbers.';
    case 'reported_before':
      return 'A food shared for this barcode was reported before.';
  }
}

/** The line under "Saved for you. Not shared yet." */
export function holdSummary(reasons: readonly CommunityHoldReason[]): string {
  const first = reasons[0];
  const why =
    first === 'clash' ? 'The numbers are different from the ones already shared'
    : first === 'barcode' ? "The barcode doesn't look right"
    : first === 'name_length' || first === 'name_contact' ? 'The name needs a look'
    : first === 'reported_before' || first === undefined ? 'This barcode needs a look'
    : 'The numbers do not add up';
  return `${why}, so the Sovafit team will look first. You can use it now.`;
}

/** What the writer can put right themselves: the numbers, the name, or nothing. */
export const holdFix = (reasons: readonly CommunityHoldReason[]): 'Check my numbers' | 'Check the name' | null =>
  reasons.some((r) => NUMBER_REASONS.includes(r)) ? 'Check my numbers' : reasons.some((r) => r === 'name_length' || r === 'name_contact') ? 'Check the name' : null;

// ---- Reports -------------------------------------------------------------------------------------------------------

export const COMMUNITY_REPORT_REASONS = [
  { key: 'numbers', label: 'The numbers are wrong' },
  { key: 'different_food', label: 'This is a different food' },
  { key: 'rude_spam', label: 'The name is rude or spam' },
  { key: 'other', label: 'Something else' },
] as const;
export type CommunityReportReason = (typeof COMMUNITY_REPORT_REASONS)[number]['key'];

/** save_shared_food's answer. */
export type ShareResult = { versionId: string; status: 'private' | 'shared' } | { versionId: string; status: 'held'; reasons: CommunityHoldReason[] };

export function parseShareResult(v: unknown): ShareResult | null {
  if (typeof v !== 'object' || v === null) return null;
  const { version_id: versionId, status, reasons } = v as Record<string, unknown>;
  if (typeof versionId !== 'string') return null;
  if (status === 'held') return { versionId, status, reasons: parseHoldReasons(reasons) };
  return status === 'shared' || status === 'private' ? { versionId, status } : null;
}
