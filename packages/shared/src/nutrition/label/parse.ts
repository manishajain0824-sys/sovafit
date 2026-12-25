// Several readings of one label photo -> one set of numbers (frozen round 2 rules, parse2.py `one` and `parse`).

import { LabelNotRead, level, limits, type Val } from './checks';
import { linear } from './linear';
import { maxBy, pyRound, pySetOrder, PyRe, sortedBy } from './py';
import { table, type Part } from './table';
import { FIELDS, fold, KP, kpKind, lines, MAIN, type LabelNutrient, type LabelPass } from './text';

export interface LabelResult {
  /** 100 = per 100 g/ml; another number = a serving of that many g/ml; null = not printed or not read. */
  basis: number | null;
  /** True when the basis is missing or the readings disagree on it. */
  basisCheck: boolean;
  /** Numbers read (kcal; protein, carbs, fat, sugar, added, fibre, sat in g; sodium in mg). */
  vals: Partial<Record<LabelNutrient, number>>;
  /** Names whose number the person should check, sorted. */
  check: LabelNutrient[];
  /** 'linear' (running text), 'prepared', 'column guessed' (or 'column picked', see LabelOptions), 'mixed basis'; sorted. */
  flags: string[];
}

/** Not in the Python rules. Without options the result is exactly the tested rules'. */
export interface LabelOptions {
  /** The person's answer to "Which column is for 100 g?": 0 = left, 1 = right. Used only where the rules had to guess. */
  column?: 0 | 1;
}

const valuesOf = (r: Part): Map<string, Val> => new Map([...r.vals].map(([k, v]) => [k, v[0]] as const));
const score = (r: Part): number => {
  const v = valuesOf(r);
  return v.size + 3 * level(v) + (r.basis ? 1 : 0);
};
const NUMBER = new PyRe(String.raw`\d+(?:[.,]\d+)?\s*(?:g|mg|kcal|kj|ğ)?(?![\w])`);
const DIGIT = new PyRe(String.raw`\d`);
const namesIn = (t: string): number => new Set(KP.finditer(fold(t)).map((m) => kpKind(m.g))).size;

/** Python `one`: read one pass as a table and as running text; running text wins only when it clearly finds more. */
export function readPass(p: LabelPass, column?: 0 | 1): Part {
  const ls = lines(p);
  const a = table(ls, column);
  const b = linear(ls);
  const same = ls.filter((o) => NUMBER.test(o.t) && namesIn(o.t) >= 1).length;
  const many = ls.filter((o) => namesIn(o.t) >= 2 && DIGIT.count(o.t) >= 3).length;
  if (same < 3 && many < 1) return a;
  const sa = score(a);
  const sb = score(b);
  return sb > sa + 2 || (sb > sa && a.vals.size < 3) ? b : a;
}

/** Python `itertools.product`. */
function product<T>(lists: readonly (readonly T[])[]): T[][] {
  let out: T[][] = [[]];
  for (const l of lists) out = out.flatMap((pre) => l.map((x) => [...pre, x]));
  return out;
}

/** Number of a reading of `k`, rounded like the vote (null for none or '<'). */
function rounded(r: Part, k: string): number | null {
  const v = r.vals.get(k);
  return v && v[0] !== '<' ? pyRound(v[0], 3) : null;
}

/**
 * Python `parse`: combine the readings (passes) of one label photo.
 * Where the Python rules raise (fibre read as "<" next to the four main numbers; never on a tested photo) the answer
 * is the empty "not read" result, so the app never sees an error from a photo.
 */
export function parseLabel(passes: readonly LabelPass[], options: LabelOptions = {}): LabelResult {
  return parseWithLow(passes, options).result;
}

/** parseLabel, plus the names printed as "less than" ("<0.5 g", left empty by the rules). For the screens (reading.ts). */
export function parseWithLow(passes: readonly LabelPass[], options: LabelOptions = {}): Combined {
  try {
    return combine(passes, options.column);
  } catch (e) {
    if (e instanceof LabelNotRead) return { result: { basis: null, basisCheck: true, vals: {}, check: [], flags: [] }, low: [], columns: 0 };
    throw e;
  }
}

/** The rules' result, plus what only the screens use: the "less than" names and the table's number columns (0 = no guess). */
interface Combined {
  result: LabelResult;
  low: LabelNutrient[];
  columns: number;
}

