// The label photo's decisions (which card shows, what the form is filled with), from readings like the shared rules give.
import { describe, expect, it } from 'vitest';
import type { LabelReading } from '@caltracker/shared';
import { columnLine, columnNote, columnQuestion, draftFrom, formFromDraft, labelNote, labelOutcome, marksAfterChange, mergeDrafts, missingLine, NO_MARKS, unclearLine } from './label-flow';

const reading = (p: Partial<LabelReading>): LabelReading => ({ basis: 100, basisCheck: false, vals: {}, check: [], flags: [], kj: null, unit: 'g', columns: 0, named: [], low: [], ...p });
const FULL = { kcal: 424, protein: 8, carbs: 62, fat: 16 };
const NAMES = ['carbs', 'fat', 'kcal', 'protein'] as const;

describe('labelOutcome: which card shows after a photo', () => {
  it('all four main numbers read: straight to the form', () => {
    expect(labelOutcome(draftFrom(reading({ vals: FULL, named: [...NAMES] })))).toEqual({ kind: 'form' });
  });

  it('nothing read: "We couldn’t read this label"', () => {
    expect(labelOutcome(draftFrom(reading({ basis: null, basisCheck: true })))).toEqual({ kind: 'unreadable' });
  });

  it('the rules had to guess the column: ask, before anything else', () => {
    expect(labelOutcome(draftFrom(reading({ vals: { kcal: 41, carbs: 10 }, named: ['carbs', 'kcal', 'protein'], flags: ['column guessed'] })))).toEqual({ kind: 'column' });
    expect(labelOutcome(draftFrom(reading({ vals: FULL, named: [...NAMES], flags: ['column picked'] })))).toEqual({ kind: 'form' });
  });

  it('a main number is printed but was not read: "Some numbers weren’t clear", naming every unread one', () => {
    const d = draftFrom(reading({ vals: { kcal: 424, carbs: 62, fat: 16 }, named: [...NAMES, 'fibre'] }));
    expect(labelOutcome(d)).toEqual({ kind: 'unclear', names: ['protein', 'fibre'] });
    expect(unclearLine(['protein', 'fibre'])).toBe("We couldn't read protein or fiber. Take the photo again, or use the rest and fill those in yourself.");
    expect(unclearLine(['protein'])).toBe("We couldn't read protein. Take the photo again, or use the rest and fill it in yourself.");
    expect(unclearLine(['kcal', 'sat', 'added'])).toBe("We couldn't read calories, saturated fat or added sugars. Take the photo again, or use the rest and fill those in yourself.");
  });

  it('only a smaller number is unclear: the form, with that box marked', () => {
    const d = draftFrom(reading({ vals: FULL, named: [...NAMES, 'fibre'] }));
    expect(labelOutcome(d)).toEqual({ kind: 'form' });
    expect(d.check).toEqual(['fibre']);
  });

  it('a main number is nowhere on the photo: "Part of the label is missing", sodium named with it', () => {
    const d = draftFrom(reading({ vals: { kcal: 424, protein: 8, carbs: 62 }, named: ['carbs', 'kcal', 'protein'] }));
    expect(labelOutcome(d)).toEqual({ kind: 'missing', names: ['fat', 'sodium'] });
    expect(missingLine(['fat', 'sodium'])).toBe("We didn't find fat or sodium. If the label goes on to another side, photograph that side too.");
  });

  it('only sodium is missing: the form (many labels do not print it), and its box is not marked', () => {
    const d = draftFrom(reading({ vals: FULL, named: [...NAMES] }));
    expect(labelOutcome(d)).toEqual({ kind: 'form' });
    expect(d.check).toEqual([]);
  });

  it('"<0.5 g" stays empty and marked, and is neither unclear nor missing', () => {
    const d = draftFrom(reading({ vals: { kcal: 424, protein: 8, carbs: 62 }, named: [...NAMES], low: ['fat'] }));
    expect(labelOutcome(d)).toEqual({ kind: 'form' });
    expect([d.vals.fat, d.check]).toEqual([undefined, ['fat']]);
  });
});

