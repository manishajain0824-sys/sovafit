// Small helpers that make JavaScript behave like the Python 3.9 the label rules were written and tested in.
// The rules are frozen: the same text must give the same numbers on the phone as in the test script. Python and
// JavaScript differ in quiet ways (what counts as a letter, digit or space; ignore-case matching; rounding; '%g';
// the order a set is walked in), so each difference has one helper here. Hermes runs this: no \p{..}, no `u`/`d`/`v`
// regex flags; lookbehind is fine (already used in this package).

import { PY_COMBINING_BELOW_900, PY_DIGIT, PY_LETTER, PY_SPACE, PY_WORD } from './unicode-tables';

type Range = readonly [number, number];

function decode(hex: string): Range[] {
  const out: Range[] = [];
  for (let i = 0; i < hex.length; i += 8) out.push([parseInt(hex.slice(i, i + 4), 16), parseInt(hex.slice(i + 4, i + 8), 16)]);
  return out;
}

const WORD = decode(PY_WORD);
const DIGIT = decode(PY_DIGIT);
const SPACE = decode(PY_SPACE);
const LETTER = decode(PY_LETTER);
const COMBINING = decode(PY_COMBINING_BELOW_900);

function find(r: Range[], code: number): Range | undefined {
  let lo = 0;
  let hi = r.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const m = r[mid]!;
    if (code < m[0]) hi = mid - 1;
    else if (code > m[1]) lo = mid + 1;
    else return m;
  }
  return undefined;
}

/** Python `str.isspace()` (= regex \s) for one UTF-16 unit. */
export const isPySpace = (ch: string): boolean => ch.length > 0 && find(SPACE, ch.charCodeAt(0)) !== undefined;
/** `unicodedata.combining(c) != 0 and ord(c) < 0x900`: the accents `fold` removes. */
export const isCombiningBelow900 = (code: number): boolean => code < 0x900 && find(COMBINING, code) !== undefined;

function classBody(r: Range[]): string {
  const u = (n: number) => '\\u' + n.toString(16).padStart(4, '0');
  return r.map(([a, b]) => (a === b ? u(a) : u(a) + '-' + u(b))).join('');
}
const W = classBody(WORD);
const D = classBody(DIGIT);
const S = classBody(SPACE);
const L = classBody(LETTER);
const B = `(?:(?<=[${W}])(?![${W}])|(?<![${W}])(?=[${W}]))`;

/**
 * Python regex source -> JavaScript source with Python's meaning: \w \W \d \D \s \S \b by Python's Unicode tables,
 * `.` never matches only \n, `$` also matches before a final \n, and [^\W\d_] (letters) as its own class.
 * Only the syntax the label rules use is supported; anything else throws when the pattern is first used
 * (a test builds every pattern: PyRe.all).
 */
export function translatePy(src: string): string {
  let out = '';
  let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '\\') {
      const n = src[i + 1] ?? '';
      i++;
      if (inClass) {
        if (n === 'w') out += W;
        else if (n === 'd') out += D;
        else if (n === 's') out += S;
        else if ('WDSbBAZ'.includes(n)) throw new Error(`label rules: unsupported \\${n} in a class: ${src}`);
        else out += '\\' + n;
        continue;
      }
      if (n === 'w') out += `[${W}]`;
      else if (n === 'W') out += `[^${W}]`;
      else if (n === 'd') out += `[${D}]`;
      else if (n === 'D') out += `[^${D}]`;
      else if (n === 's') out += `[${S}]`;
      else if (n === 'S') out += `[^${S}]`;
      else if (n === 'b') out += B;
      else if ('BAZ'.includes(n) || /[0-9]/.test(n)) throw new Error(`label rules: unsupported \\${n}: ${src}`);
      else out += '\\' + n;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      out += c;
      continue;
    }
    if (c === '[') {
      if (src.startsWith('[^\\W\\d_]', i)) {
        out += `[${L}]`;
        i += '[^\\W\\d_]'.length - 1;
        continue;
      }
      inClass = true;
      out += c;
      if (src[i + 1] === '^') {
        out += '^';
        i++;
      }
      if (src[i + 1] === ']') throw new Error(`label rules: unsupported leading ] in a class: ${src}`);
      continue;
    }
    if (c === '.') out += '[^\\n]';
    else if (c === '$') out += '(?=\\n?$)';
    else out += c;
  }
  return out;
}

