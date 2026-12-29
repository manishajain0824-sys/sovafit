// Sanity checks on label numbers (frozen round 2 rules, parse2.py `diff`, `level`, `limits`).

import { pyMax, pyMin } from './py';
import { MAIN } from './text';

/** Thrown where the Python rules raise: fibre read as "<" beside the four main numbers. parseLabel catches it. */
export class LabelNotRead extends Error {
  constructor() {
    super('label rules: fibre read as "<" beside the four main numbers');
    this.name = 'LabelNotRead';
  }
}

/** A read value: a number, or '<' for "less than ..." (left empty). */
export type Val = number | '<';

/** Python `diff`: how far kcal is from 4/4/9 x protein/carbs/fat (fibre counted a few ways), and that total. */
export function diff(o: ReadonlyMap<string, Val>): [number, number] {
  const p = o.get('protein') as number;
  const c = o.get('carbs') as number;
  const fat = o.get('fat') as number;
  const kcal = o.get('kcal') as number;
  const e = 4 * p + 4 * c + 9 * fat;
  let f: Val = o.get('fibre') ?? 0;
  if (!f) f = 0;
  // Python compares '<' > float here and raises (never on a tested photo); parseLabel turns it into "not read"
  if (f === '<') throw new LabelNotRead();
  if (f > 0.6 * c) f = 0;
  let d = Math.abs(kcal - e);
  for (const x of [e - 4 * f, e + 2 * f, e - 2 * f]) d = pyMin(d, Math.abs(kcal - x));
  return [d, pyMax(e, 1)];
}

/** 2 = the four main numbers add up closely, 1 = roughly, 0 = no or not all there. */
export function level(v: ReadonlyMap<string, Val>): 0 | 1 | 2 {
  if (!MAIN.every((k) => v.has(k) && v.get(k) !== '<')) return 0;
  const [d, e] = diff(v);
  return d <= pyMax(2.5, 0.045 * e) ? 2 : d <= pyMax(e > 30 ? 8 : 4, 0.13 * e) ? 1 : 0;
}

/** Python `limits`: drops impossible numbers from `o` (in place) and returns the names to mark "check". */
export function limits(o: Map<string, number>, basis: number | null): Set<string> {
  const chk = new Set<string>();
  const lim = basis === 100 ? 1.0 : 3.0;
  for (const k of [...o.keys()]) {
    if (o.get(k)! > (k === 'kcal' ? 950 * lim : k === 'sodium' ? 40000 : 100 * lim)) o.delete(k);
  }
  const g = (k: string) => o.get(k)!;
  const add = (...ks: string[]) => ks.forEach((k) => chk.add(k));
  if (o.has('sugar') && o.has('added') && g('added') > g('sugar') + 0.05) add('sugar', 'added');
  if (o.has('sugar') && o.has('carbs') && g('sugar') > g('carbs') + 0.15) add('sugar', 'carbs');
  if (o.has('sat') && o.has('fat') && g('sat') > g('fat') + 0.05) add('sat', 'fat');
  if (basis === 100 && 0 + (o.get('protein') ?? 0) + (o.get('carbs') ?? 0) + (o.get('fat') ?? 0) > 105) add('protein', 'carbs', 'fat');
  if (o.has('kcal')) {
    // nothing can hold more energy than the whole food
    const per: [string, number][] = [['sugar', 4], ['added', 4], ['fibre', 1.9], ['sat', 9], ['fat', 9], ['protein', 4]];
    for (const [k, f] of per) if (o.has(k) && f * g(k) > 1.15 * g('kcal') + 6) add(k, 'kcal');
  }
  if (basis === 100 && (o.get('sodium') ?? 0) > 6000) chk.add('sodium');
  return chk;
}