function combine(passes: readonly LabelPass[], column?: 0 | 1): Combined {
  const none = { result: { basis: null, basisCheck: true, vals: {}, check: [], flags: [] }, low: [], columns: 0 };
  const ps = passes.map((p) => readPass(p, column)).filter((r) => r.vals.size > 0);
  const flags = new Set<string>();
  if (!ps.length) return none;
  const bs = ps.map((r) => r.basis).filter((b): b is number => !!b);
  const countOf = (b: number) => bs.filter((x) => x === b).length;
  const basis = bs.length ? maxBy(pySetOrder(bs), countOf) : null;
  let ok = ps.filter((r) => r.basis === basis || r.basis === null);
  const allFlags = new Set(ok.flatMap((r) => [...r.flags]));
  for (const f of allFlags) if (ok.filter((r) => r.flags.has(f)).length * 2 >= ok.length) flags.add(f);
  // Screens only: how many number columns the readings that guessed (or used the person's pick) saw; the most common count.
  const cs = ok.map((r) => r.cols ?? 0).filter((c) => c > 0);
  const columns = cs.length && (flags.has('column guessed') || flags.has('column picked')) ? maxBy(pySetOrder(cs), (c) => cs.filter((x) => x === c).length) : 0;

  let vals = new Map<string, number>();
  const opts = new Map<string, Map<number, number>>();
  const low = new Set<string>();
  for (const k of FIELDS) {
    const v = ok.filter((r) => r.vals.has(k)).map((r) => r.vals.get(k)!);
    if (!v.length) continue;
    if (v.filter(([a]) => a === '<').length * 3 >= v.length) {
      low.add(k);
      continue;
    }
    const c = new Map<number, number>();
    for (const r of ok) {
      const rv = r.vals.get(k);
      if (rv && rv[0] !== '<') {
        const x = pyRound(rv[0], 3);
        const w = 1 + (r.conf.has(k) ? 1 : 0) * 1.0 - (r.bad.has(k) ? 1 : 0) * 0.6 - (rv[1] ? 1 : 0) * 0.5;
        c.set(x, (c.get(x) ?? 0) + w);
      }
    }
    if (!c.size) continue;
    opts.set(k, c);
    vals.set(k, maxBy([...c.keys()], (x) => c.get(x)!));
  }

  let diffk = new Set<string>();
  let softAll = false;
  if (MAIN.every((k) => opts.has(k)) && level(vals) < 2) {
    // readings disagree: if exactly one other combination of numbers that WERE read adds up closely, take it (still marked)
    const cand: [number, Map<string, number>][] = [];
    const tops = MAIN.map((k) => {
      const c = opts.get(k)!;
      return sortedBy([...c.keys()], (x) => -c.get(x)!).slice(0, 3);
    });
    for (const t of product(tops)) {
      const z = new Map(vals);
      MAIN.forEach((k, i) => z.set(k, t[i]!));
      if (level(z) === 2 && limits(new Map(z), basis).size === 0) {
        let sum = 0;
        MAIN.forEach((k, i) => (sum += opts.get(k)!.get(t[i]!)!));
        cand.push([sum, z]);
      }
    }
    if (cand.length) {
      const z = maxBy(cand, (q) => q[0])[1];
      const agree = ok.filter((r) => MAIN.filter((k) => {
        const v = r.vals.get(k);
        return v !== undefined && v[0] === z.get(k);
      }).length >= 3);
      ok = agree.length ? agree : ok;
      const nz = new Map<string, number>();
      for (const [k, v] of z) if ((MAIN as readonly string[]).includes(k)) nz.set(k, v);
      for (const [k, o] of opts) {
        if ((MAIN as readonly string[]).includes(k)) continue;
        const votes = [...o.keys()].map((x) => [x, ok.filter((r) => rounded(r, k) === x).length] as const);
        nz.set(k, maxBy(votes, (q) => q[1])[0]);
      }
      softAll = true;
      diffk = new Set(MAIN.filter((k) => nz.get(k) !== vals.get(k)));
      vals = nz;
    }
  }
  if (softAll) for (const k of vals.keys()) if (!(MAIN as readonly string[]).includes(k)) diffk.add(k);

  const lim = limits(vals, basis);
  const withLow = new Map<string, Val>([...[...low].map((k) => [k, 0.25] as const), ...vals]);
  const lv = level(withLow);
  const chk = new Set<string>([...lim, ...[...diffk].filter((k) => vals.has(k))]);
  for (const [k, x] of vals) {
    const good = ok.filter((r) => rounded(r, k) === x);
    const conf = good.some((r) => r.conf.has(k));
    const bad = good.filter((r) => r.bad.has(k)).length * 2 > good.length;
    const soft = good.filter((r) => r.vals.get(k)![1]).length * 2 > good.length;
    const n = good.length;
    const s = n / Math.max(1, ok.filter((r) => r.vals.has(k)).length);
    if (bad || soft || n < 2) {
      chk.add(k);
      continue;
    }
    if ((MAIN as readonly string[]).includes(k)) {
      if (lv === 2 && (s > 0.5 || conf)) continue;
      if (lv === 1 && (s >= 0.7 || conf)) continue;
      if (lv === 0 && conf && s >= 0.7 && !MAIN.every((q) => vals.has(q) || low.has(q))) continue;
      chk.add(k);
    } else if (!((conf && s >= 0.5) || s >= 0.75)) chk.add(k);
    else if (lv === 0 && !conf) chk.add(k);
  }
  if (flags.has('column guessed')) for (const k of vals.keys()) chk.add(k);
  const out: Partial<Record<LabelNutrient, number>> = {};
  for (const [k, v] of vals) out[k as LabelNutrient] = v;
  const result: LabelResult = {
    basis,
    basisCheck: basis === null || countOf(basis) < 0.7 * bs.length,
    vals: out,
    check: [...chk].filter((k) => vals.has(k)).sort() as LabelNutrient[],
    flags: [...flags].sort(),
  };
  return { result, low: ([...low].filter((k) => !vals.has(k)) as LabelNutrient[]).sort(), columns };
}
