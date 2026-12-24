import { describe, expect, it } from 'vitest';
import {
  continueNumbers, editMarks, isMarked, markRuns, marksFromDb, marksToDb, MAX_RECIPE_MARKS, recipeStepRuns, recipeSteps, toggleMark, toggleNumbers, trimMarked, type TextMark,
} from '../../src';

const b = (from: number, to: number): TextMark => ({ from, to, style: 'b' });
const i = (from: number, to: number): TextMark => ({ from, to, style: 'i' });
const at = (n: number) => ({ start: n, end: n });

describe('editMarks', () => {
  it('typing at the end of a bold word stays bold, right before it does not, inside grows it', () => {
    expect(editMarks([b(4, 7)], 'Add oat now', 'Add oats now')).toEqual([b(4, 8)]);
    expect(editMarks([b(4, 7)], 'Add oat now', 'Add xoat now')).toEqual([b(5, 8)]);
    expect(editMarks([b(4, 7)], 'Add oat now', 'Add oxat now')).toEqual([b(4, 8)]);
  });
  it('deleting moves, shrinks or drops a style', () => {
    expect(editMarks([b(4, 7)], 'Add oat', 'dd oat')).toEqual([b(3, 6)]);
    expect(editMarks([b(4, 7)], 'Add oat', 'Add o')).toEqual([b(4, 5)]);
    expect(editMarks([b(4, 7)], 'Add oat', 'Add ')).toEqual([]);
  });
  it('replacing the word after a bold one does not make it bold', () => {
    expect(editMarks([b(0, 3)], 'Mix the', 'Mix--')).toEqual([b(0, 3)]);
  });
  it('pasting over everything keeps no style outside the text', () => {
    for (const m of editMarks([b(0, 3), i(4, 7)], 'Mix the', 'New')) expect(m.to).toBeLessThanOrEqual(3);
  });
});

describe('toggleMark', () => {
  it('puts a style on, joins touching pieces, and takes it off the middle', () => {
    expect(toggleMark([b(0, 3)], 'b', { start: 3, end: 6 }, 10)).toEqual([b(0, 6)]);
    expect(toggleMark([b(0, 6)], 'b', { start: 2, end: 4 }, 10)).toEqual([b(0, 2), b(4, 6)]);
    expect(toggleMark([b(0, 6)], 'i', { start: 2, end: 4 }, 10)).toEqual([b(0, 6), i(2, 4)]);
    expect(toggleMark([b(0, 6)], 'b', at(2), 10)).toEqual([b(0, 6)]);
    expect(isMarked([b(0, 6)], 'b', { start: 5, end: 7 })).toBe(false);
  });
});

describe('markRuns', () => {
  it('cuts the text where a style starts or ends, and ignores what is outside it', () => {
    expect(markRuns('Mix well', [b(0, 3), i(2, 5), b(20, 30)])).toEqual([
      { text: 'Mi', bold: true, italic: false },
      { text: 'x', bold: true, italic: true },
      { text: ' w', bold: false, italic: true },
      { text: 'ell', bold: false, italic: false },
    ]);
    expect(markRuns('', [])).toEqual([]);
  });
});

describe('the database counts an emoji as one character', () => {
  const text = '🍳 Fry 👩‍🍳 it';
  it('there and back gives the same words', () => {
    const word = text.indexOf('it');
    const saved = marksToDb(text, [b(word, word + 2)]);
    expect(saved).toEqual([b(10, 12)]);
    expect([...text].slice(10, 12).join('')).toBe('it');
    expect(marksFromDb(text, saved)).toEqual([b(word, word + 2)]);
  });
  it('leaves out anything that does not fit', () => {
    expect(marksFromDb('Mix', [b(0, 9), { from: 1.5, to: 2, style: 'b' }, { from: 0, to: 1, style: 'u' }, null, 'x', { from: -1, to: 2, style: 'b' }])).toEqual([]);
    expect(marksFromDb('Mix', null)).toEqual([]);
    expect(marksFromDb('Mix', { from: 0 })).toEqual([]);
  });
  it('never sends more than the database keeps', () => {
    const many = Array.from({ length: 900 }, (_, n) => b(n * 2, n * 2 + 1));
    expect(marksToDb('x'.repeat(2000), many)).toHaveLength(MAX_RECIPE_MARKS);
  });
});