// re.IGNORECASE: Python compares the lowercase of each character (plus a few pairs such as ı/i, ſ/s, µ/μ). We match
// a lowercase pattern against a folded copy of the text of the same length, so positions stay the same. Only letters
// the ignore-case patterns spell out are folded; every other character keeps its own class (\w, \d, \s).
const CI_LITERALS = new Set('abcdefghijklmnopqrstuvwxyzçãğµ'.split(''));
const CI_SAME: Record<string, string> = { ı: 'i', ſ: 's', μ: 'µ' };
export function ciFold(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    const lower = c.toLowerCase()[0] ?? c; // first unit of the lowercase = Python's simple lowercase (İ -> i)
    const m = CI_SAME[lower] ?? lower;
    out += CI_LITERALS.has(m) ? m : c;
  }
  return out;
}

export interface PyMatch {
  /** Start and end in the original text (code units). */
  start: number;
  end: number;
  /** Group texts, 0 = whole match. For an ignore-case pattern these come from the folded text (same length). */
  g: (string | undefined)[];
}

/** One Python regex. Patterns starting with (?i) match like re.IGNORECASE. */
export class PyRe {
  readonly ci: boolean;
  /** Every pattern made, so a test can build them all (they are built on first use, not on import). */
  static readonly all: PyRe[] = [];
  private readonly body: string;
  private built: { src: string; global: RegExp } | undefined;
  private atStart: RegExp | undefined;
  private whole: RegExp | undefined;

  constructor(pattern: string) {
    this.ci = pattern.startsWith('(?i)');
    this.body = this.ci ? pattern.slice(4) : pattern;
    PyRe.all.push(this);
  }

  /** Translates and builds the pattern; throws on syntax the label rules don't support. */
  build(): { src: string; global: RegExp } {
    if (this.built) return this.built;
    const body = this.body;
    if (this.ci) {
      // ignore-case works by folding the text, so the pattern itself must spell its letters in folded form
      for (let i = 0; i < body.length; i++) {
        const c = body[i]!;
        if (c === '\\') i++;
        else if (c.toLowerCase() !== c.toUpperCase() && !CI_LITERALS.has(c) && c !== 'ı') throw new Error(`label rules: fold-unsafe letter ${c}`);
      }
    }
    const src = translatePy(body);
    this.built = { src, global: new RegExp(src, 'g') };
    return this.built;
  }

  private get src(): string {
    return this.build().src;
  }

  private get global(): RegExp {
    return this.build().global;
  }

  private prep(s: string): string {
    return this.ci ? ciFold(s) : s;
  }

  private static toMatch(m: RegExpExecArray): PyMatch {
    return { start: m.index, end: m.index + m[0].length, g: Array.from(m) };
  }

  /** re.search */
  search(s: string): PyMatch | null {
    this.global.lastIndex = 0;
    const m = this.global.exec(this.prep(s));
    return m ? PyRe.toMatch(m) : null;
  }

  test(s: string): boolean {
    return this.search(s) !== null;
  }

  /** re.finditer, all at once (the label patterns never match empty text). */
  finditer(s: string): PyMatch[] {
    const t = this.prep(s);
    const out: PyMatch[] = [];
    this.global.lastIndex = 0;
    for (let m = this.global.exec(t); m; m = this.global.exec(t)) {
      if (m[0] === '') this.global.lastIndex++;
      out.push(PyRe.toMatch(m));
    }
    return out;
  }

  /** len(re.findall(...)) */
  count(s: string): number {
    return this.finditer(s).length;
  }

  /** re.match: only at the start. */
  match(s: string): PyMatch | null {
    this.atStart ??= new RegExp(`^(?:${this.src})`);
    const m = this.atStart.exec(this.prep(s));
    return m ? PyRe.toMatch(m) : null;
  }

