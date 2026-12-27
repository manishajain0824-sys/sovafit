// Reading text: words, numbers and nutrient names in one line of a label photo's text.
// A line-for-line port of the frozen round 2 test rules (parse2.py, 24 Dec 2026). Keep the same behaviour, quirks
// included; changes go in a later rules round with new photos.

import { closestMatch, isCombiningBelow900, pyFloat, pySplit, pyStrip, PyRe } from './py';

/** A point [x, y]; a quad is four corners: top-left, top-right, bottom-right, bottom-left. */
export type LabelPoint = readonly [number, number];
export type LabelQuad = readonly [LabelPoint, LabelPoint, LabelPoint, LabelPoint];
export interface LabelWord {
  t: string;
  q: LabelQuad;
}
export interface LabelTextLine {
  t: string;
  q: LabelQuad;
  w: readonly LabelWord[];
  /** The reader's confidence; not used by the rules. */
  c?: number;
}
/** One reading of the photo (the reader may read it several times, e.g. turned or with other settings). */
export interface LabelPass {
  lines: readonly LabelTextLine[];
}

/** A word after `clean`: text, left x, right x, centre y. */
export type Word = readonly [string, number, number, number];

export interface Line {
  t: string;
  x0: number;
  x1: number;
  yl: number;
  yr: number;
  h: number;
  cy: number;
  /** Slope, only for long lines. */
  s: number | null;
  words: Word[];
}

export interface Tok {
  v: number | null;
  raw: string;
  lt: boolean;
  u: string;
  pct: boolean;
  paren: boolean;
  x: number;
  y: number;
  c: number;
  h: number;
  line: Line;
}

export const FIELDS = ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'added', 'fibre', 'sat', 'sodium'] as const;
export type LabelNutrient = (typeof FIELDS)[number];
export const MAIN: readonly LabelNutrient[] = ['kcal', 'protein', 'carbs', 'fat'];
export const isField = (k: string | null | undefined): k is LabelNutrient => (FIELDS as readonly string[]).includes(k ?? '');

/** Python `str.replace(a, b)` (all of them). */
export const replaceAll = (s: string, a: string, b: string): string => s.split(a).join(b);

/** Lowercase, no accents (Devanagari signs kept), ı -> i, ß -> ss. */
export function fold(s: string): string {
  const t = replaceAll(replaceAll(s.toLowerCase(), 'ı', 'i'), 'ß', 'ss').normalize('NFD');
  let out = '';
  for (const c of t) if (!isCombiningBelow900(c.codePointAt(0) ?? 0)) out += c;
  return out;
}

// Nutrient names. Order matters: the first hit wins. 'ignore', 'trans' and 'other' are names we recognise only so
// their numbers are not given to another row.
export type Kind = LabelNutrient | 'ignore' | 'trans' | 'salt' | 'other';
export const KEY_SOURCES: readonly (readonly [Kind, string])[] = [
  ['ignore', String.raw`energy from|calories from|insatur|unsatur|monoins|poliins|mono|poly|poli|doymamis|omega|based on|dieta(?!ry.{0,3}fib)|diet\b|requirement|gereksinim|ihtiyac`],
  ['sat', String.raw`satur|doymu|संतृप्त`],
  ['trans', String.raw`\btran[sz]|ट्रांस`],
  ['added', String.raw`added|adicionad|ilave|eklen|incl.*sugar|अतिरिक्त`],
  ['kcal', String.raw`energ|enerj|rgetic|calorie|ऊर्जा`],
  ['carbs', String.raw`carbo|karbon|corbo|कार्बो`],
  ['sugar', String.raw`sugar|acucar|seker|शर्करा`],
  ['fibre', String.raw`fibre|fiber|fibra|\blif\b|फाइबर`],
  ['protein', String.raw`protei|प्रोटीन`],
  ['fat', String.raw`\bfat\b|gordura|\byag\b|\blipid|वसा`],
  ['sodium', String.raw`sodium|sodio|sodyum|सोडियम`],
  ['salt', String.raw`\btuz\b|\bsalt\b`],
  ['other', String.raw`cholest|kolest|colest|calcium|calcio|kalsiyum|iron\b|ferro\b|demir|potass|potas|vitamin|lactose|lactose|galactose|laktoz|poliol|zinc|magnes|cafe`],
];
const KEYS: readonly (readonly [Kind, PyRe])[] = KEY_SOURCES.map(([k, p]) => [k, new PyRe(p)] as const);

