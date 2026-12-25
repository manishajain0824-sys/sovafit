// Tables: names in rows, numbers in columns (frozen round 2 rules, parse2.py `table` and its helpers).

import { level, type Val } from './checks';
import {
  listMax,
  listMin,
  maxBy,
  minBy,
  pyFloat,
  pyFormatG,
  pyMax,
  pyMin,
  pyRound,
  pyRstrip,
  pySetOrder,
  pyTenToMinus,
  PyRe,
  sortedBy,
  upperMedian,
  type PyMatch,
} from './py';
import { fold, isField, kind, MAIN, name, num, replaceAll, TITLE, toks, type Kind, type Line, type Tok } from './text';

/** What one way of reading a pass found: value and "soft" (unsure) per name. */
export interface Part {
  vals: Map<string, [Val, boolean]>;
  basis: number | null;
  flags: Set<string>;
  conf: Set<string>;
  bad: Set<string>;
  /** Not in the Python rules: the number columns of the table, set only where the column had to be guessed or was picked. */
  cols?: number;
}
export const emptyPart = (flags: string[] = []): Part => ({
  vals: new Map(),
  basis: null,
  flags: new Set(flags),
  conf: new Set(),
  bad: new Set(),
});

/** A read cell: which name it fills, its value, and whether it is unsure. */
export type CellValue = [string, Val, boolean];

interface Cell {
  t: Tok[];
  x: number;
  y: number;
  own: Line | null;
  x2: number;
  xa: number;
  xb: number;
  amb?: boolean;
}
interface Column {
  c: Cell[];
  x: number;
  pct: boolean;
  h: Set<string>;
  star: boolean;
  m: Map<number, Cell>;
}
interface Row {
  k: Kind | '?';
  o: Line;
  lo: number;
  hi: number;
  x: number;
  s: number | null;
  t: string;
}
type Info = [Kind, Line, number, number];

const PURE = new PyRe(String.raw`(?i)\s*(g|mg|kcal|kj|ml|ğ|%)?\s*`);

/** Python `cells_of`: the numbers of one read line, joined into table cells. */
function cellsOf(o: Line, isname: boolean, xe: number): Tok[][] {
  const ts = toks(o).filter((t) => !isname || t.x > xe);
  const out: Tok[][] = [];
  for (const t of ts) {
    const last = out[out.length - 1];
    if (last) {
      const a = last[last.length - 1]!;
      const between = o.t.slice(a.c + a.raw.length + (a.lt ? 1 : 0), t.c);
      const pure = PURE.fullmatch(between);
      const joined = between.includes('/') || between.includes('=') || between.includes('-') || between.includes('(') || t.paren || a.paren;
      if (joined || (!pure && Math.abs(t.x - a.x) < 4 * o.h) || (a.u === 'kj' && t.u === 'kcal' && t.x - a.x < 5 * o.h)) {
        last.push(t);
        continue;
      }
    }
    out.push([t]);
  }
  return out;
}

