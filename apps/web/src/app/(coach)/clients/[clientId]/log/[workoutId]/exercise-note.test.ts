import { describe, expect, it } from 'vitest';
import { dropSuperseded, noteEdit, noteShown, noteRevision } from './exercise-note';

type Entry = { edit: (l: never) => never; revision: number };
const plain = (revision: number): Entry => ({ edit: (() => undefined) as never, revision });

describe('exercise note edits', () => {
  it('keeps only the latest edit of one exercise note, so typing does not pile up edits to replay', () => {
    const a1: Entry = { edit: noteEdit('ex1', 'h', 't') as never, revision: 2 };
    const other = plain(3);
    const b1: Entry = { edit: noteEdit('ex2', 'x', 't') as never, revision: 4 };
    const a2: Entry = { edit: noteEdit('ex1', 'he', 't') as never, revision: 5 };
    const kept = dropSuperseded([a1, other, b1], a2.edit);
    expect(kept).toEqual([other, b1]);
  });
  it('leaves other edits alone when the new one is not a note', () => {
    const a1: Entry = { edit: noteEdit('ex1', 'h', 't') as never, revision: 2 };
    expect(dropSuperseded([a1], plain(3).edit)).toEqual([a1]);
  });
});

describe('what the note box shows', () => {
  it('shows the saved note when the coach is not typing', () => {
    expect(noteShown({ typed: 'old', saved: 'newer', typing: false })).toBe('newer');
  });
  it('keeps what is typed, spaces and all, while typing', () => {
    expect(noteShown({ typed: 'two  ', saved: 'two  ', typing: true })).toBe('two  ');
    expect(noteShown({ typed: 'x ', saved: 'newer', typing: true })).toBe('x ');
  });
  it('does not replace a spaces-only box with nothing when the saved note is empty', () => {
    expect(noteShown({ typed: '   ', saved: '', typing: false })).toBe('   ');
  });
});

describe('the revision of a note typed key by key', () => {
  const a = noteEdit('ex1', 'h', 't');
  const entry = (edit: object, revision: number) => ({ edit, revision });
  it('stays one step ahead of the server however many keys are typed, so a tab that only typed does not outrank another tab', () => {
    // Revision 5 holds the note's unsent edit; the next key replaces it instead of making 6.
    expect(noteRevision([entry(a, 5)], noteEdit('ex1', 'he', 't'), { current: 5, next: 6, sent: 4 })).toBe(5);
  });
  it('takes a new revision when the earlier edit is already on its way to the server, or is not the latest', () => {
    const b = noteEdit('ex1', 'he', 't');
    expect(noteRevision([entry(a, 5)], b, { current: 5, next: 6, sent: 5 })).toBe(6);
    expect(noteRevision([entry(a, 5)], b, { current: 6, next: 7, sent: 4 })).toBe(7);
    expect(noteRevision([], b, { current: 5, next: 6, sent: 4 })).toBe(6);
  });
  it('does not touch the revision of any other edit', () => {
    expect(noteRevision([entry(a, 5)], () => undefined, { current: 5, next: 6, sent: 4 })).toBe(6);
  });
});
