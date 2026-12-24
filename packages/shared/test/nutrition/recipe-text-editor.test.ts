import { describe, expect, it } from 'vitest';
import {
  cursorMoved, redoText, startTextEditor, styleIsOn, tapNumbers, tapStyle, typeText, undoText, type TextEditor, type TextMark,
} from '../../src';

const b = (from: number, to: number): TextMark => ({ from, to, style: 'b' });
const i = (from: number, to: number): TextMark => ({ from, to, style: 'i' });
const at = (n: number) => ({ start: n, end: n });
const open = (text = '', marks: TextMark[] = [], max = 4000) => startTextEditor({ text, marks }, max);

const end = (e: TextEditor) => at(e.doc.text.length);
const undo = (e: TextEditor) => undoText(e, end(e)).editor;
const redo = (e: TextEditor) => redoText(e, end(e)).editor;

/** Types letter by letter, as a keyboard does. */
function type(e: TextEditor, words: string, from = e.doc.text.length): TextEditor {
  let cursor = from;
  for (const c of words) {
    const t = e.doc.text;
    const step = typeText(e, t.slice(0, cursor) + c + t.slice(cursor), at(cursor));
    cursor = step.selection?.start ?? cursor + c.length;
    e = step.editor;
  }
  return e;
}

describe('undo and redo', () => {
  it('takes back a word at a time, and redo puts it back', () => {
    let e = type(open(), 'Mix the oats');
    e = undo(e);
    expect(e.doc.text).toBe('Mix the ');
    e = undo(e);
    expect(e.doc.text).toBe('Mix ');
    expect(redo(redo(e)).doc.text).toBe('Mix the oats');
  });
  it('takes back a run of deleting at once', () => {
    let e = open('Mix the oats');
    for (let n = 11; n >= 8; n -= 1) e = typeText(e, 'Mix the oats'.slice(0, n), at(n + 1)).editor;
    expect(e.doc.text).toBe('Mix the ');
    expect(undo(e).doc.text).toBe('Mix the oats');
  });
  it('brings styles back too, and typing after an undo ends redo', () => {
    const bold = tapStyle(open('Mix'), 'b', { start: 0, end: 3 }).editor;
    const back = undo(bold);
    expect(back.doc.marks).toEqual([]);
    expect(redo(back).doc.marks).toEqual([b(0, 3)]);
    expect(type(back, '!').next).toEqual([]);
  });
  it('with nothing to take back, stays the same', () => {
    const e = open('Mix');
    expect(undoText(e, at(0))).toEqual({ editor: e, selection: null });
    expect(redoText(e, at(0))).toEqual({ editor: e, selection: null });
  });
  it('puts the cursor or selection back where it was before the change, and redo where it was at the undo', () => {
    const bold = tapStyle(open('Mix the oats'), 'b', { start: 4, end: 7 }).editor;
    const back = undoText(bold, at(12));
    expect(back.selection).toEqual({ start: 4, end: 7 });
    expect(redoText(back.editor, at(0)).selection).toEqual(at(12));
    const list = tapNumbers(open('Mix'), at(1)).editor;
    expect(undoText(list, at(4)).selection).toEqual(at(1));
  });
  it('a word taken back puts the cursor where the word began', () => {
    expect(undoText(type(open('Mix '), 'the'), at(7)).selection).toEqual(at(4));
  });
  it('keeps the last 100 steps', () => {
    expect(type(open(), 'a '.repeat(150)).past).toHaveLength(100);
  });
});

describe('Bold and Italic', () => {
  it('puts the style on the selection, keeps it selected, and a second tap takes it off', () => {
    const sel = { start: 4, end: 7 };
    const on = tapStyle(open('Mix the oats'), 'b', sel);
    expect(on.editor.doc.marks).toEqual([b(4, 7)]);
    expect(on.selection).toEqual(sel);
    expect(styleIsOn(on.editor, 'b', sel)).toBe(true);
    expect(styleIsOn(on.editor, 'i', sel)).toBe(false);
    expect(tapStyle(on.editor, 'b', sel).editor.doc.marks).toEqual([]);
  });
  it('with nothing selected, styles what is typed next', () => {
    const e = tapStyle(open('Mix '), 'b', at(4)).editor;
    expect(styleIsOn(e, 'b', at(4))).toBe(true);
    expect(e.past).toEqual([]);
    expect(type(e, 'oats').doc.marks).toEqual([b(4, 8)]);
  });
  it('with nothing selected at the end of a bold word, stops the bold', () => {
    const e = tapStyle(open('Mix', [b(0, 3)]), 'b', at(3)).editor;
    expect(styleIsOn(e, 'b', at(3))).toBe(false);
    expect(type(e, ' it').doc.marks).toEqual([b(0, 3)]);
  });
  it('inside a bold word, turns bold off for the new letters only', () => {
    const e = tapStyle(open('oats', [b(0, 4)]), 'b', at(2)).editor;
    expect(type(e, 'xy', 2).doc).toEqual({ text: 'oaxyts', marks: [b(0, 2), b(4, 6)] });
  });
  it('both at once', () => {
    const e = tapStyle(tapStyle(open(), 'b', at(0)).editor, 'i', at(0)).editor;
    expect(type(e, 'Mix').doc.marks).toEqual([b(0, 3), i(0, 3)]);
  });
  it('is forgotten when the cursor moves away, not when it stays', () => {
    const e = tapStyle(open('Mix '), 'b', at(4)).editor;
    expect(cursorMoved(e, at(4))).toBe(e);
    expect(type(cursorMoved(e, at(0)), 'a').doc.marks).toEqual([]);
  });
});

describe('the numbered list', () => {
  it('starts with the button, goes on with Return, and ends with Return on an empty number', () => {
    const on = tapNumbers(open('Mix'), at(3));
    expect(on.editor.doc.text).toBe('1. Mix');
    expect(on.selection).toEqual(at(6));
    const two = type(on.editor, '\n');
    expect(two.doc.text).toBe('1. Mix\n2. ');
    expect(type(two, '\n').doc.text).toBe('1. Mix\n');
    expect(undo(two).doc.text).toBe('1. Mix');
  });
  it('never goes over the limit', () => {
    const full = open('Mix it', [], 8);
    expect(tapNumbers(full, at(0)).editor).toBe(full);
    expect(type(open('1. Mix', [], 8), '\n').doc.text).toBe('1. Mix\n');
  });
  it('an older text already over the limit can still lose its numbers', () => {
    expect(tapNumbers(open('1. Mix it well', [], 8), at(3)).editor.doc.text).toBe('Mix it well');
  });
});