const R100 = new PyRe(String.raw`(?<![\d.,])[1Tl][0OoQ][0OoQ]\s*-?\s*(g|q|gm|gms|gr|ml|c|G)?(?![\w%])\s*\)?\s*(\**)`);
const RSERV = new PyRe('(?i)serv|serve|por[cç][aã]o|porsiyon|por[sz]iyon|unidade|kutu|bardak|embalagem|adet|paket|dilim');
const RPCT = new PyRe(String.raw`%\s?(?:RDA|VD|DV|V0|RA|BRD|GDA|Daily)|\bRDA|\bRA\*|\(RA|% ?(?:VD|DV)|^%$|Daily|%VO`);
const PER_POR = new PyRe('(?i)per|por');
const SERV_NUM = new PyRe(String.raw`\W*\d{1,3}(?:[.,]\d)?\s*(g|ml|gm)\W*`);
const DIGITS = new PyRe(String.raw`\d+`);
const LET1 = new PyRe(String.raw`[^\W\d_]`);
const LET2 = new PyRe(String.raw`[^\W\d_]{2,}`);
const LET4 = new PyRe(String.raw`[^\W\d_]{4,}`);
const LET5 = new PyRe(String.raw`[^\W\d_]{5}`);
const UNIT_WORD = new PyRe(String.raw`(?i)[<\d.,]+(kcal|kj|mg|g|ml)|kcal|kj|mg|ml`);
const NUM_WORD = new PyRe(String.raw`(?i)[(]?[<\d.,/ ]+(kcal|kj|mg|g|ml|ğ)?[)]?|kcal|kj|mg|g|ğ|ml`);
const STARTS_NUM = new PyRe(String.raw`^\W*\d`);
const KCAL_KJ = new PyRe('(?i)kcal|kj');
// Python spelled [0oO]; under ignore-case that is the same as [0o]
const PER100 = new PyRe(
  String.raw`(?i)(?:per|por|pro|em|/|para|\()\s*[1l][0o][0o]\s*(?:g|q|m\s?l)|[1l][0o][0o]\s*(?:g|m\s?l)\s*(?:i[cçg][iı]?n|.?da\b)`,
);
const KCAL_ALONE = new PyRe(String.raw`\W*(calories|energy|enerji)\W*`);
const NUM_ALONE = new PyRe(String.raw`\W*\d{1,3}\W*`);
const SALT = new PyRe(String.raw`salt|tuz|duz|\bsal\b`);
const SOD = new PyRe('sod');
const KJ_KCAL_100 = new PyRe(String.raw`(?i)(\d+(?:[.,]\d+)?)\s*kj\s*\(?/?\s*(\d+(?:[.,]\d+)?)\s*kcal\)?\s*/\s*100`);
const SERV1 = new PyRe(
  String.raw`(?i)(?:serving\s*si[zs]e|serve\s*size|per\s*serv\w*|por[cç][aã]o|porsiyon|serving)\D{0,14}(\d{1,3}(?:[.,]\d)?)\s*(g|ml|gm)\b`,
);
const SERV2 = new PyRe(String.raw`(?i)(?<![\d.,])(\d{2,3}(?:[.,]\d)?)\s*(g|ml)\s*\(\s*1\s*(?:unid|emb|pote|pack)`);
const SERV3 = new PyRe('(?i)serving|porsiyon|por[cç][aã]o');
const SERV4 = new PyRe(String.raw`(?i)\(\s*(\d{1,3}(?:[.,]\d)?)\s*(g|ml|gm)\s*\)`);
const MG = new PyRe(String.raw`\(?\bmg\b`);
const G = new PyRe(String.raw`\bg\b|\(g`);

/** Python `serving_size`: a printed serving size in g or ml. */
function servingSize(ls: readonly Line[], valueLines: ReadonlySet<Line>): number | null {
  for (const o of ls) {
    if (valueLines.has(o)) continue;
    const m = SERV1.search(o.t) ?? SERV2.search(o.t);
    if (m) return pyFloat(replaceAll(m.g[1]!, ',', '.'));
    if (SERV3.test(o.t)) {
      const m2 = SERV4.search(o.t);
      if (m2) return pyFloat(replaceAll(m2.g[1]!, ',', '.'));
    }
  }
  return null;
}

/**
 * Python `table`: read a nutrition table from one pass's lines.
 * `pick` (not in the Python rules): where the rules could only guess which of two columns is for 100 g, the person's
 * own choice, 0 = the left column, 1 = the right one. Without it the result is exactly the tested rules'.
 */
