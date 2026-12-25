// What the label screens need on top of the tested rules (parse.ts): where a number came from and what was printed but
// not read. Nothing here changes a number the rules give: parseLabel's result is passed through as it is.
import { parseWithLow, type LabelOptions, type LabelResult } from './parse';
import { PyRe, pyRound } from './py';
import { fold, isField, lines, name, toks, type LabelNutrient, type LabelPass, type Line } from './text';

export interface LabelReading extends LabelResult {
  /** The kJ number the calories were worked out from; null when kcal was printed (or no calories were read). */
  kj: number | null;
  /** 'ml' when the amount the numbers are for (`basis`) is printed in millilitres (drinks), else 'g'. */
  unit: 'g' | 'ml';
  /** Where the rules had to guess the column (or the person picked one): how many number columns the table has. Else 0. */
  columns: number;
  /** Names printed on the label, with or without a number that could be read; sorted. */
  named: LabelNutrient[];
  /** Names printed as "less than" ("<0.5 g"): the rules leave their box empty; sorted. */
  low: LabelNutrient[];
}

/** How often `amount` is printed in millilitres and in grams ("240 ml", "240ml", "30,5 g"). */
function printedAs(text: string, amount: number): { ml: number; g: number } {
  const n = String(amount).replace('.', '[.,]');
  return {
    ml: new PyRe(String.raw`(?<![\d.,])${n}\s*ml\b`).count(text),
    g: new PyRe(String.raw`(?<![\d.,])${n}\s*(?:g|gm|gms|gr)\b`).count(text),
  };
}

/**
 * The unit of the amount the numbers are for. A serving ("Serving size 240 ml") carries its own unit; when that amount
 * is not found with a unit (or no amount was read), the label's "100 g" / "100 ml" decides, as before.
 */
function unitOf(text: string, basis: number | null): 'g' | 'ml' {
  if (basis !== null && basis !== 100) {
    const own = printedAs(text, basis);
    if (own.ml !== own.g) return own.ml > own.g ? 'ml' : 'g';
  }
  const hundred = printedAs(text, 100);
  return hundred.ml > hundred.g ? 'ml' : 'g';
}

/** Names printed in at least half of the readings that found any (salt counts as sodium, as in the rules). */
function namedIn(passes: readonly Line[][]): LabelNutrient[] {
  const seen = passes.map((ls) => {
    const s = new Set<LabelNutrient>();
    for (const o of ls) {
      const k = name(o);
      if (k === 'salt') s.add('sodium');
      else if (isField(k)) s.add(k);
    }
    return s;
  });
  const some = seen.filter((s) => s.size > 0);
  const all = new Set(some.flatMap((s) => [...s]));
  return [...all].filter((k) => some.filter((s) => s.has(k)).length * 2 >= some.length).sort();
}

const BARE_NUMBER = new PyRe(String.raw`\W*\d+(?:[.,]\d+)?\W*`);

/**
 * The printed kJ number that gives `kcal` (÷ 4.184, as the rules do); null when that number of kcal is printed too:
 * with its unit, or without one on the energy line ("1590 kJ / 380") or on a line of its own.
 */
function kjFor(passes: readonly Line[][], kcal: number): number | null {
  const count = new Map<number, number>();
  for (const ls of passes) {
    for (const o of ls) {
      const ts = toks(o);
      const energy = name(o) === 'kcal' || ts.some((t) => t.u === 'kj' || t.u === 'kcal');
      const printed = energy || BARE_NUMBER.fullmatch(o.t) !== null;
      for (const t of ts) {
        if (t.v === null || t.lt) continue;
        if (t.u === 'kcal' && pyRound(t.v, 3) === kcal) return null;
        if (printed && t.u === '' && !t.pct && pyRound(t.v, 3) === kcal) return null;
        if (t.u === 'kj' && (pyRound(t.v / 4.184, 0) === kcal || pyRound(t.v / 4.184, 3) === kcal)) count.set(t.v, (count.get(t.v) ?? 0) + 1);
      }
    }
  }
  let best: number | null = null;
  for (const [v, n] of count) if (best === null || n > count.get(best)!) best = v;
  return best;
}

/** parseLabel for the screens: the tested rules' result, plus the kJ source, the unit and the names printed. */
export function readLabel(passes: readonly LabelPass[], options: LabelOptions = {}): LabelReading {
  const { result, low, columns } = parseWithLow(passes, options);
  const ls = passes.map(lines);
  const text = fold(ls.flatMap((l) => l.map((o) => o.t)).join(' \n '));
  const kcal = result.vals.kcal;
  return {
    ...result,
    kj: kcal !== undefined ? kjFor(ls, kcal) : null,
    unit: unitOf(text, result.basis),
    columns,
    named: namedIn(ls),
    low,
  };
}