/** All names but 'ignore' in one pattern; the group that matched names the kind (Python's m.lastgroup). */
const KP_KINDS: Kind[] = KEY_SOURCES.filter(([k]) => k !== 'ignore').map(([k]) => k);
export const KP = new PyRe(KEY_SOURCES.filter(([k]) => k !== 'ignore').map(([, p]) => `(${p})`).join('|'));
export function kpKind(g: readonly (string | undefined)[]): Kind {
  for (let i = KP_KINDS.length; i >= 1; i--) if (g[i] !== undefined) return KP_KINDS[i - 1]!;
  throw new Error('label rules: no group matched');
}

/** Close misspellings (difflib, 0.8) of common names. Insertion order matters for ties. */
const VOC: readonly (readonly [string, Kind])[] = [
  ['saturates', 'sat'], ['sugar', 'sugar'], ['suger', 'sugar'], ['seker', 'sugar'], ['calorias', 'kcal'],
  ['calories', 'kcal'], ['dietary', 'fibre'], ['sodyum', 'sodium'], ['energy', 'kcal'], ['enerji', 'kcal'],
  ['energetico', 'kcal'], ['protein', 'protein'], ['proteinas', 'protein'], ['carbohydrate', 'carbs'],
  ['carbohydrates', 'carbs'], ['carboidratos', 'carbs'], ['karbonhidrat', 'carbs'], ['sugars', 'sugar'],
  ['acucares', 'sugar'], ['sekerler', 'sugar'], ['saturated', 'sat'], ['saturadas', 'sat'], ['gorduras', 'fat'],
  ['doymus', 'sat'], ['adicionados', 'added'], ['sodium', 'sodium'], ['sodio', 'sodium'], ['fibras', 'fibre'],
  ['cholesterol', 'other'], ['colesterol', 'other'],
];
const VOC_WORDS = VOC.map(([w]) => w);
const VOC_KIND = new Map<string, Kind>(VOC);
const LONG_WORD = new PyRe('[a-z]{5,}');

/** Which nutrient a printed name is (Python `kind`), or null. */
export function kind(t: string): Kind | null {
  const f = fold(t);
  for (const [k, p] of KEYS) if (p.test(f)) return k;
  for (const m of LONG_WORD.finditer(f)) {
    const hit = closestMatch(m.g[0]!, VOC_WORDS, 0.8);
    if (hit !== null) return VOC_KIND.get(hit)!;
  }
  return null;
}

// Numbers: an optional '<', digits with . or , and an optional unit.
const NUM = new PyRe(String.raw`(?i)(?<![\w.,])([<≤]?)(\s*)(\d+(?:[.,]\d+)*)\s*(kcal|k\s?cal|kj|mg|mcg|µg|ug|g|ğ|ml|%)?(?![\w])`);
const THOUSANDS = new PyRe(String.raw`\d{1,3}\.\d{3}`);
const LOST_POINT = new PyRe(String.raw`0\d+`);

/** Python `num`: one printed number, or null when its meaning is unsure. */
export function num(s0: string): number | null {
  const s = replaceAll(s0, ',', '.');
  if (s.split('.').length - 1 > 1) return null;
  if (THOUSANDS.fullmatch(s) && !s.startsWith('0.')) return null; // 1,200: thousands or decimals? unsure
  if (LOST_POINT.fullmatch(s)) return null; // "03" = a lost decimal point
  return pyFloat(s);
}

const CLEAN_KCAL = new PyRe(String.raw`(?i)(?<=\d)(\s?)(kcal|kj)[a-z](?![a-z])`);
const CLEAN_O = new PyRe(String.raw`(?<![A-Za-z])[Oo](?=[.,]\d|\s?m?g\b|\s?ğ|$)`);
const CLEAN_EURO = new PyRe(String.raw`(?<=\d)\s*€`);
const ZERO_LOOKALIKES = ['O', 'o', 'Q', 'D', '°', '〇', '。'];

/** Python `clean`: fix a few common misreads. */
export function clean(t0: string): string {
  let t = replaceAll(replaceAll(replaceAll(replaceAll(replaceAll(t0, '（', '('), '）', ')'), '：', ':'), '，', ','), '％', '%');
  if (ZERO_LOOKALIKES.includes(pyStrip(t))) return '0';
  t = CLEAN_KCAL.sub(t, (m, orig) => orig.slice(m.start, m.start + m.g[1]!.length + m.g[2]!.length));
  t = CLEAN_O.sub(t, () => '0');
  return CLEAN_EURO.sub(t, () => ' g');
}