export function table(ls: Line[], pick?: 0 | 1): Part {
  const res = emptyPart();
  let named: [Kind, Line][] = [];
  for (const o of ls) {
    const k = name(o);
    if (k && k !== 'ignore') named.push([k, o]);
  }
  if (new Set(named.filter(([k]) => isField(k) || k === 'salt').map(([k]) => k)).size < 3) return res;
  const mh = upperMedian(named.map(([, o]) => o.h));
  named = sortedBy(named, (z) => z[1].cy);
  const ch: [Kind, Line][][] = [[named[0]!]];
  for (const z of named.slice(1)) {
    const last = ch[ch.length - 1]!;
    if (z[1].cy - last[last.length - 1]![1].cy > 5 * mh) ch.push([z]);
    else last.push(z);
  }
  named = maxBy(ch, (c) => new Set(c.map(([k]) => k)).size);

  const info: Info[] = [];
  for (const [k, o] of named) {
    // start of the first / end of the last letters of the name, so a title or a value glued to it does no harm
    const lets = o.words.filter((w) => LET2.test(w[0]) && !UNIT_WORD.fullmatch(w[0]));
    const ki: number[] = [];
    lets.forEach((w, i) => {
      if (kind(w[0])) ki.push(i);
    });
    const k0 = ki[0];
    let x0 = k0 !== undefined && k0 > 1 ? lets[Math.max(0, k0 - 1)]![1] : o.x0;
    let xe = o.x0;
    for (const w of o.words) if (LET1.test(w[0]) && !NUM_WORD.fullmatch(w[0])) xe = pyMax(xe, w[2]);
    if (k0 !== undefined && k0 > 1 && TITLE.test(fold(lets.slice(0, k0).map((w) => w[0]).join(' ')))) x0 = lets[k0]![1];
    info.push([k, o, x0, xe]);
  }

  // side by side tables
  const medW = upperMedian(info.map(([, , x0, xe]) => xe - x0));
  let groups: Info[][] = [];
  for (const z of sortedBy(info, (q) => q[2])) {
    const g = groups.find((gr) => z[2] - listMin(gr.map((q) => q[2])) < 1.0 * pyMax(medW, 5 * mh));
    if (g) g.push(z);
    else groups.push([z]);
  }
  if (groups.length > 1) {
    const big = groups.filter((g) => g.length >= 2);
    groups = big.length ? big : groups;
  }
  const nameids = new Map<Line, number>(info.map(([, o, , xe]) => [o, xe]));

  const H: [string, Line, PyMatch][] = [];
  for (const o of ls) {
    if (isField(name(o)) && o.t.length > 12) continue;
    for (const m of R100.finditer(o.t)) if (m.g[1] || PER_POR.test(o.t)) H.push(['100', o, m]);
    const sv = RSERV.search(o.t);
    if (sv) H.push(['serv', o, sv]);
    else if (SERV_NUM.fullmatch(o.t) && !R100.test(o.t)) H.push(['servnum', o, DIGITS.search(o.t)!]);
    for (const m of RPCT.finditer(o.t)) H.push(['pct', o, m]);
  }
  const hx = (o: Line, m: PyMatch) => o.x0 + ((o.x1 - o.x0) * ((m.start + m.end) / 2)) / Math.max(1, o.t.length);

  const bases: (number | null)[] = [];
  groups.forEach((g, gi) => {
    const gx0 = listMin(g.map((z) => z[2]));
    const gx1 = gi + 1 < groups.length ? listMin(groups[gi + 1]!.map((z) => z[2])) - 0.3 * mh : 1e9;
    const top = listMin(g.map((z) => z[1].cy));
    const bot = listMax(g.map((z) => z[1].cy));
    const lh = upperMedian(g.map((z) => z[1].h));
    const gxe = upperMedian(g.map((z) => z[3]));
    // rows: known names plus every other name-like line in the same place (so its number is not given to a neighbour)
    const rowOf = (k: Kind | '?', o: Line): Row => ({ k, o, lo: o.cy, hi: o.cy, x: (o.x0 + o.x1) / 2, s: o.x1 - o.x0 > 9 * o.h ? o.s : null, t: '' });
    let rows: Row[] = g.map(([k, o]) => rowOf(k, o));
    const have = new Set(g.map((z) => z[1]));
    for (const o of ls) {
      if (have.has(o) || !(top - 0.5 * lh < o.cy && o.cy < bot + 2.6 * lh) || !(gx0 - 2 * lh <= o.x0 && o.x0 <= gx0 + 0.45 * pyMax(gxe - gx0, 4 * lh))) continue;
      if (o.t.length > 60 || (name(o) === 'ignore' && o.t.length > 40) || LET1.count(o.t) < 3 || (STARTS_NUM.test(o.t) && !LET5.test(o.t))) continue;
      rows.push(rowOf('?', o));
    }
    rows = sortedBy(rows, (r) => r.lo);
    const slopes = sortedBy(rows.filter((r) => r.s !== null).map((r) => r.s!), (x) => x);
    const sl = slopes.length ? slopes[Math.floor(slopes.length / 2)]! : 0;
    const gaps: number[] = [];
    for (let i = 0; i + 1 < rows.length; i++) if (rows[i + 1]!.lo - rows[i]!.lo > 0.6 * lh) gaps.push(rows[i + 1]!.lo - rows[i]!.lo);
    const gs = sortedBy(gaps, (x) => x);
    const pitch = gs.length ? gs[Math.floor(gs.length / 2)]! : 2 * lh;
    const m2: Row[] = [];
    for (const r of rows) {
      // a name printed on two lines is one row
      const p = m2.length ? m2[m2.length - 1]! : null;
      const d = p ? r.lo - p.hi : 9e9;
      if (p && (d < 0.45 * lh || (d < 1.75 * lh && ((r.k === p.k && p.k !== '?') || (r.k === '?' && pyRstrip(p.o.t).endsWith('/')))))) {
        p.hi = pyMax(p.hi, r.hi);
        p.k = p.k === '?' ? r.k : p.k;
        p.t += ' ' + r.o.t;
        continue;
      }
      r.t = r.o.t;
      m2.push(r);
    }
    rows = m2;

    // cells
    const cs: Cell[] = [];
    for (const o of ls) {
      const isn = nameids.has(o);
      if (!isn && R100.test(o.t) && !KCAL_KJ.test(o.t)) continue;
      if (!isn && (LET4.count(o.t) > 2 || RSERV.test(o.t))) continue;
      for (const c of cellsOf(o, isn, nameids.get(o) ?? 0)) {
        const first = c[0]!;
        const lastT = c[c.length - 1]!;
        const x = first.x;
        const y = first.y;
        if (gx0 + 2 * lh < x && x < gx1 && top - 2.2 * lh < y && y < bot + 3 * lh) {
          cs.push({
            t: c,
            x,
            y,
            own: isn ? o : null,
            x2: lastT.x,
            xa: x - 0.27 * lh * first.raw.length,
            xb: lastT.x + 0.27 * lh * lastT.raw.length + 0.5 * lh * lastT.u.length,
          });
        }
      }
    }
    if (!cs.length) return;
    const cols: Cell[][] = [];
    for (const c of sortedBy(cs, (q) => q.xb - q.xa)) {
      let bst: [number, Cell[]] | null = null;
      for (const g2 of cols) {
        const a = upperMedian(g2.map((q) => q.xa));
        const b = upperMedian(g2.map((q) => q.xb));
        const ov = pyMin(b, c.xb) - pyMax(a, c.xa);
        if (ov > 0.35 * pyMin(b - a, c.xb - c.xa) && (bst === null || ov > bst[0])) bst = [ov, g2];
        else if (bst === null && Math.abs((a + b) / 2 - (c.xa + c.xb) / 2) < 1.1 * lh) bst = [0, g2];
      }
      if (bst) bst[1].push(c);
      else cols.push([c]);
    }
    let C: Column[] = sortedBy(cols, (g2) => upperMedian(g2.map((q) => q.x))).map((c) => {
      const pc = c.filter((q) => q.t.every((t) => t.pct)).length;
      return { c: sortedBy(c, (q) => q.y), x: upperMedian(c.map((q) => q.x)), pct: pc > c.length / 2, h: new Set<string>(), star: false, m: new Map() };
    });
    // headers above the table
    for (const [k, o, m] of H) {
      if (!(top - 9 * lh < o.cy && o.cy < top + 0.9 * lh && o.t.length < 60)) continue;
      const x = hx(o, m);
      if (C.length === 0 || (x < gxe - 1.5 * lh && x < listMin(C.map((c) => c.x)) - 3 * lh)) continue;
      const q = minBy(C, (c) => pyMin(Math.abs(c.x - x), Math.abs((c.x + listMax(c.c.map((z) => z.x2))) / 2 - x)));
      if (Math.abs(q.x - x) < 3.2 * lh + 0.5 * (listMax(q.c.map((z) => z.x2)) - q.x)) {
        q.h.add(k === 'servnum' ? 'serv' : k);
        if (k === '100' && (m.g[2] ?? '').includes('*')) q.star = true;
      }
    }
    const nC = C.length;
    C = C.filter((c) => c.c.length >= 2 || c.h.size > 0 || nC === 1);
    const val = C.filter((c) => !c.pct && !(c.h.size === 1 && c.h.has('pct')) && c.c.length >= Math.min(3, rows.length - 1));
    if (!val.length) return;
    for (const c of C) align(c, rows, sl, pitch, lh);
    const h100 = val.filter((c) => c.h.has('100'));
    const alltext = ls.map((o) => o.t).join(' ');
    const vids = new Set<Line>();
    for (const c of val) for (const q of c.c) for (const t of q.t) vids.add(t.line);
    const per100 = PER100.test(alltext);
    const sz = servingSize(ls, vids);
    const servhead = val.some((c) => c.h.has('serv'));
    let col: Column;
    let b: number | null;
    if (h100.length) {
      col = h100[0]!;
      b = 100;
    } else if (val.length === 1 && per100) {
      col = val[0]!;
      b = 100;
    } else if (val.length >= 2 && per100) {
      // two columns, "100 g" printed somewhere: the other column may name the serving
      const nos = val.filter((c) => !c.h.has('serv'));
      col = nos.length ? nos[0]! : val[0]!;
      b = 100;
      if (!(servhead && nos.length === 1)) {
        res.cols = val.length;
        if (pick === undefined) res.flags.add('column guessed');
        else {
          col = pick === 0 ? val[0]! : val[val.length - 1]!;
          res.flags.add('column picked');
        }
      }
    } else {
      col = val[0]!;
      b = sz;
    }
    if (col.star) res.flags.add('prepared');
    bases.push(b);
    const other = val.filter((c) => c !== col);

    // cells -> numbers
    const numbers = (): Map<string, [Val, boolean, number]> => {
      const got = new Map<string, [Val, boolean, number]>();
      rows.forEach((r, j) => {
        const q = col.m.get(j);
        if (!q || r.k === '?' || r.k === 'trans' || r.k === 'other' || r.k === 'ignore') return;
        const v = cell2(r.k, r.t, q.t);
        if (v === null) return;
        const prev = got.get(v[0]);
        if (prev) got.set(v[0], [prev[0], true, j]);
        else got.set(v[0], [v[1], v[2] || (q.amb ?? false), j]);
      });
      return got;
    };
    const valuesOf = (got: Map<string, [Val, boolean, number]>) => new Map([...got].map(([k, v]) => [k, v[0]] as const));
    let got = numbers();
    const pl = valuesOf(got);
    if (level(pl) === 0 && pl.size >= 3) {
      // names and numbers may be one row apart on a curved pack: try that, accept only if the sum fits closely
      const alt: [number, Map<string, Val>][] = [];
      for (const bias of [-0.5, 0.5, -1, 1]) {
        align(col, rows, sl, pitch, lh, bias);
        const z = valuesOf(numbers());
        if (MAIN.every((k) => z.has(k)) && level(z) === 2) alt.push([bias, z]);
      }
      if (alt.length && new Set(alt.map(([, z]) => MAIN.map((k) => String(z.get(k))).join('|'))).size === 1) {
        align(col, rows, sl, pitch, lh, alt[0]![0]);
        got = numbers();
      } else {
        align(col, rows, sl, pitch, lh);
        got = numbers();
      }
    }
    if (!got.has('kcal')) {
      for (const q of col.c) {
        const kc = q.t.filter((t) => t.u === 'kcal' && !t.pct && t.v !== null);
        if (kc.length) {
          const v = energy(q.t, 'kcal')!;
          got.set('kcal', [v[0], v[1], -1]);
          break;
        }
      }
    }
    if (!got.has('kcal')) {
      for (const o of ls) {
        if (KCAL_ALONE.fullmatch(fold(o.t))) {
          const z: Tok[] = [];
          for (const o2 of ls) {
            if (o2 !== o && NUM_ALONE.fullmatch(o2.t) && Math.abs(o2.cy - o.cy) < pyMax(o.h, o2.h) && o2.x0 > o.x1 - o.h) z.push(...toks(o2));
          }
          if (z.length === 1 && z[0]!.v !== null) got.set('kcal', [z[0]!.v, false, -1]);
        }
      }
    }
    // a second value column (per serving) must be the same multiple on every row: agrees = proof, disagrees = check
    for (const oc of other.slice(0, 1)) {
      const rat: [number, string, number, number][] = [];
      for (const [k, [v, , j]] of got) {
        const q = j >= 0 ? oc.m.get(j) : undefined;
        if (!q || v === '<' || !v) continue;
        const row = rows[j]!;
        const w = cell2(row.k, row.t, q.t);
        if (w && w[1] !== '<' && w[1]) rat.push([w[1] / v, k, v, w[1]]);
      }
      if (rat.length >= 3) {
        const cf = new Set<string>();
        const bd = new Set<string>();
        const dec = (x0: number, k: string, j = 0): number => {
          let x = x0;
          let z: number;
          if (k === 'sodium' && SALT.test(fold(rows[j]!.t)) && !SOD.test(fold(rows[j]!.t))) {
            x = x / 400;
            z = 400;
          } else if (k === 'sodium') return pyMax(0.5, 0.02 * x);
          else z = 1;
          const s = pyFormatG(pyRound(x, 4));
          return z * 0.5 * pyTenToMinus(s.includes('.') ? s.split('.')[1]!.length : 0) + (k === 'kcal' ? 0.008 * x : 0);
        };
        const iv = rat.map(([, k, v, w]): [number, number] => {
          const j = got.get(k)![2];
          return [(w - 1.05 * dec(w, k, j)) / (v + 1.05 * dec(v, k, j)), (w + 1.05 * dec(w, k, j)) / pyMax(1e-6, v - 1.05 * dec(v, k, j))];
        });
        const inside = (q: number, [l, h]: [number, number]) => l - 1e-9 <= q && q <= h + 1e-9;
        const pts = pySetOrder(iv.flatMap((z) => z));
        const m = maxBy(pts, (q) => iv.filter((z) => inside(q, z)).length);
        rat.forEach(([, k], i) => (inside(m, iv[i]!) ? cf : bd).add(k));
        if (rat.length >= 4 && cf.size >= 0.7 * rat.length) {
          // otherwise it is a %RDA column or similar
          cf.forEach((k) => res.conf.add(k));
          bd.forEach((k) => res.bad.add(k));
        }
      }
    }
    for (const [k, [v, c]] of got) {
      const prev = res.vals.get(k);
      if (prev) res.vals.set(k, [prev[0], true]);
      else res.vals.set(k, [v, c]);
    }
  });
  const b = bases.filter((x): x is number => !!x);
  res.basis = b.length ? (new Set(b).size === 1 ? b[0]! : b.includes(100) ? 100 : b[0]!) : null;
  if (new Set(b).size > 1) res.flags.add('mixed basis');
  if (res.basis === 100) {
    const m = KJ_KCAL_100.search(ls.map((o) => o.t).join(' '));
    const v = m ? num(m.g[2]!) : null;
    if (v) res.vals.set('kcal', [v, false]);
  }
  return res;
}

