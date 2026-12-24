import { describe, expect, it } from 'vitest';
import { dropSuperseded, noteEdit, noteShown } from './exercise-note';

const plain = () => (l: never) => l;

describe('exercise note edits', () => {
  it('keeps only the latest edit of one exercise note, so typing does not pile up edits to replay', () => {
    const a1 = noteEdit('ex1', 'h', 't');
    const other = plain();
    const b1 = noteEdit('ex2', 'x', 't');
    expect(dropSuperseded<object>([a1, other, b1], noteEdit('ex1', 'he', 't'))).toEqual([other, b1]);
  });
  it('leaves other edits alone when the new one is not a note', () => {
    const a1 = noteEdit('ex1', 'h', 't');
    expect(dropSuperseded<object>([a1], plain())).toEqual([a1]);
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
