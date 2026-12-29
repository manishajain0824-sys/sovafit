// Running text: "Protein 11 g, Carbohydrate-77 g, ..." (frozen round 2 rules, parse2.py `linear`).

import { pyFloat, PyRe, sortedBy, pyMax, minBy } from './py';
import { energy, cell, emptyPart, type CellValue, type Part } from './table';
import { fold, KP, kpKind, toks, type Kind, type Line } from './text';

const SAT_BEFORE = new PyRe(String.raw`sat[.\s]*$`);
const AND_TITLE = new PyRe(String.raw`\W*(ve|and|e)\s+besin`);
const SEP = new PyRe(String.raw`[\d,;:]`);
const HAS_NUMBER = new PyRe(String.raw`(?:[^\d<]{0,26})[<≤]?\s*\d`);
const NAME_REST = new PyRe(String.raw`[^\d<]*`);
const DASH = new PyRe(String.raw`(?<=[a-z)*])\s*[-–](?=[<\d])`);
const GRAMS = new PyRe(String.raw`\(\s*m?g\s*\)|\bm?g\b`);
const PER100 = new PyRe(String.raw`(?i)(?:per|por|em|/|pro|\()\s*100\s*(?:g|ml)|100\s*(?:g|ml)[^a-z]{0,3}(?:i[cç]in|.?da\b)`);
const SERVING = new PyRe(String.raw`(?i)(?:serving size|serv\w*|por[cç][aã]o)[^\d]{0,12}(\d{1,3})\s*(?:g|ml)`);
const PRI: readonly Kind[] = ['trans', 'sat', 'added', 'other'];

/** A bare line holding running text (no word boxes: x is the character position). */
function textLine(t: string): Line {
  return { t, x0: 0, x1: t.length, yl: 0, yr: 0, h: 1, cy: 0, s: null, words: [] };
}

/** Python `linear`. */
export function linear(ls0: readonly Line[]): Part {
  const res = emptyPart(['linear']);
  const ls = sortedBy(ls0, (o) => o.cy);
  const rows: Line[][] = [];
  for (const o of ls) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last[0]!.cy - o.cy) < 0.55 * pyMax(o.h, last[0]!.h)) last.push(o);
    else rows.push([o]);
  }
  let text = rows.map((r) => sortedBy(r, (z) => z.x0).map((x) => x.t).join(' ')).join(' ');
  let kept = '';
  for (const c of text.normalize('NFC')) kept += fold(c).length === 1 ? c : ' ';
  text = kept;
  const f = fold(text);
  if (f.length !== text.length) text = f;

  const ms: [Kind, number, number][] = [];
  for (const m of KP.finditer(f)) {
    let k = kpKind(m.g);
    if (k === 'fat' && SAT_BEFORE.test(f.slice(Math.max(0, m.start - 6), m.start))) k = 'sat';
    if (k === 'kcal' && AND_TITLE.match(f.slice(m.end, m.end + 12))) continue;
    ms.push([k, m.start, m.end]);
  }
  const merged: [Kind, number, number][] = [];
  for (const z of ms) {
    // "added sugars", "gorduras saturadas": two words, one name
    const p = merged[merged.length - 1];
    if (p && z[1] - p[2] <= 16 && !SEP.test(text.slice(p[2], z[1]))) {
      if (p[0] === z[0] || PRI.includes(p[0]) || PRI.includes(z[0])) {
        p[0] = minBy([p[0], z[0]], (k) => (PRI.includes(k) ? PRI.indexOf(k) : 9));
        p[2] = z[2];
        continue;
      }
    }
    merged.push(z);
  }

  let first: number | null = null;
  merged.forEach(([k, s, e], i) => {
    if (k === 'other' || k === 'trans') return;
    const end = i + 1 < merged.length ? merged[i + 1]![1] : e + 60;
    const seg = text.slice(e, Math.min(end, e + 60));
    if (!HAS_NUMBER.match(seg)) return;
    const nm = text.slice(s, e) + NAME_REST.match(seg)!.g[0]!;
    const t = toks(textLine(DASH.sub(seg, () => ' ')));
    if (!t.length || t[0]!.pct) return;
    let v: CellValue | null;
    if (k === 'kcal') {
      const use = t.slice(0, 2).some((x) => x.u)
        ? t.filter((x) => !x.pct && (!x.paren || x.u === 'kj' || x.u === 'kcal')).slice(0, 2)
        : t.slice(0, 1);
      const r = energy(use, nm);
      v = r ? ['kcal', r[0], r[1]] : null;
    } else {
      if (!t[0]!.u && !GRAMS.test(fold(nm))) return;
      if (['kcal', 'kj', '%', 'ml'].includes(t[0]!.u)) return;
      v = cell(k, nm, t.slice(0, 1));
    }
    if (!v) return;
    first = first === null ? s : first;
    const prev = res.vals.get(v[0]);
    if (prev) {
      if (prev[0] !== v[1]) res.vals.set(v[0], [prev[0], true]);
      return;
    }
    res.vals.set(v[0], [v[1], v[2]]);
  });
  const at: number = first ?? 0;
  const zone = text.slice(Math.max(0, at - 160), at + 4);
  const b = SERVING.search(text);
  res.basis = PER100.test(zone) ? 100 : b ? pyFloat(b.g[1]!) : null;
  return res;
}