function ucost(k: Kind | '?', q: Cell): number {
  const u = q.t[0]!.u;
  const us = new Set(q.t.map((t) => t.u));
  const fr = q.t.filter((t) => !t.paren && !t.pct && t.v !== null);
  if (fr.length === 2 && fr[0]!.line.t.includes('/') && !u) return k === 'kcal' ? 0 : k === '?' ? 0.6 : 9;
  if (us.has('kcal') || us.has('kj')) return k === 'kcal' ? 0 : k === '?' ? 0.4 : 9;
  if (u === 'mg') return k === 'sodium' || k === 'other' || k === '?' || k === 'salt' ? 0 : 0.8;
  if (u === 'g') return k === 'kcal' ? 9 : k === 'sodium' ? 0.3 : 0;
  return 0;
}

const JUMP = 1.5;

/** Python `align`: match cells to rows in order; the vertical shift may drift slowly (bent pack) but not jump. */
function align(col: Column, rows: readonly Row[], sl: number, pitch: number, lh: number, bias = 0): void {
  const cs: Cell[] = [];
  for (const q of col.c) {
    const p = cs[cs.length - 1];
    // kJ line directly above a kcal line = one cell
    if (p && q.y - p.y < 2.3 * lh && q.t.some((t) => t.u === 'kcal') && p.t.some((t) => t.u === 'kj') && !p.t.some((t) => t.u === 'kcal')) {
      p.t = p.t.concat(q.t);
      p.y = (p.y + q.y) / 2;
      continue;
    }
    if (p && Math.abs(q.y - p.y) < 0.4 * lh) {
      p.t = sortedBy(p.t.concat(q.t), (t) => t.x);
      continue;
    }
    cs.push({ ...q });
  }
  const resid = (i: number, j: number): number => {
    const q = cs[i]!;
    const r = rows[j]!;
    const d = (r.s !== null && Math.abs(r.s - sl) < 0.04 ? r.s : sl) * (q.x - r.x);
    const lo = r.lo + d;
    const hi = r.hi + d;
    const y = q.y;
    return y < lo ? y - lo : y > hi ? y - hi : 0;
  };
  interface Step {
    i: number;
    j: number;
    c: number;
    pr: Step | null;
    r: number;
  }
  const n = cs.length;
  const m = rows.length;
  const best: Step[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const q = cs[i]!;
      const r = resid(i, j) / pitch - bias;
      if (q.own !== null && q.own !== rows[j]!.o && Math.abs(r + bias) > 0.3) continue;
      if (Math.abs(r) > 1.3) continue;
      const u = ucost(rows[j]!.k, q);
      if (u >= 9) continue;
      const own = u + 0.5 * Math.abs(r);
      let c = own + 0.9 * Math.abs(r) + 0.9 * i + 0.12 * j;
      let pr: Step | null = null;
      for (const e of best) {
        if (e.i < i && e.j < j) {
          const z = e.c + own + JUMP * pyMax(0, Math.abs(r - e.r) - 0.04) + 0.9 * (i - e.i - 1) + 0.12 * (j - e.j - 1);
          if (z < c) {
            c = z;
            pr = e;
          }
        }
      }
      best.push({ i, j, c, pr, r });
    }
  }
  col.m = new Map();
  if (!best.length) return;
  let e: Step | null = minBy(best, (s) => s.c + 0.9 * (n - 1 - s.i) + 0.12 * (m - 1 - s.j));
  while (e) {
    cs[e.i]!.amb = Math.abs(e.r) > 0.62;
    col.m.set(e.j, cs[e.i]!);
    e = e.pr;
  }
}