  /** re.fullmatch */
  fullmatch(s: string): PyMatch | null {
    this.whole ??= new RegExp(`^(?:${this.src})$`);
    const m = this.whole.exec(this.prep(s));
    return m ? PyRe.toMatch(m) : null;
  }

  /** re.sub with a function given the match and the original text. */
  sub(s: string, repl: (m: PyMatch, original: string) => string): string {
    let out = '';
    let last = 0;
    for (const m of this.finditer(s)) {
      out += s.slice(last, m.start) + repl(m, s);
      last = m.end;
    }
    return out + s.slice(last);
  }
}

/** Python `str.strip()` / `rstrip()` / `split()` with Python's whitespace. */
export function pyStrip(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && isPySpace(s[a]!)) a++;
  while (b > a && isPySpace(s[b - 1]!)) b--;
  return s.slice(a, b);
}
export function pyRstrip(s: string): string {
  let b = s.length;
  while (b > 0 && isPySpace(s[b - 1]!)) b--;
  return s.slice(0, b);
}
export function pySplit(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const c of s) {
    if (c.length === 1 && isPySpace(c)) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

/** Python `float(s)` for a string of (any script's) digits with at most one '.'. */
export function pyFloat(s: string): number {
  let ascii = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    const r = find(DIGIT, c.charCodeAt(0));
    ascii += r ? String((c.charCodeAt(0) - r[0]) % 10) : c;
  }
  return Number(ascii);
}

/** Exact decimal digits of a finite a > 0: a = 0.d1d2d3... x 10^point (trailing zeros removed). */
function exactDigits(a: number): { digits: string; point: number } {
  const s = a.toPrecision(100); // the spec makes this exact to 100 significant digits
  let digits: string;
  let point: number;
  const e = s.indexOf('e');
  if (e >= 0) {
    digits = s.slice(0, e).replace('.', '');
    point = Number(s.slice(e + 1)) + 1;
  } else {
    const [ip = '', fp = ''] = s.split('.');
    if (ip !== '0') {
      digits = ip + fp;
      point = ip.length;
    } else {
      let z = 0;
      while (fp[z] === '0') z++;
      digits = fp.slice(z);
      point = -z;
    }
  }
  digits = digits.replace(/0+$/, '');
  return { digits: digits || '0', point };
}

/** Keep `keep` leading digits, rounding half to even on the exact value. Returns the kept integer as a string. */
function roundDigits(digits: string, keep: number): string {
  if (keep >= digits.length) return digits.padEnd(Math.max(keep, 0), '0') || '0';
  if (keep < 0) return '0';
  const kept = digits.slice(0, keep);
  const rest = digits.slice(keep);
  const lastOdd = keep > 0 && Number(kept[keep - 1]) % 2 === 1;
  const up = rest[0]! > '5' || (rest[0] === '5' && (/[1-9]/.test(rest.slice(1)) || lastOdd));
  if (!up) return kept || '0';
  const arr = (kept || '0').split('').map(Number);
  let i = arr.length - 1;
  while (i >= 0 && arr[i] === 9) {
    arr[i] = 0;
    i--;
  }
  if (i < 0) arr.unshift(1);
  else arr[i] = arr[i]! + 1;
  return arr.join('');
}

/** Python `round(x, nd)` (half to even on the exact binary value); `pyRound(x, 0)` is Python's `round(x)`. */
export function pyRound(x: number, nd: number): number {
  if (!Number.isFinite(x) || x === 0) return x;
  const a = Math.abs(x);
  if (a >= 2 ** 52 && nd >= 0) return x;
  const { digits, point } = exactDigits(a);
  const keep = point + nd; // how many leading digits survive
  const v = keep < 0 ? 0 : Number(`${roundDigits(digits, keep)}e${point - keep}`);
  return x < 0 ? -v : v;
}

