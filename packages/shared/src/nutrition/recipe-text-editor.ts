import { continueNumbers, editMarks, isMarked, toggleMark, toggleNumbers, type MarkedText, type Selection, type TextMark } from './recipe-marks';

/**
 * The Recipe Editor's Instructions box: its text with bold and italic, the numbered list, and its own undo and redo.
 * Pure: every change gives a new state, and the text box only draws it.
 */
type Style = TextMark['style'];
type Kind = 'type' | 'delete' | 'other';
/** One step of Undo or Redo: the text, and where the cursor or selection was in it. */
type Moment = { doc: MarkedText; selection: Selection };
export type TextEditor = {
  doc: MarkedText;
  past: Moment[];
  next: Moment[];
  last: Kind;
  /** Bold or Italic tapped with nothing selected: the styles of the next letters typed at `at`. */
  pen: { at: number; styles: Style[] } | null;
  /** The most characters the text may have. */
  max: number;
};
/** `selection` is where the cursor must go (null = leave it to the text box). */
export type TextEditorStep = { editor: TextEditor; selection: Selection | null };

const MOST_UNDO = 100;

export const startTextEditor = (doc: MarkedText, max: number): TextEditor => ({ doc, past: [], next: [], last: 'other', pen: null, max });

const put = (e: TextEditor, selection: Selection, doc: MarkedText, kind: Kind = 'other', joins = false): TextEditor => ({
  ...e,
  doc,
  past: joins ? e.past : [...e.past, { doc: e.doc, selection }].slice(-MOST_UNDO),
  next: [],
  last: kind,
  pen: null,
});

const stay = (editor: TextEditor): TextEditorStep => ({ editor, selection: null });

/** The styles a letter typed at the cursor gets. */
function stylesAt(e: TextEditor, at: number): Style[] {
  if (e.pen?.at === at) return e.pen.styles;
  return (['b', 'i'] as const).filter((style) => e.doc.marks.some((m) => m.style === style && m.from < at && m.to >= at));
}

/** Is the Bold or Italic button on? */
export const styleIsOn = (e: TextEditor, style: Style, sel: Selection): boolean =>
  sel.end > sel.start ? isMarked(e.doc.marks, style, sel) : stylesAt(e, sel.start).includes(style);

/** The text box changed; `before` is where the cursor was. One Undo takes back a word (or a run of deleting), not a letter. */
export function typeText(e: TextEditor, text: string, before: Selection): TextEditorStep {
  const old = e.doc.text;
  if (text === old) return stay(e);
  const list = continueNumbers(old, text, e.doc.marks, before.start + 1);
  if (list && list.text.length <= e.max) return { editor: put(e, before, { text: list.text, marks: list.marks }), selection: list.selection };

  const grow = text.length - old.length;
  let marks = editMarks(e.doc.marks, old, text);
  const pen = e.pen;
  if (pen && grow > 0 && text.slice(0, pen.at) === old.slice(0, pen.at) && text.slice(pen.at + grow) === old.slice(pen.at)) {
    const added = { start: pen.at, end: pen.at + grow };
    for (const style of ['b', 'i'] as const) {
      // All of it on first, so that taking it off takes off all of it.
      const marked = isMarked(marks, style, added) ? marks : toggleMark(marks, style, added, text.length);
      marks = pen.styles.includes(style) ? marked : toggleMark(marked, style, added, text.length);
    }
  }

  // An emoji is two or more positions, so a step of 2 is still one tap on the keyboard.
  const kind: Kind = grow === 1 || grow === 2 ? 'type' : grow === -1 || grow === -2 ? 'delete' : 'other';
  let at = 0;
  while (at < old.length && old[at] === text[at]) at += 1;
  const newWord = kind === 'type' && /\S/.test(text[at] ?? '') && /\s/.test(text[at - 1] ?? ' ');
  const joins = kind !== 'other' && kind === e.last && !newWord && e.past.length > 0;
  return stay(put(e, before, { text, marks }, kind, joins));
}

/** The Bold or Italic button: on the selection, or (nothing selected) for what is typed next. */
export function tapStyle(e: TextEditor, style: Style, sel: Selection): TextEditorStep {
  if (sel.end > sel.start) return { editor: put(e, sel, { text: e.doc.text, marks: toggleMark(e.doc.marks, style, sel, e.doc.text.length) }), selection: sel };
  const now = stylesAt(e, sel.start);
  const styles = now.includes(style) ? now.filter((s) => s !== style) : [...now, style];
  return stay({ ...e, last: 'other', pen: { at: sel.start, styles } });
}

/** The numbered-list button. Does nothing when the numbers would not fit in the limit. */
export function tapNumbers(e: TextEditor, sel: Selection): TextEditorStep {
  const { text, marks, selection } = toggleNumbers(e.doc.text, e.doc.marks, sel);
  if (text === e.doc.text || (text.length > e.max && text.length > e.doc.text.length)) return stay(e);
  return { editor: put(e, sel, { text, marks }), selection };
}

/** The cursor moved: styles picked for another place no longer count. */
export const cursorMoved = (e: TextEditor, sel: Selection): TextEditor =>
  e.pen && (sel.start !== e.pen.at || sel.end !== e.pen.at) ? { ...e, pen: null } : e;

/** `sel` is where the cursor is now, so that Redo can put it back. */
export function undoText(e: TextEditor, sel: Selection): TextEditorStep {
  const to = e.past.at(-1);
  if (!to) return stay(e);
  const next = [...e.next, { doc: e.doc, selection: sel }];
  return { editor: { ...e, doc: to.doc, past: e.past.slice(0, -1), next, last: 'other', pen: null }, selection: to.selection };
}

export function redoText(e: TextEditor, sel: Selection): TextEditorStep {
  const to = e.next.at(-1);
  if (!to) return stay(e);
  const past = [...e.past, { doc: e.doc, selection: sel }];
  return { editor: { ...e, doc: to.doc, past, next: e.next.slice(0, -1), last: 'other', pen: null }, selection: to.selection };
}