function cell2(k: Kind | '?', t: string, ts0: readonly Tok[]): CellValue | null {
  let ts = ts0.filter((x) => !x.pct);
  if (k === 'kcal') {
    const v = energy(ts, t);
    return v ? ['kcal', v[0], v[1]] : null;
  }
  ts = ts.filter((x) => !x.paren);
  if (!ts.length) return null;
  return cell(k, t, ts.slice(0, 1));
}

/** Python `energy`: kcal from a cell's numbers (kJ and kcal side by side, or only one of them). */
export function energy(c: readonly Tok[], lab: string): [number, boolean] | null {
  const vs = c.filter((t): t is Tok & { v: number } => t.v !== null);
  const kc = vs.filter((t) => t.u === 'kcal');
  const kj = vs.filter((t) => t.u === 'kj');
  const free = vs.filter((t) => t.u === '');
  for (const a of vs) {
    for (const b of vs) {
      if ((a !== b && a.v > 0 && b.v > a.v && 3.7 <= b.v / a.v && b.v / a.v <= 4.6) || (a !== b && a.v === 1 && (b.v === 3 || b.v === 4 || b.v === 5))) {
        if (a.u !== 'kj' && b.u !== 'kcal' && (a.u === '' || a.u === 'kcal') && (b.u === '' || b.u === 'kj')) return [a.v, false];
      }
    }
  }
  if (kc.length) return [kc[0]!.v, kj.length > 0]; // printed kJ does not match
  const f = fold(lab);
  if (free.length) {
    if (f.includes('kcal') && f.includes('kj')) {
      if (free.length === 2 && free.every((t) => t.v === 0)) return [0.0, false];
      const ks = f.indexOf('kcal') < f.indexOf('kj');
      return free.length > 1 ? [free[ks ? 0 : free.length - 1]!.v, true] : null;
    }
    if (f.includes('kj')) return [free[0]!.v / 4.184, true];
    return [free[0]!.v, !f.includes('cal')];
  }
  if (kj.length) return [pyRound(kj[0]!.v / 4.184, 0), true];
  return null;
}

/** Python `cell`: one row's value from its first number (units from the number or the name). */
export function cell(k: Kind | '?', label: string, c0: readonly Tok[]): CellValue | null {
  const c = sortedBy(c0, (t) => t.x);
  if (k === 'kcal') {
    const r = energy(c, label);
    return r ? ['kcal', r[0], r[1]] : null;
  }
  const t = c[0]!;
  if (t.lt) return [k !== 'salt' ? k : 'sodium', '<', false];
  if (t.v === null || t.u === 'kcal' || t.u === 'kj' || t.u === '%') return null;
  const f = fold(label);
  const unit = t.u || (MG.test(f) ? 'mg' : G.test(f) ? 'g' : '');
  if (k === 'sodium') {
    if (!unit) return ['sodium', t.v, true];
    return ['sodium', t.v * (unit === 'g' ? 1000 : 1), false];
  }
  if (k === 'salt') return ['sodium', t.v * 400 * (unit === 'mg' ? 0.001 : 1), false];
  if (unit === 'mg') return [k, t.v / 1000, true];
  return [k, t.v, false];
}
