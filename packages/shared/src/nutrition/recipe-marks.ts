/**
 * Bold and italic in a recipe's instructions, and its numbered list. The text itself stays plain (older apps and the
 * website read it as it is); the styles are kept beside it. In the app positions are JavaScript string positions; the
 * database counts characters (an emoji is 1 there and 2 here), so `marksToDb` / `marksFromDb` translate.
 */
export type TextMark = { from: number; to: number; style: 'b' | 'i' };
export type TextRun = { text: string; bold: boolean; italic: boolean };
export type MarkedText = { text: string; marks: TextMark[] };
export type Selection = { start: number; end: number };

/** The most styled pieces the database keeps per recipe. */
export const MAX_RECIPE_MARKS = 500;

/** Sorted, inside the text, with touching pieces of one style joined. */
function tidy(marks: readonly TextMark[], length: number): TextMark[] {
  const out: TextMark[] = [];
  for (const style of ['b', 'i'] as const) {
    let last: TextMark | null = null;
    const mine = marks.filter((m) => m.style === style).map((m) => ({ ...m, from: Math.max(0, m.from), to: Math.min(length, m.to) }));
    for (const m of mine.filter((x) => x.to > x.from).sort((a, b) => a.from - b.from)) {
      if (last && m.from <= last.to) last.to = Math.max(last.to, m.to);
      else out.push((last = m));
    }
  }
  return out.sort((a, b) => a.from - b.from || a.style.localeCompare(b.style));
}

/** The styles after the text box changed `before` into `after`: typing at the end of a bold word stays bold, right before it does not. */
export function editMarks(marks: readonly TextMark[], before: string, after: string): TextMark[] {
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before[head] === after[head]) head += 1;
  let tail = 0;
  while (tail < most - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  const oldEnd = before.length - tail;
  const newEnd = after.length - tail;
  const grow = after.length - before.length;
  const typed = oldEnd === head;
  const from = (x: number) => (x < head ? x : x >= oldEnd ? x + grow : head);
  const to = (x: number) => (x < head || (x === head && !typed) ? x : x >= oldEnd ? x + grow : newEnd);
  return tidy(marks.map((m) => ({ ...m, from: from(m.from), to: to(m.to) })), after.length);
}

/** Is all of the selection in this style? */
export const isMarked = (marks: readonly TextMark[], style: TextMark['style'], { start, end }: Selection): boolean =>
  end > start && marks.some((m) => m.style === style && m.from <= start && m.to >= end);

/** The Bold or Italic button on a selection: all of it styled = take the style off, else put it on all of it. */
export function toggleMark(marks: readonly TextMark[], style: TextMark['style'], sel: Selection, length: number): TextMark[] {
  if (sel.end <= sel.start) return [...marks];
  if (!isMarked(marks, style, sel)) return tidy([...marks, { style, from: sel.start, to: sel.end }], length);
  return tidy(marks.flatMap((m) => (m.style === style ? [{ ...m, to: Math.min(m.to, sel.start) }, { ...m, from: Math.max(m.from, sel.end) }] : [m])), length);
}

/** The text cut where a style starts or ends, for showing it. */
export function markRuns(text: string, marks: readonly TextMark[]): TextRun[] {
  const clean = tidy(marks, text.length);
  const cuts = [...new Set([0, text.length, ...clean.flatMap((m) => [m.from, m.to])])].sort((a, b) => a - b);
  const has = (style: TextMark['style'], start: number, end: number) => clean.some((m) => m.style === style && m.from <= start && m.to >= end);
  return cuts.slice(0, -1).map((c, i) => ({ text: text.slice(c, cuts[i + 1]), bold: has('b', c, cuts[i + 1]!), italic: has('i', c, cuts[i + 1]!) }));
}

/** The text without the empty space around it, styles moved along. */
export function trimMarked(text: string, marks: readonly TextMark[]): MarkedText {
  const cut = text.length - text.trimStart().length;
  const trimmed = text.trim();
  return { text: trimmed, marks: tidy(marks.map((m) => ({ ...m, from: m.from - cut, to: m.to - cut })), trimmed.length) };
}

/** What the database saves: positions counted in whole characters. */
export function marksToDb(text: string, marks: readonly TextMark[]): TextMark[] {
  const count = (at: number) => [...text.slice(0, at)].length;
  return tidy(marks, text.length)
    .map((m) => ({ from: count(m.from), to: count(m.to), style: m.style }))
    .filter((m) => m.to > m.from)
    .slice(0, MAX_RECIPE_MARKS);
}

/** The saved styles for this text; anything that does not fit it is left out, never shown on the wrong words. */
export function marksFromDb(text: string, saved: unknown): TextMark[] {
  if (!Array.isArray(saved) || saved.length === 0) return [];
  const at = [0];
  for (const c of text) at.push(at[at.length - 1]! + c.length);
  const marks: TextMark[] = [];
  for (const m of saved as Partial<Record<keyof TextMark, unknown>>[]) {
    const from = typeof m?.from === 'number' ? at[m.from] : undefined;
    const to = typeof m?.to === 'number' ? at[m.to] : undefined;
    if (from !== undefined && to !== undefined && (m.style === 'b' || m.style === 'i')) marks.push({ from, to, style: m.style });
  }
  return tidy(marks, text.length);
}