describe('formFromDraft: the filled Create a food form', () => {
  it('fills what was read, per the label’s amount, and never a name or brand', () => {
    const { form, marks } = formFromDraft(draftFrom(reading({ vals: { ...FULL, sugar: 24, added: 18, fibre: 6, sat: 5, sodium: 280 }, named: [...NAMES] })));
    expect(form).toMatchObject({ name: '', brand: '', mode: 'amount', per: '100', perUnit: 'g', kcal: '424', protein: '8', carbs: '62', fat: '16', sugar: '24', addedSugar: '18', fiber: '6', satFat: '5', sodium: '280' });
    expect(marks).toEqual({ check: [], kcalFrom: null, prepared: false });
  });

  it('marks unsure numbers, empty printed boxes and calories worked out from kJ', () => {
    const { form, marks } = formFromDraft(draftFrom(reading({ vals: { kcal: 380, protein: 9, carbs: 68, added: 16 }, check: ['added', 'protein'], kj: 1590, named: [...NAMES, 'fibre'] })));
    expect([form.kcal, form.fat, form.fiber]).toEqual(['380', '', '']);
    expect(marks.check).toEqual(['kcal', 'protein', 'fat', 'addedSugar', 'fiber']);
    expect(marks.kcalFrom).toBe('Worked out from 1,590 kJ');
  });

  it('a main number that is nowhere on the photo is empty and marked; a missing row is never 0', () => {
    const { form, marks } = formFromDraft(draftFrom(reading({ vals: { kcal: 424, protein: 8, carbs: 62 }, named: ['carbs', 'kcal', 'protein'] })));
    expect([form.fat, form.sodium, form.fiber]).toEqual(['', '', '']);
    expect(marks.check).toEqual(['fat']);
  });

  it('"Values per" not read: empty and marked; unsure: filled and marked', () => {
    const none = formFromDraft(draftFrom(reading({ vals: FULL, named: [...NAMES], basis: null, basisCheck: true })));
    expect([none.form.per, none.marks.check]).toEqual(['', ['per']]);
    const unsure = formFromDraft(draftFrom(reading({ vals: FULL, named: [...NAMES], basis: 30, basisCheck: true })));
    expect([unsure.form.per, unsure.marks.check]).toEqual(['30', ['per']]);
  });

  it('a drink is per ml; a prepared-food label says so', () => {
    const { form, marks } = formFromDraft(draftFrom(reading({ vals: FULL, named: [...NAMES], unit: 'ml', flags: ['prepared'] })));
    expect([form.perUnit, marks.prepared]).toEqual(['ml', true]);
  });

  it('keeps decimals as printed', () => {
    expect(formFromDraft(draftFrom(reading({ vals: { ...FULL, fat: 0.5, sodium: 15.75 } }))).form).toMatchObject({ fat: '0.5', sodium: '15.75' });
  });
});

describe('mergeDrafts: "Add another photo" only fills blanks', () => {
  const first = draftFrom(reading({ vals: { kcal: 424, protein: 8, carbs: 62 }, named: ['carbs', 'kcal', 'protein'] }));

  it('fills the blanks from the second photo and keeps the first photo’s numbers', () => {
    const m = mergeDrafts(first, draftFrom(reading({ vals: { fat: 16, sodium: 280, kcal: 424 }, named: ['fat', 'kcal', 'sodium'] })));
    expect(m.vals).toEqual({ kcal: 424, protein: 8, carbs: 62, fat: 16, sodium: 280 });
    expect([m.check, labelOutcome(m)]).toEqual([[], { kind: 'form' }]);
  });

  it('where the two photos disagree: blank and marked', () => {
    const m = mergeDrafts(first, draftFrom(reading({ vals: { fat: 16, protein: 9 }, named: ['fat', 'protein'] })));
    expect([m.vals.protein, m.vals.fat, m.check]).toEqual([undefined, 16, ['protein']]);
    expect(labelOutcome(m)).toEqual({ kind: 'form' });
  });

  it('a second photo for another amount fills nothing; the amount is blank and marked', () => {
    const m = mergeDrafts(first, draftFrom(reading({ basis: 30, vals: { fat: 4.8 }, named: ['fat'] })));
    expect([m.vals.fat, m.basis, m.basisCheck]).toEqual([undefined, null, true]);
  });

  it('a second photo with no amount: its numbers fill blanks, marked', () => {
    const m = mergeDrafts(first, draftFrom(reading({ basis: null, basisCheck: true, vals: { fat: 16 }, named: ['fat'] })));
    expect([m.vals.fat, m.basis, m.basisCheck, m.check]).toEqual([16, 100, false, ['fat']]);
  });

  it('a first photo with no amount, a second with one: the first photo’s numbers are marked too', () => {
    const noAmount = draftFrom(reading({ basis: null, basisCheck: true, vals: { kcal: 424, protein: 8, carbs: 62 }, named: ['carbs', 'kcal', 'protein'] }));
    const m = mergeDrafts(noAmount, draftFrom(reading({ basis: 100, vals: { fat: 16 }, named: ['fat'] })));
    expect([m.vals, m.basis, m.unit]).toEqual([{ kcal: 424, protein: 8, carbs: 62, fat: 16 }, 100, 'g']);
    expect([m.check, m.basisCheck]).toEqual([['kcal', 'protein', 'carbs'], true]);
  });

  it('neither photo has an amount: nothing more is marked than before', () => {
    const noAmount = draftFrom(reading({ basis: null, basisCheck: true, vals: { kcal: 424, protein: 8, carbs: 62 }, named: ['carbs', 'kcal', 'protein'] }));
    const m = mergeDrafts(noAmount, draftFrom(reading({ basis: null, basisCheck: true, vals: { fat: 16 }, named: ['fat'] })));
    expect([m.basis, m.check]).toEqual([null, []]);
  });

  it('still missing after the second photo: says so again; unclear on either stays unclear', () => {
    const m = mergeDrafts(first, draftFrom(reading({ vals: { sodium: 280 }, named: ['fibre', 'sodium'] })));
    expect(labelOutcome(m)).toEqual({ kind: 'missing', names: ['fat'] });
    expect(m.check).toEqual(['fat', 'fibre']);
  });

  it('keeps the kJ note only for the calories that are used, and "prepared" from either photo', () => {
    const a = draftFrom(reading({ vals: { protein: 8, carbs: 62, fat: 16 }, named: ['carbs', 'fat', 'protein'] }));
    const m = mergeDrafts(a, draftFrom(reading({ vals: { kcal: 380 }, kj: 1590, named: ['kcal'], flags: ['prepared'] })));
    expect([m.vals.kcal, m.kj, m.prepared, m.check]).toEqual([380, 1590, true, ['kcal']]);
  });
});

