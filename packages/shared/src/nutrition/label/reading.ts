// What the label screens need on top of the tested rules (parse.ts): where a number came from and what was printed but
// not read. Nothing here changes a number the rules give: parseLabel's result is passed through as it is.
import { parseWithLow, type LabelOptions, type LabelResult } from './parse';
import { PyRe, pyRound } from './py';
import { fold, isField, lines, name, toks, type LabelNutrient, type LabelPass, type Line } from './text';

export interface LabelReading extends LabelResult {
  /** The kJ number the calories were worked out from; null when kcal was printed (or no calories were read). */
  kj: number | null;
  /** 'ml' when the label's amount is printed in millilitres (drinks), else 'g'. */
  unit: 'g' | 'ml';
  /** Names printed on the label, with or without a number that could be read; sorted. */
  named: LabelNutrient[];
  /** Names printed as "less than" ("<0.5 g"): the rules leave their box empty; sorted. */
  low: LabelNutrient[];
}

const HUNDRED_ML = new PyRe(String.raw`(?<![\d.,])100\s*ml\b`);
const HUNDRED_G = new PyRe(String.raw`(?<![\d.,])100\s*(?:g|gm|gms|gr)\b`);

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

/** The printed kJ number that gives `kcal` (÷ 4.184, as the rules do); null when that number of kcal is printed too. */
function kjFor(passes: readonly Line[][], kcal: number): number | null {
  const count = new Map<number, number>();
  for (const ls of passes) {
    for (const o of ls) {
      for (const t of toks(o)) {
        if (t.v === null || t.lt) continue;
        if (t.u === 'kcal' && pyRound(t.v, 3) === kcal) return null;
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
  const { result, low } = parseWithLow(passes, options);
  const ls = passes.map(lines);
  const text = fold(ls.flatMap((l) => l.map((o) => o.t)).join(' \n '));
  const kcal = result.vals.kcal;
  return {
    ...result,
    kj: kcal !== undefined ? kjFor(ls, kcal) : null,
    unit: HUNDRED_ML.count(text) > HUNDRED_G.count(text) ? 'ml' : 'g',
    named: namedIn(ls),
    low,
  };
}