// ---- The numbered list: lines that start "1. ", "2. " ----------------------------------------------------------------

const NUMBER = /^\d+\. /;
type Line = { at: number; text: string };

function linesOf(text: string): Line[] {
  let at = 0;
  return text.split('\n').map((line) => {
    const out = { at, text: line };
    at += line.length + 1;
    return out;
  });
}

type Edited = MarkedText & { selection: Selection };

/** Puts a new number (null = none) at the start of some lines; styles and the cursor move along. */
function renumber(text: string, marks: readonly TextMark[], sel: Selection, wanted: (line: Line, index: number) => number | null): Edited {
  let out = '';
  const moves: { at: number; cut: number; add: number }[] = [];
  linesOf(text).forEach((line, i) => {
    const old = NUMBER.exec(line.text)?.[0] ?? '';
    const n = wanted(line, i);
    const next = n === null ? '' : `${n}. `;
    if (old !== next) moves.push({ at: line.at, cut: old.length, add: next.length });
    out += (i === 0 ? '' : '\n') + next + line.text.slice(old.length);
  });
  // A position at the start of a line goes after its number; a style that ends there does not grow over the number.
  const move = (x: number, isEnd: boolean) =>
    moves.reduce((sum, m) => (isEnd ? x <= m.at : x < m.at) ? sum : sum + m.add - Math.min(m.cut, x - m.at), x);
  return {
    text: out,
    marks: tidy(marks.map((m) => ({ ...m, from: move(m.from, false), to: move(m.to, true) })), out.length),
    selection: { start: move(sel.start, false), end: move(sel.end, false) },
  };
}

/** Numbers each run of numbered lines on from its first line. */
function inOrder(text: string, marks: readonly TextMark[], sel: Selection): Edited {
  let last: number | null = null;
  return renumber(text, marks, sel, (line) => {
    const own = NUMBER.exec(line.text);
    last = own ? (last === null ? parseInt(own[0], 10) : last + 1) : null;
    return last;
  });
}

/** The list button: numbers the lines of the selection 1. 2. 3., on from a list right above; all numbered already = takes the numbers off. */
export function toggleNumbers(text: string, marks: readonly TextMark[], sel: Selection): Edited {
  const lines = linesOf(text);
  const touched = lines.map((l) => l.at <= sel.end && l.at + l.text.length >= sel.start);
  const many = touched.filter(Boolean).length > 1;
  // Blank lines between steps stay blank; on a single blank line the button starts a list.
  const mine = lines.map((l, i) => touched[i]! && !(many && l.text.trim() === ''));
  const off = mine.some(Boolean) && lines.every((l, i) => !mine[i] || NUMBER.test(l.text));
  let last = 0;
  const done = renumber(text, marks, sel, (line, i) => {
    const own = NUMBER.exec(line.text);
    if (mine[i]) return off ? null : (last += 1);
    if (own) return (last = parseInt(own[0], 10));
    if (!(touched[i] && line.text.trim() === '')) last = 0;
    return null;
  });
  return off ? done : inOrder(done.text, done.marks, done.selection);
}

/**
 * Return pressed in the list: the next line gets the next number, and the lines below move up one. Return on a line with
 * only a number ends the list. Null when the change was anything else.
 */
export function continueNumbers(before: string, after: string, marks: readonly TextMark[], cursor: number): Edited | null {
  if (after.length !== before.length + 1 || after[cursor - 1] !== '\n' || after.slice(0, cursor - 1) + after.slice(cursor) !== before) return null;
  const start = before.lastIndexOf('\n', cursor - 2) + 1;
  const line = after.slice(start, cursor - 1);
  const number = NUMBER.exec(line)?.[0];
  if (!number) return null;
  if (line === number && (after[cursor] === undefined || after[cursor] === '\n')) {
    const text = after.slice(0, start) + after.slice(cursor);
    return { text, marks: editMarks(marks, before, text), selection: { start, end: start } };
  }
  const add = `${parseInt(number, 10) + 1}. `;
  const text = after.slice(0, cursor) + add + after.slice(cursor);
  const at = cursor + add.length;
  return inOrder(text, editMarks(marks, before, text), { start: at, end: at });
}

/** The steps of the recipe page with their styles: the same steps as `recipeSteps`. */
export function recipeStepRuns(howTo: string, marks: readonly TextMark[]): TextRun[][] {
  return linesOf(howTo).flatMap(({ at, text }) => {
    const step = text.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim();
    if (step === '') return [];
    const start = at + text.trimEnd().length - step.length;
    return [markRuns(step, marks.map((m) => ({ ...m, from: m.from - start, to: m.to - start })))];
  });
}
