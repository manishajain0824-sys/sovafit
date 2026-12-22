// One result row's second line in the food search: "serving · N kcal · P 6 · C 1 · F 5".
// Serving first (what people asked to see), then kcal, then whole-number macros in the app's order (P, C, F).
// Numbers are the row's per-100 g values scaled to the row's OWN serving grams.
// Drinks: when the row has a volume serving (cup or fl oz), show it as cup / fl oz (US) or ml (metric).
// 1 cup = 240 ml and 1 fl oz = 30 ml, read from the serving LABEL. Grams are never converted to ml: a cup of milk weighs
// 244 g and is still 240 ml. A drink with no volume serving keeps its own label and is never shown per 100 g.

export type UnitSystem = 'us' | 'metric';

export const ML_PER_CUP = 240;
export const ML_PER_FL_OZ = 30;

export type ResultLineInput = {
  serving: { label: string; grams: number };
  /** Per 100 g of the food, from the row. */
  kcal: number;
  p: number;
  c: number;
  f: number;
  unitSystem: UnitSystem;
  /** The row is a drink; only then may its volume serving be shown as cup / fl oz / ml. */
  isLiquid?: boolean;
};

const NUM = '(\\d{1,4}(?:\\.\\d{1,2})?)';
const PLAIN_CUP = new RegExp(`^${NUM} cups?(?: \\([^)]{0,40}\\))?$`, 'i');
const FL_OZ = new RegExp(`(?:^|[\\s(])${NUM} fl oz`, 'i');

/** Volume of a serving label ("1 cup", "1 cup (8 fl oz)", "6 fl oz"), or null if the label is not a plain volume. */
export function volumeOfServing(label: string): { ml: number; us: string } | null {
  const l = label.trim();
  const cup = PLAIN_CUP.exec(l);
  if (cup) {
    const n = Number(cup[1]);
    return { ml: n * ML_PER_CUP, us: n > 1 ? `${cup[1]} cups` : `${cup[1]} cup` };
  }
  const oz = FL_OZ.exec(l);
  if (oz && !/\b(bottle|can|pot|small|medium|large)\b/i.test(l)) {
    const n = Number(oz[1]);
    return { ml: n * ML_PER_FL_OZ, us: `${oz[1]} fl oz` };
  }
  return null;
}

const per = (v: number, grams: number): number | null => {
  const x = (v * grams) / 100;
  return Number.isFinite(x) ? Math.round(x) : null;
};

export function foodResultLine(i: ResultLineInput): string {
  const { grams, label } = i.serving;
  const vol = i.isLiquid ? volumeOfServing(label) : null;
  const shown = vol ? (i.unitSystem === 'metric' ? `${vol.ml} ml` : vol.us) : label;
  // A missing value is left out of the line, never printed as "NaN".
  const parts = [shown];
  const kcal = per(i.kcal, grams);
  if (kcal !== null) parts.push(`${kcal} kcal`);
  const macros = ([['P', i.p], ['C', i.c], ['F', i.f]] as const).flatMap(([k, v]) => {
    const n = per(v, grams);
    return n === null ? [] : [`${k} ${n}`];
  });
  return [...parts, ...macros].join(' · ');
}