describe('the column question', () => {
  it('asks about 100 g, or 100 ml for a drink', () => {
    expect(columnQuestion('g')).toBe('Which column is for 100 g?');
    expect(columnQuestion('ml')).toBe('Which column is for 100 ml?');
  });

  it('says "two columns", or "several" when the table has more (Left and Right are then the outer two)', () => {
    expect(columnNote(2)).toBe("We found two columns but couldn't read their headings. Look at the pack and pick one.");
    expect(columnNote(3)).toBe("We found several columns but couldn't read their headings. Look at the pack and pick one.");
    expect(columnNote(0)).toBe(columnNote(2));
  });

  it('shows each column’s calories, carbs and fat so the person can tell them apart', () => {
    expect(columnLine(reading({ vals: FULL }))).toBe('424 kcal · 62 g carbs · 16 g fat');
    expect(columnLine(reading({ vals: { kcal: 127, carbs: 18.6, fat: 4.8 } }))).toBe('127 kcal · 18.6 g carbs · 4.8 g fat');
    expect(columnLine(reading({ vals: { kcal: 1041, protein: 0.5 } }))).toBe('1,041 kcal · 0.5 g protein');
    expect(columnLine(reading({ vals: {} }))).toBe('');
  });
});

describe('the marks on the form', () => {
  const marks = { check: ['per', 'kcal', 'fat'] as const, kcalFrom: 'Worked out from 1,590 kJ', prepared: false };

  it('typing in a box takes its Check away, and nobody else’s', () => {
    expect(marksAfterChange({ ...marks, check: [...marks.check] }, 'fat')).toEqual({ ...marks, check: ['per', 'kcal'] });
    expect(marksAfterChange({ ...marks, check: [...marks.check] }, 'per').check).toEqual(['kcal', 'fat']);
    const same = { ...marks, check: [...marks.check] };
    expect(marksAfterChange(same, 'name')).toBe(same);
  });

  it('typing the calories also drops the kJ note', () => {
    expect(marksAfterChange({ ...marks, check: [...marks.check] }, 'kcal')).toEqual({ check: ['per', 'fat'], kcalFrom: null, prepared: false });
  });

  it('the note tells about Check only when something is marked', () => {
    expect(labelNote({ ...marks, check: [...marks.check] })).toBe("We weren't sure about anything marked Check. If a box is empty, type the number from the pack. Nothing is saved until you tap Save food.");
    expect(labelNote(NO_MARKS)).toBe('Nothing is saved until you tap Save food.');
  });
});