/** Python `lines`: one pass's lines with their box and words. */
export function lines(p: LabelPass): Line[] {
  const out: Line[] = [];
  for (const l of p.lines) {
    const q = l.q;
    const x0 = Math.min(q[0][0], q[3][0]);
    const x1 = Math.max(q[1][0], q[2][0]);
    const yl = (q[0][1] + q[3][1]) / 2;
    const yr = (q[1][1] + q[2][1]) / 2;
    const h = Math.abs(q[3][1] - q[0][1]) + 1e-6;
    const o: Line = { t: clean(l.t), x0, x1, yl, yr, h, cy: (yl + yr) / 2, s: null, words: [] };
    if (o.x1 - o.x0 < 0.5 * o.h * 0.3) continue;
    const w = o.x1 - o.x0;
    o.s = w > 4 * o.h ? (o.yr - o.yl) / w : null;
    o.words = l.w.map((x) => [
      clean(x.t),
      (x.q[0][0] + x.q[3][0]) / 2,
      (x.q[1][0] + x.q[2][0]) / 2,
      (0 + x.q[0][1] + x.q[1][1] + x.q[2][1] + x.q[3][1]) / 4,
    ] as const);
    out.push(o);
  }
  return out;
}

const DIGITS_1_2 = new PyRe(String.raw`\d\d?`);
const SPACES = new PyRe(String.raw`\s+`);

/** Python `toks`: the numbers in one line, each with an x position from the word boxes. */
export function toks(o: Line): Tok[] {
  const r: Tok[] = [];
  const n = o.t.length;
  const pos: [number, number, number, number, number][] = [];
  let i = 0;
  for (const [t, a, b, cy] of o.words) {
    const j = o.t.indexOf(t, i);
    if (j < 0) continue;
    pos.push([j, j + t.length, a, b, cy]);
    i = j + t.length;
  }
  const xy = (c: number): [number, number] => {
    for (const [a, b, xa, xb, cy] of pos) if (a <= c && c < b) return [xa + ((xb - xa) * (c - a + 0.5)) / (b - a), cy];
    return [o.x0 + ((o.x1 - o.x0) * c) / Math.max(n, 1), o.cy];
  };
  const depth: number[] = [0];
  for (let k = 0; k < n; k++) {
    const ch = o.t[k]!;
    depth.push(Math.max(0, depth[k]! + ('(['.includes(ch) ? 1 : 0) - (')]'.includes(ch) ? 1 : 0)));
  }
  for (const m of NUM.finditer(o.t)) {
    const lt = m.g[1]!;
    const s2 = m.start + lt.length + m.g[2]!.length;
    const raw = m.g[3]!;
    const unit = m.g[4];
    const before = o.t.slice(Math.max(0, m.start - 3), m.start);
    const after = o.t.slice(m.end, m.end + 2);
    const pct = unit === '%' || before.includes('%') || pyStrip(after).startsWith('%') || before.includes('*');
    const [x, y] = xy(Math.floor((s2 + s2 + raw.length) / 2));
    const u = replaceAll(replaceAll(unit ?? '', ' ', ''), 'ğ', 'g');
    r.push({ v: num(raw), raw, lt: lt !== '', u, pct, paren: depth[s2]! > 0, x, y, c: m.start, h: o.h, line: o });
  }
  // "79 33 g" = a lost decimal point: not a number we can trust
  for (let k = 0; k + 1 < r.length; k++) {
    const a = r[k]!;
    const b = r[k + 1]!;
    if (
      !a.u &&
      !a.raw.includes('.') &&
      !a.raw.includes(',') &&
      DIGITS_1_2.fullmatch(b.raw) &&
      b.u &&
      SPACES.fullmatch(o.t.slice(a.c + a.raw.length, b.c) || 'x') &&
      Math.abs(b.x - a.x) < 3 * o.h
    ) {
      a.v = null;
      b.v = null;
    }
  }
  return r;
}

export const TITLE = new PyRe('besin|qida|nutri|facts|naehr|nahrwert|valeur|ogeler');
const NAME_ENDS_AND = new PyRe(String.raw`\b(ve|and|va|e)\s*$`);
const NAME_HAS_UNIT = new PyRe('kcal|kj|valor energ');
const NAME_DROP = new PyRe(String.raw`\([^)]*\)|\d\S*`);

/** Python `name`: the kind of a printed name; null if the line is running text, a title or a bare number. */
export function name(o: Line): Kind | null {
  const f = fold(o.t);
  const k = kind(o.t);
  if (k === 'kcal' && (TITLE.test(f) || NAME_ENDS_AND.test(f)) && !NAME_HAS_UNIT.test(f)) return null;
  if (k && (o.t.length > 95 || (pySplit(NAME_DROP.sub(o.t, () => '')).length > 7 && !o.t.includes('/')))) return null;
  return k;
}
