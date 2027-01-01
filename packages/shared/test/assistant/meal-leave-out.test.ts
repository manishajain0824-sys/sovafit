import { describe, expect, it } from 'vitest';
import { checkAll, checkLeaveOut, foodIngredients, leaveOuts, savedLeaveOuts, type MealIngredient } from '../../src/assistant/meal-leave-out';

const list = (...names: string[]): MealIngredient[] => names.map((name) => ({ name, packaged: false }));
const one = (said: string) => leaveOuts([said])[0]!;
const state = (said: string, name: string, ingredients: MealIngredient[] | null) => checkLeaveOut({ name, ingredients }, one(said)).state;

describe('what a meal plan leaves out', () => {
  it('reads the coach’s words and states what they cover', () => {
    expect(leaveOuts(['No fish']).map((l) => l.label)).toEqual(['fish (not shellfish)']);
    expect(leaveOuts(['nuts']).map((l) => l.label)).toEqual(['peanuts', 'tree nuts']);
    expect(leaveOuts(['seafood', 'fish']).map((l) => l.label)).toEqual(['fish (not shellfish)', 'shellfish']);
    expect(leaveOuts(['peanut allergy', 'Coriander', ' ']).map((l) => l.label)).toEqual(['peanuts', 'coriander']);
  });

  it('looks in every ingredient, not only the name', () => {
    expect(state('peanuts', 'Noodle bowl', list('Rice noodles', 'Peanut butter'))).toBe('has');
    expect(state('fish', 'Caesar', list('Lettuce', 'Anchovies, canned'))).toBe('has');
    expect(state('tomatoes', 'Stew', list('Tomato'))).toBe('has');
    expect(state('peanuts', 'Chicken and rice', list('Chicken breast', 'Rice'))).toBe('clear');
  });

  it('does not mistake words that only look alike', () => {
    expect(state('eggs', 'Eggplant bake', list('Eggplant'))).toBe('clear');
    expect(state('dairy', 'Oats', list('Oats', 'Almond milk', 'Peanut butter'))).toBe('clear');
    expect(state('dairy', 'Oats', list('Oats', 'Milk, 2%', 'Peanut butter'))).toBe('has');
    expect(state('olives', 'Green bowl', list('Olive oil', 'Lettuce'))).toBe('clear');
    expect(state('nuts', 'Porridge', list('Oats', 'Coconut', 'Nutmeg'))).toBe('clear');
    expect(state('fish', 'Prawn rice', list('Prawns', 'Rice'))).toBe('clear');
    expect(state('gluten', 'Rice bowl', list('Rice noodles', 'Buckwheat'))).toBe('clear');
  });

  it('never calls something safe when the ingredients are not known', () => {
    expect(state('peanuts', 'House energy bites', null)).toBe('unknown');
    expect(state('mushrooms', 'House energy bites', null)).toBe('unknown');
    expect(state('peanuts', 'Yogurt bowl', list('Yogurt', 'Granola'))).toBe('unknown');
    expect(state('peanuts', 'Yogurt bowl', [{ name: 'Yogurt', packaged: true }])).toBe('unknown');
    // A dislike is not an allergy: bread without a list does not hide mushrooms.
    expect(state('mushrooms', 'Toast', list('Bread', 'Avocado'))).toBe('clear');
  });

  it('puts the worst answer first', () => {
    const item = { name: 'Satay bowl', ingredients: list('Granola', 'Peanuts') };
    expect(checkAll(item, leaveOuts(['dairy', 'peanuts']))).toMatchObject({ state: 'has', label: 'peanuts', found: 'Satay bowl' });
    expect(checkAll(item, [])).toEqual({ state: 'clear' });
  });

  it('trusts a plain food by its name, and never a mix or one the coach typed in', () => {
    const food = (name: string, own = false) => state('peanuts', name, foodIngredients(name, own) as MealIngredient[] | null);
    expect([food('Banana'), food('Rice, white, cooked'), food('Peanuts, roasted'), food('Trail mix'), food('Banana', true)]).toEqual(['clear', 'clear', 'has', 'unknown', 'unknown']);
  });

  it('reads the client’s own food notes', () => {
    const outs = savedLeaveOuts({ diet: ['vegetarian'], cannotEat: ['peanuts', 'tree_nuts'], leaveOut: ['mushrooms'], own: ['Kiwi'], leaveOutOwn: ['beets'] });
    expect(outs.map((l) => l.label)).toEqual(['peanuts', 'tree nuts', 'meat and fish', 'mushrooms', 'kiwi', 'beets']);
    // An own allergy is as strict as a listed one; a dislike is not.
    expect(outs.map((l) => l.strict)).toEqual([true, true, false, false, true, false]);
  });
});
