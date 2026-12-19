/**
 * Create a food, "Scan the label": turns the text the phone read off a nutrition panel (on-device OCR, lines or blocks
 * in reading order) into one column of numbers plus the amount that column is for. Pure, no I/O.
 *
 * Rules (MJ, 19 Dec):
 * - Use the per 100 g/ml column when the label has one; the serving column ("per bar (40 g)", a US "Serving size")
 *   only when it has none. Take one column; never mix two (a row without a value in that column stays unread).
 * - Energy in kcal; from kJ only when there is no kcal (kJ / 4.184). Salt becomes sodium (salt / 2.5, in mg).
 * - "<0.5 g" reads as 0. Commas are decimals ("12,5 g"), except a kJ figure like "1,569".
 * - Anything unread, or impossible for the amount (more grams than the column is for), is left out so the person
 *   types it. English labels only.
 */
import { amountText, type CustomFoodField, type CustomFoodForm, type PerUnit } from './food-client';

export type LabelNutrient = 'kcal' | 'protein' | 'carbs' | 'fat' | 'sugar' | 'addedSugar' | 'fiber' | 'satFat' | 'sodium';
export type LabelBasis = {
  /** The amount the column is for; null when the label said "per serving" without the grams. */
  amount: number | null;
  unit: PerUnit;
  /** As printed: "Per 100g", "per bar (40 g)", "Serving size 2/3 cup (55g)". */
  text: string;
  column: 'per100' | 'serving';
};
export type LabelScan = { values: Partial<Record<LabelNutrient, number>>; basis: LabelBasis | null };

/** The form fields a scan fills, in screen order. */
export const LABEL_FIELDS: readonly LabelNutrient[] = ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'addedSugar', 'fiber', 'satFat', 'sodium'];
const GRAM_FIELDS: readonly LabelNutrient[] = ['protein', 'carbs', 'fat', 'sugar', 'addedSugar', 'fiber', 'satFat'];

type RowKey = Exclude<LabelNutrient, 'kcal' | 'sodium'> | 'energy' | 'sodium' | 'salt' | 'ignore';
/** Most specific first: "saturated fat" before "fat", "added sugars" before "sugars", "monounsaturates" ignored. */
const ROW_LABELS: ReadonlyArray<[RowKey, RegExp]> = [
  ['ignore', /unsaturat|mono|poly|trans\b|cholesterol|vitamin|calcium|iron|potassium|starch|calories from fat|sugar alcohol/],
  ['satFat', /saturate|sat\.? fat/],
  ['addedSugar', /added sugar/],
  ['sugar', /sugar/],
  ['fiber', /fib(?:re|er)/],
  ['carbs', /carbohydrate|\bcarbs?\b/],
  ['fat', /\bfats?\b|\blipids?\b/],
  ['protein', /protein/],
  ['sodium', /sodium/],
  ['salt', /\bsalt\b/],
  ['energy', /energy|calories|\bkcal\b|\bkj\b/],
];

type Unit = 'kj' | 'kcal' | 'g' | 'mg' | 'ml' | null;
type Token = { value: number; unit: Unit };
type Row = { key: RowKey; hint: 'kj' | 'kcal' | 'pair' | null; tokens: Token[] };