it('trimMarked moves the styles with the text', () => {
  expect(trimMarked('\n  Mix it \n', [b(3, 6), i(0, 2), i(7, 11)])).toEqual({ text: 'Mix it', marks: [b(0, 3), i(4, 6)] });
});

describe('toggleNumbers', () => {
  it('numbers the selected lines, keeps blank ones blank, and a second tap takes the numbers off', () => {
    const text = 'Mix\n\nBake';
    const on = toggleNumbers(text, [b(0, 3), b(5, 9)], { start: 0, end: text.length });
    expect(on.text).toBe('1. Mix\n\n2. Bake');
    expect(on.marks).toEqual([b(3, 6), b(11, 15)]);
    const off = toggleNumbers(on.text, on.marks, { start: 0, end: on.text.length });
    expect(off.text).toBe(text);
    expect(off.marks).toEqual([b(0, 3), b(5, 9)]);
  });
  it('one line: goes on from the list above, pushes the list below on, cursor stays on its letter', () => {
    const done = toggleNumbers('1. Mix\nRest\n2. Bake', [], at(9));
    expect(done.text).toBe('1. Mix\n2. Rest\n3. Bake');
    expect(done.selection).toEqual(at(12));
  });
  it('starts a list on an empty box', () => {
    expect(toggleNumbers('', [], at(0))).toEqual({ text: '1. ', marks: [], selection: at(3) });
  });
  it('a bold line right above is not bold on the new number', () => {
    expect(toggleNumbers('Mix\nBake', [b(0, 4)], at(5)).marks).toEqual([b(0, 4)]);
  });
  it('the numbers are the ones the recipe page takes off again', () => {
    expect(recipeSteps(toggleNumbers('Mix\nBake', [], { start: 0, end: 8 }).text)).toEqual(['Mix', 'Bake']);
  });
});

describe('continueNumbers', () => {
  const enter = (before: string, cursor: number, marks: TextMark[] = []) => continueNumbers(before, `${before.slice(0, cursor)}\n${before.slice(cursor)}`, marks, cursor + 1);
  it('Return gives the next number and moves the lines below', () => {
    expect(enter('1. Mix\n2. Bake', 6)).toEqual({ text: '1. Mix\n2. \n3. Bake', marks: [], selection: at(10) });
  });
  it('Return in the middle of a step splits it, bold kept on its words', () => {
    const done = enter('1. Mix Bake', 7, [b(7, 11)]);
    expect(done?.text).toBe('1. Mix \n2. Bake');
    expect(markRuns(done!.text, done!.marks).filter((r) => r.bold).map((r) => r.text)).toEqual(['Bake']);
  });
  it('Return on an empty number ends the list', () => {
    expect(enter('1. Mix\n2. ', 10)).toEqual({ text: '1. Mix\n', marks: [], selection: at(7) });
  });
  it('is not for plain lines, typing or paste', () => {
    expect(enter('Mix', 3)).toBeNull();
    expect(continueNumbers('1. Mi', '1. Mix', [], 6)).toBeNull();
    expect(continueNumbers('1. Mix', '1. Mix\nBake', [], 11)).toBeNull();
  });
});

it('recipeStepRuns: the same steps as recipeSteps, styles on the right words', () => {
  const text = '  1. Mix well  \n\n- Bake\nEat';
  const runs = recipeStepRuns(text, [b(text.indexOf('well'), text.indexOf('well') + 4), i(text.indexOf('Eat'), text.length)]);
  expect(runs.map((r) => r.map((x) => x.text).join(''))).toEqual(recipeSteps(text));
  expect(runs[0]).toEqual([{ text: 'Mix ', bold: false, italic: false }, { text: 'well', bold: true, italic: false }]);
  expect(runs[2]).toEqual([{ text: 'Eat', bold: false, italic: true }]);
});