/** Python `'%g' % x`. */
export function pyFormatG(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  const sign = x < 0 || Object.is(x, -0) ? '-' : '';
  if (x === 0) return sign + '0';
  const { digits, point } = exactDigits(Math.abs(x));
  let k = roundDigits(digits, 6);
  let exp = point - 1; // scientific exponent of the first digit
  if (k.length > 6) {
    k = k.slice(0, 6);
    exp++;
  }
  k = k.padEnd(6, '0');
  if (exp >= -4 && exp < 6) {
    let s: string;
    if (exp >= 0) s = k.slice(0, exp + 1) + '.' + k.slice(exp + 1);
    else s = '0.' + '0'.repeat(-exp - 1) + k;
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return sign + s;
  }
  let m = k[0]! + '.' + k.slice(1);
  m = m.replace(/0+$/, '').replace(/\.$/, '');
  const e = Math.abs(exp);
  return `${sign}${m}e${exp < 0 ? '-' : '+'}${e < 10 ? '0' : ''}${e}`;
}

/** Python `10 ** -n` for a whole n >= 0 (n = 0 gives the int 1). */
export const pyTenToMinus = (n: number): number => (n === 0 ? 1 : Number(`1e-${n}`));

/** `sorted(xs, key=...)`: stable, ascending by a number. */
export function sortedBy<T>(xs: readonly T[], key: (t: T) => number): T[] {
  return xs
    .map((v, i) => ({ v, i, k: key(v) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i))
    .map((z) => z.v);
}

/** `sorted(nums)[len(nums)//2]` */
export function upperMedian(nums: readonly number[]): number {
  const s = sortedBy(nums, (n) => n);
  const v = s[Math.floor(s.length / 2)];
  if (v === undefined) throw new Error('label rules: median of nothing');
  return v;
}

/** `max(xs, key=...)`: the first of the largest. */
export function maxBy<T>(xs: readonly T[], key: (t: T) => number): T {
  let best: T | undefined;
  let bk = -Infinity;
  let first = true;
  for (const x of xs) {
    const k = key(x);
    if (first || k > bk) {
      best = x;
      bk = k;
      first = false;
    }
  }
  if (first) throw new Error('label rules: max of nothing');
  return best as T;
}

/** Python `max(a, b)` / `min(a, b)`: the first wins a tie (unlike Math.max on -0/0). */
export const pyMax = (a: number, b: number): number => (b > a ? b : a);
export const pyMin = (a: number, b: number): number => (b < a ? b : a);
/** Python `max(xs)` / `min(xs)` of a non-empty list. */
export const listMax = (xs: readonly number[]): number => maxBy(xs, (x) => x);
export const listMin = (xs: readonly number[]): number => minBy(xs, (x) => x);

/** `min(xs, key=...)`: the first of the smallest. */
export function minBy<T>(xs: readonly T[], key: (t: T) => number): T {
  return maxBy(xs, (x) => -key(x));
}

// --- the order CPython 3.9 walks a set of numbers in -----------------------------------------------------------
// Two rules take the first best of a set (`max(set(...), key=...)`). With ties the winner depends on CPython's hash
// table layout, which is fixed and documented in its source (Objects/setobject.c, Python/pyhash.c). We rebuild it.

const HASH_BITS = 61n;
const MODULUS = (1n << HASH_BITS) - 1n;

/** CPython `hash(x)` for a finite float (an int with the same value hashes the same). */
export function pyHashNumber(x: number): bigint {
  if (x === 0) return 0n;
  const a = Math.abs(x);
  // a = mant * 2^exp exactly, mant a whole number below 2^53
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, a);
  const hi = view.getUint32(0);
  const lo = view.getUint32(4);
  const bexp = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let exp: number;
  if (bexp === 0) exp = -1074;
  else {
    mant |= 1n << 52n;
    exp = bexp - 1075;
  }
  const e = ((exp % 61) + 61) % 61;
  let h = ((mant % MODULUS) << BigInt(e)) % MODULUS;
  if (x < 0) h = -h;
  if (h === -1n) h = -2n;
  return h;
}

const PERTURB_SHIFT = 5n;
const LINEAR_PROBES = 9;