// A number ("12", "12,5", "1,569", "<0.5"), an optional unit ("gm" is g); percentages and micrograms are dropped.
// Nothing may follow but a separator, so "15gm" is never cut to 1 and an OCR slip like "15q" is not read at all.
const NUMBER = /(<\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(kj|kcal|cal|mg|mcg|µg|gm|g|ml|%)?(?![a-z\d]|[.,]\d)/g;
/** "gm" is g. */
const perUnit = (u: string | undefined): PerUnit | null => (u === undefined ? null : u === 'ml' ? 'ml' : 'g');

function toNumber(raw: string, unit: Unit): number {
  // "1,569 kJ" / "1.569 kJ": a thousands separator. Anywhere else a comma is a decimal point.
  if (unit === 'kj' && /^\d{1,3}(?:[.,]\d{3})+$/.test(raw)) return Number(raw.replace(/[.,]/g, ''));
  return Number(raw.replace(',', '.'));
}

function tokensOf(line: string): Token[] {
  const out: Token[] = [];
  for (const m of line.matchAll(NUMBER)) {
    const unitRaw = m[3];
    if (unitRaw === '%' || unitRaw === 'mcg' || unitRaw === 'µg') continue;
    const unit: Unit = unitRaw === 'cal' ? 'kcal' : unitRaw === 'gm' ? 'g' : ((unitRaw ?? null) as Unit);
    const value = m[1] ? 0 : toNumber(m[2] ?? '', unit);
    if (Number.isFinite(value)) out.push({ value, unit });
  }
  return out;
}

/** "kJ/kcal" printed beside the numbers rather than after each one: what a unitless number in this line is. */
function energyHint(line: string): Row['hint'] {
  const rest = line.replace(NUMBER, ' ');
  const kj = rest.search(/\bkj\b/);
  const kcal = rest.search(/\bkcal\b|\bcalories\b|\bcal\b/);
  if (kj >= 0 && kcal >= 0) return kj < kcal ? 'pair' : 'kcal';
  if (kj >= 0) return 'kj';
  if (kcal >= 0) return 'kcal';
  return null;
}

/** Nothing but numbers, units and separators: a cell OCR read on its own line ("375 kcal", "12,5 g"). */
const isValuesOnly = (line: string) => /\d/.test(line) && line.replace(NUMBER, ' ').replace(/[\s/|()*\-–:]+/g, '') === '';

type Header = { at: number; kind: 'per100'; unit: PerUnit; text: string } | { at: number; kind: 'serving'; amount: number | null; unit: PerUnit | null; text: string };

const PER_100 = /\bper\s*100\s*(gm|g|ml)\b/g;
const BARE_100 = /^100\s*(gm|g|ml)$/;
// "per bar (40 g)", "Amount per serving", "per 30 g"; not "servings per container" or "per 100 g".
const PER_SERVING = /\bper\s+(?!container|cent|100\s*(?:gm|g|ml)\b)(?:[a-z]+(?:\s[a-z]+)?(?:\s*\(\s*(\d+(?:[.,]\d+)?)\s*(gm|g|ml)\s*\))?|(\d+(?:[.,]\d+)?)\s*(gm|g|ml)\b)/g;
const SERVING_SIZE = /serving size\b.*?(\d+(?:[.,]\d+)?)\s*(gm|g|ml)\b/;

function headersOf(original: string, lower: string): Header[] {
  const out: Header[] = [];
  for (const m of lower.matchAll(PER_100)) out.push({ at: m.index, kind: 'per100', unit: perUnit(m[1]) ?? 'g', text: original.slice(m.index, m.index + m[0].length) });
  if (out.length === 0 && BARE_100.test(lower)) out.push({ at: 0, kind: 'per100', unit: lower.endsWith('ml') ? 'ml' : 'g', text: original });
  for (const m of lower.matchAll(PER_SERVING)) {
    // "2 servings per pack" says how many servings, it is not a column.
    if (/servings?\s*$/.test(lower.slice(0, m.index))) continue;
    const amount = m[1] ?? m[3];
    const unit = perUnit(m[2] ?? m[4]);
    out.push({ at: m.index, kind: 'serving', amount: amount ? Number(amount.replace(',', '.')) : null, unit, text: original.slice(m.index, m.index + m[0].length) });
  }
  return out.sort((a, b) => a.at - b.at);
}

function rowKeyOf(lower: string): RowKey | null {
  for (const [key, re] of ROW_LABELS) if (re.test(lower)) return key;
  return null;
}

/** The value in `column` of a row, or null (never borrowed from another column). */
function pick(row: Row | undefined, column: number, want: (t: Token) => boolean): Token | null {
  if (!row) return null;
  return row.tokens.filter(want)[column] ?? null;
}

export function parseNutritionLabel(blocks: readonly string[]): LabelScan {
  const lines = blocks.flatMap((b) => b.split('\n')).map((l) => l.trim()).filter(Boolean);
  const columns: Header[] = [];
  let servingSize: { amount: number; unit: PerUnit; text: string } | null = null;
  const rows = new Map<RowKey, Row>();
  let current: Row | null = null;
  // Label lines in a row with no value on them. Two or more, then values: OCR read the labels column first and the
  // values after, so which value belongs to which label is unknown and nothing is taken.
  let bareLabels = 0;

  for (const original of lines) {
    const lower = original.toLowerCase();
    if (/^ingredients\b/.test(lower)) {
      current = null;
      continue;
    }
    const size = SERVING_SIZE.exec(lower);
    if (size) {
      servingSize ??= { amount: Number((size[1] ?? '').replace(',', '.')), unit: perUnit(size[2]) ?? 'g', text: original };
      current = null;
      continue;
    }
    const key = rowKeyOf(lower);
    if (key === null) {
      if (isValuesOnly(lower) && !BARE_100.test(lower)) {
        // A cell on its own line belongs to the row above it, up to one cell per column (kJ and kcal for energy).
        const cells = current ? withHint(tokensOf(lower), energyHint(lower) ?? current.hint, current.key) : [];
        if (current && fits(current, cells, Math.max(1, columns.length), bareLabels)) current.tokens.push(...cells);
        else current = null;
        bareLabels = 0;
        continue;
      }
      if (rows.size === 0) columns.push(...headersOf(original, lower));
      current = null;
      continue;
    }
    // A long sentence that happens to say "protein" or "salt" is not a table row.
    if (lower.replace(NUMBER, ' ').split(/\s+/).filter((w) => /[a-z]/.test(w)).length > 6) {
      current = null;
      continue;
    }
    const hint = key === 'energy' ? energyHint(lower) : null;
    bareLabels = tokensOf(lower).length === 0 ? bareLabels + 1 : 0;
    const existing = rows.get(key);
    if (existing && key === 'energy') {
      // "kJ 1569 628" then "kcal 375 150": one energy row.
      existing.tokens.push(...withHint(tokensOf(lower), hint, key));
      current = existing;
    } else if (existing) {
      current = { key: 'ignore', hint: null, tokens: [] };
    } else {
      current = { key, hint, tokens: withHint(tokensOf(lower), hint, key) };
      rows.set(key, current);
    }
  }

  const basis = chooseBasis(columns, servingSize);
  const column = basis === null ? 0 : basis.column === 'per100' ? columns.findIndex((c) => c.kind === 'per100') : Math.max(0, columns.findIndex((c) => c.kind === 'serving'));
  return { values: readColumn(rows, column, basis), basis };
}

/** Whether cells read on their own line can join `row`: right kind of unit, not more cells than columns. */
function fits(row: Row, cells: Token[], columnCount: number, bareLabels: number): boolean {
  if (cells.length === 0 || (row.tokens.length === 0 && bareLabels >= 2)) return false;
  const energy = row.key === 'energy';
  if (cells.some((t) => (t.unit === 'kj' || t.unit === 'kcal') !== energy && t.unit !== null)) return false;
  return row.tokens.length + cells.length <= columnCount * (energy ? 2 : 1);
}

/** Unitless numbers in an energy row take the printed "kJ/kcal" (alternating for a pair); elsewhere they stay unitless. */
function withHint(tokens: Token[], hint: Row['hint'], key: RowKey): Token[] {
  if (key !== 'energy' || hint === null) return tokens;
  let n = 0;
  return tokens.map((t) => (t.unit !== null ? t : { ...t, unit: hint === 'pair' ? (n++ % 2 === 0 ? 'kj' : 'kcal') : hint }));
}

function chooseBasis(columns: Header[], servingSize: { amount: number; unit: PerUnit; text: string } | null): LabelBasis | null {
  const per100 = columns.find((c) => c.kind === 'per100');
  if (per100?.kind === 'per100') return { amount: 100, unit: per100.unit, text: per100.text, column: 'per100' };
  const serving = columns.find((c) => c.kind === 'serving');
  if (serving?.kind === 'serving') {
    if (serving.amount !== null) return { amount: serving.amount, unit: serving.unit ?? 'g', text: serving.text, column: 'serving' };
    if (servingSize) return { amount: servingSize.amount, unit: servingSize.unit, text: servingSize.text, column: 'serving' };
    return { amount: null, unit: 'g', text: serving.text, column: 'serving' };
  }
  if (servingSize) return { amount: servingSize.amount, unit: servingSize.unit, text: servingSize.text, column: 'serving' };
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function readColumn(rows: Map<RowKey, Row>, column: number, basis: LabelBasis | null): LabelScan['values'] {
  const values: LabelScan['values'] = {};
  const amount = basis?.amount ?? null;

  const energy = rows.get('energy');
  const kcal = pick(energy, column, (t) => t.unit === 'kcal');
  const kj = pick(energy, column, (t) => t.unit === 'kj');
  const kcalValue = kcal ? kcal.value : kj ? Math.round(kj.value / 4.184) : null;
  if (kcalValue !== null && (amount === null || kcalValue <= amount * 9)) values.kcal = kcalValue;

  const grams = (t: Token) => t.unit === null || t.unit === 'g' || t.unit === 'mg';
  for (const key of GRAM_FIELDS) {
    const t = pick(rows.get(key as RowKey), column, grams);
    if (!t) continue;
    const g = round2(t.unit === 'mg' ? t.value / 1000 : t.value);
    if (amount === null || g <= amount) values[key] = g;
  }

  const sodium = pick(rows.get('sodium'), column, grams);
  const salt = pick(rows.get('salt'), column, grams);
  const mg = sodium ? (sodium.unit === 'g' ? sodium.value * 1000 : sodium.value) : salt ? ((salt.unit === 'mg' ? salt.value / 1000 : salt.value) / 2.5) * 1000 : null;
  if (mg !== null && (amount === null || mg <= amount * 1000)) values.sodium = Math.round(mg);
  return values;
}

/**
 * The form after a scan: every number the scan read, the rest emptied (never left from before) and listed in `missed`
 * for "Couldn't read this". Name and brand are kept. "Values per" takes the column's amount, or is emptied and missed.
 * Nothing read: the form is unchanged and `found` is false. Never saves.
 */
export function formFromLabelScan(form: CustomFoodForm, scan: LabelScan): { form: CustomFoodForm; missed: CustomFoodField[]; found: boolean } {
  if (Object.keys(scan.values).length === 0) return { form, missed: [], found: false };
  const next: CustomFoodForm = { ...form };
  const missed: CustomFoodField[] = [];
  if (scan.basis?.amount != null) next.per = amountText(scan.basis.amount);
  else {
    next.per = '';
    missed.push('per');
  }
  if (scan.basis) next.perUnit = scan.basis.unit;
  for (const key of LABEL_FIELDS) {
    const v = scan.values[key];
    next[key] = v === undefined ? '' : amountText(v);
    if (v === undefined) missed.push(key);
  }
  return { form: next, missed, found: true };
}
