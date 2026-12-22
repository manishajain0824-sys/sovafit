import { describe, expect, it } from 'vitest';
import { foodNotesCard, foodNotesReminder } from './food-notes-view';

const row = {
  diet: ['halal'],
  diet_own: [],
  cannot_eat: ['shellfish', 'peanuts'],
  cannot_eat_own: ['no lamb at all'],
  leave_out: ['olives', 'mushrooms'],
  leave_out_own: [],
  like_proteins: ['chicken', 'eggs', 'tofu'],
  like_meals: ['rice_dishes', 'stir_fries', 'soups_stews'],
  weeknight_minutes: 30,
};

describe('foodNotesCard', () => {
  it('lists the six answers with the real labels, chips in screen order and own words apart', () => {
    const c = foodNotesCard(row);
    expect(c.map((r) => r.label)).toEqual(['Diet', 'Can’t eat', 'Would leave out', 'Proteins they enjoy', 'Meals they enjoy', 'Weeknight cooking time']);
    expect(c[0]!.items).toEqual(['Halal']);
    expect(c[1]!.items).toEqual(['Peanuts', 'Shellfish']);
    expect(c[1]!.own).toEqual(['no lamb at all']);
    expect(c[2]!.items).toEqual(['Mushrooms', 'Olives']);
    expect(c[4]!.items).toEqual(['Rice dishes', 'Soups and stews', 'Stir-fries']);
    expect(c[5]!.items).toEqual(['30 minutes']);
  });
  it('leaves an unanswered row empty', () => {
    const c = foodNotesCard({ ...row, diet: [], weeknight_minutes: null });
    expect(c[0]!.items).toEqual([]);
    expect(c[5]!.items).toEqual([]);
  });
});

describe('foodNotesReminder', () => {
  it('joins diet and can’t eat, chips then own words', () => {
    expect(foodNotesReminder(row)).toBe('Diet Halal · Can’t eat Peanuts, Shellfish, no lamb at all');
  });
  it('leaves out an empty part, and is null when both are empty', () => {
    expect(foodNotesReminder({ ...row, diet: [] })).toBe('Can’t eat Peanuts, Shellfish, no lamb at all');
    expect(foodNotesReminder({ ...row, diet: [], cannot_eat: [], cannot_eat_own: [] })).toBeNull();
  });
});