/** The values of `set(xs)` in CPython 3.9's iteration order (equal numbers kept once, the first one). */
export function pySetOrder(xs: readonly number[]): number[] {
  let mask = 7;
  let table: ({ key: number; hash: bigint } | null)[] = new Array<null>(8).fill(null);
  let fill = 0;
  let used = 0;
  const u64 = (h: bigint) => BigInt.asUintN(64, h);

  const insertClean = (t: ({ key: number; hash: bigint } | null)[], m: number, key: number, hash: bigint) => {
    let perturb = u64(hash);
    let i = Number(u64(hash) & BigInt(m));
    for (;;) {
      if (t[i] === null) {
        t[i] = { key, hash };
        return;
      }
      if (i + LINEAR_PROBES <= m) {
        for (let j = 1; j <= LINEAR_PROBES; j++) {
          if (t[i + j] === null) {
            t[i + j] = { key, hash };
            return;
          }
        }
      }
      perturb >>= PERTURB_SHIFT;
      i = Number((BigInt(i) * 5n + 1n + perturb) & BigInt(m));
    }
  };

  const resize = (minused: number) => {
    let size = 8;
    while (size <= minused) size <<= 1;
    const next: ({ key: number; hash: bigint } | null)[] = new Array<null>(size).fill(null);
    for (const e of table) if (e) insertClean(next, size - 1, e.key, e.hash);
    table = next;
    mask = size - 1;
  };

  const add = (key: number) => {
    const hash = pyHashNumber(key);
    let i = Number(u64(hash) & BigInt(mask));
    let at: number;
    if (table[i] === null) at = i;
    else {
      let perturb = u64(hash);
      search: for (;;) {
        const e = table[i]!;
        if (e.hash === hash && e.key === key) return;
        if (i + LINEAR_PROBES <= mask) {
          for (let j = 1; j <= LINEAR_PROBES; j++) {
            const f = table[i + j];
            if (f === null) {
              at = i + j;
              break search;
            }
            if (f && f.hash === hash && f.key === key) return;
          }
        }
        perturb >>= PERTURB_SHIFT;
        i = Number((BigInt(i) * 5n + 1n + perturb) & BigInt(mask));
        if (table[i] === null) {
          at = i;
          break;
        }
      }
    }
    table[at] = { key, hash };
    fill++;
    used++;
    if (fill * 5 >= mask * 3) resize(used > 50000 ? used * 2 : used * 4);
  };

  for (const x of xs) add(x);
  return table.filter((e): e is { key: number; hash: bigint } => e !== null).map((e) => e.key);
}

// --- difflib.get_close_matches(word, possibilities, 1, cutoff) ------------------------------------------------

/** difflib.SequenceMatcher(None, a, b).ratio() for short strings (no junk, no autojunk below 200 characters). */
export function sequenceRatio(a: string, b: string): number {
  const b2j = new Map<string, number[]>();
  for (let j = 0; j < b.length; j++) {
    const list = b2j.get(b[j]!);
    if (list) list.push(j);
    else b2j.set(b[j]!, [j]);
  }
  const longest = (alo: number, ahi: number, blo: number, bhi: number): [number, number, number] => {
    let besti = alo;
    let bestj = blo;
    let bestsize = 0;
    let j2len = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>();
      for (const j of b2j.get(a[i]!) ?? []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) ?? 0) + 1;
        next.set(j, k);
        if (k > bestsize) {
          besti = i - k + 1;
          bestj = j - k + 1;
          bestsize = k;
        }
      }
      j2len = next;
    }
    while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) {
      besti--;
      bestj--;
      bestsize++;
    }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && a[besti + bestsize] === b[bestj + bestsize]) bestsize++;
    return [besti, bestj, bestsize];
  };
  let matches = 0;
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop()!;
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k) {
      matches += k;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
  }
  const length = a.length + b.length;
  return length ? (2.0 * matches) / length : 1.0;
}

/** difflib.get_close_matches(word, possibilities, n=1, cutoff)[0], or null. */
export function closestMatch(word: string, possibilities: readonly string[], cutoff: number): string | null {
  let best: [number, string] | null = null;
  for (const x of possibilities) {
    const r = sequenceRatio(x, word);
    if (r < cutoff) continue;
    if (!best || r > best[0] || (r === best[0] && x > best[1])) best = [r, x];
  }
  return best ? best[1] : null;
}
