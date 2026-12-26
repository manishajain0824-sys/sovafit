import { describe, expect, it } from 'vitest';
import { labelFitQuestion } from './label-fit';

const macros = (carbs: number | null, fat: number | null = null) => ({ calories: 200, protein: null, carbs, fat });

describe('label numbers that no longer fit an edited meal', () => {
  it('asks nothing while they fit, or when there are none', () => {
    expect(labelFitQuestion({ sugar: 8, fiber: 40 }, macros(8))).toBeNull();
    expect(labelFitQuestion({ sugar: 12 }, macros(null))).toBeNull();
    expect(labelFitQuestion(undefined, macros(0))).toBeNull();
  });
  it('one number: the approved words', () => {
    expect(labelFitQuestion({ sugar: 12, fiber: 3, sodium: 480 }, macros(8))).toEqual({
      title: "Label numbers don't fit",
      text: 'Total sugars (12 g) is more than carbs (8 g). Save without total sugars?',
      save: 'Save without it',
      keep: { fiber: 3, sodium: 480 },
    });
  });
  it('more than one: a single question names them all', () => {
    const q = labelFitQuestion({ sugar: 12, addedSugar: 10, satFat: 6, fiber: 3 }, macros(8, 5));
    expect(q?.text).toBe(
      'Total sugars (12 g) is more than carbs (8 g). Added sugars (10 g) is more than carbs (8 g). Saturated fat (6 g) is more than fat (5 g). Save without total sugars, added sugars and saturated fat?',
    );
    expect(q?.save).toBe('Save without them');
    expect(q?.keep).toEqual({ fiber: 3 });
  });
});
