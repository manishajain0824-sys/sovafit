import { describe, expect, it } from 'vitest';
import {
  MICRONUTRIENTS,
  microText,
  coreOf,
  suggestedMealForDate,
  suggestedMealForMinutes,
  emptyNutrients,
  fromGrams,
  gramsForServing,
  hasOwnServing,
  packetServing,
  parsePacketGrams,
  microRows,
  nutrientsForServings,
  recipeServingGrams,
  recipeSnapshot,
  recipeTotals,
  scaleNutrients,
  servingChoices,
  servingLabelGrams,
  sortByRecency,
  toGrams,
  type FoodSnapshot,
  type Nutrients,
} from '../../src/nutrition/food-nutrients';

const oats: Nutrients = { kcal: 380, protein: 13, carbs: 67, fat: 7, fiber: 10, sugar: 1, satFat: 1.2, sodium: 6, micros: { potassium: 400, iron: 4.3 } };
const milk: Nutrients = { kcal: 60, protein: 3.2, carbs: 4.8, fat: 3.3, fiber: 0, sugar: 4.8, satFat: 1.9, sodium: 44, micros: { calcium: 120, vitaminD: 1.1 } };
const snap = (name: string, per100g: Nutrients): FoodSnapshot => ({ name, brand: null, source: 'usda', per100g, servings: [] });

describe('scaleNutrients', () => {
  it('scales per 100 g to grams', () => {
    const n = scaleNutrients(oats, 40);
    expect(n.kcal).toBe(152);
    expect(n.protein).toBe(5.2);
    expect(n.micros.potassium).toBe(160);
  });
  it('is identity at 100 g and zero at 0, negative or NaN grams', () => {
    expect(scaleNutrients(oats, 100)).toEqual(oats);
    expect(scaleNutrients(oats, 0).kcal).toBe(0);
    expect(scaleNutrients(oats, -5).kcal).toBe(0);
    expect(scaleNutrients(oats, Number.NaN).protein).toBe(0);
  });
  it('ignores bad nutrient values instead of spreading NaN', () => {
    expect(scaleNutrients({ ...oats, kcal: Number.NaN }, 100).kcal).toBe(0);
  });
  it('coreOf keeps the five core numbers', () => {
    expect(coreOf(scaleNutrients(oats, 100))).toEqual({ kcal: 380, protein: 13, carbs: 67, fat: 7, fiber: 10 });
  });
});

describe('servings and units', () => {
  it('gramsForServing multiplies in 0.25 steps', () => {
    expect(gramsForServing({ label: 'cup', grams: 240 }, 1.25)).toBe(300);
    expect(gramsForServing({ label: 'cup', grams: 240 }, -1)).toBe(0);
  });
  it('nutrientsForServings scales through grams', () => {
    expect(nutrientsForServings(snap('Oats', oats), { label: 'bowl', grams: 50 }, 2).kcal).toBe(380);
  });
  it('converts g, kg, oz and lb both ways', () => {
    expect(toGrams(1, 'oz')).toBe(28.35);
    expect(toGrams(1, 'lb')).toBe(453.59);
    expect(toGrams(2, 'kg')).toBe(2000);
    expect(fromGrams(453.59237, 'lb')).toBe(1);
    expect(fromGrams(100, 'oz')).toBe(3.53);
    expect(toGrams(-3, 'g')).toBe(0);
  });
  it('servingChoices puts own servings first, then 100 g, g, oz, without duplicates or bad rows', () => {
    const c = servingChoices([{ label: 'slice', grams: 30 }, { label: 'Slice', grams: 31 }, { label: 'bad', grams: 0 }, { label: '100 g', grams: 100 }]);
    expect(c.map((o) => o.label)).toEqual(['slice', '100 g', 'g', 'oz']);
    expect(c[3]?.grams).toBe(28.35);
  });
});

describe('recipeTotals', () => {
  const ings = [
    { snapshot: snap('Oats', oats), grams: 80 },
    { snapshot: snap('Milk', milk), grams: 250 },
  ];
  it('sums ingredients and divides per serving', () => {
    const t = recipeTotals(ings, 2);
    expect(t.total.kcal).toBe(454);
    expect(t.perServing.kcal).toBe(227);
    expect(t.total.micros.calcium).toBe(300);
    expect(t.perServing.micros.calcium).toBe(150);
    expect(t.totalGrams).toBe(330);
    expect(t.gramsPerServing).toBe(165);
  });
  it('uses cooked weight for grams per serving when given', () => {
    expect(recipeTotals(ings, 3, 450).gramsPerServing).toBe(150);
    expect(recipeTotals(ings, 3, 0).gramsPerServing).toBe(110);
  });
  it('treats bad yields as 1 serving and an empty recipe as zero', () => {
    expect(recipeTotals(ings, 0).perServing.kcal).toBe(454);
    expect(recipeTotals(ings, Number.NaN).perServing.kcal).toBe(454);
    const e = recipeTotals([], 4);
    expect(e.total).toEqual(emptyNutrients());
    expect(e.gramsPerServing).toBe(0);
  });
  it('recipeSnapshot gives per-100g values and a 1 serving option that matches per-serving totals', () => {
    const s = recipeSnapshot('Porridge', ings, 2);
    expect(s.source).toBe('recipe');
    expect(s.servings).toEqual([{ label: '1 serving', grams: 165 }]);
    expect(nutrientsForServings(s, s.servings[0]!, 1).kcal).toBe(227);
    expect(recipeSnapshot('Nothing', [], 1).per100g).toEqual(emptyNutrients());
  });
  it('recipeServingGrams shows grams per serving and for the chosen count', () => {
    expect(recipeServingGrams(165, 1.5)).toEqual({ gramsPerServing: 165, grams: 247.5 });
  });
});

describe('micronutrient order', () => {
  it('follows owner feedback', () => {
    expect(MICRONUTRIENTS.map((m) => m.key)).toEqual(['fiber', 'sugar', 'addedSugar', 'satFat', 'sodium', 'potassium', 'calcium', 'iron', 'vitaminC', 'vitaminD', 'cholesterol']);
  });
  it('added sugar sits under Sugar: shown with its grams, a dash when the source gave none', () => {
    const withAdded = { ...oats, micros: { ...oats.micros, addedSugar: 12.5 } };
    const rows = microRows(withAdded, true);
    expect(rows.slice(1, 3).map((r) => [r.key, r.label, r.value, r.known])).toEqual([['sugar', 'Sugar', oats.sugar, true], ['addedSugar', 'Added sugar', 12.5, true]]);
    expect(microRows(oats, true).find((r) => r.key === 'addedSugar')).toMatchObject({ value: 0, known: false });
    expect(microRows(oats).some((r) => r.key === 'addedSugar')).toBe(false);
  });
  it('microRows hides empty rows unless all', () => {
    expect(microRows(oats).map((r) => r.key)).toEqual(['fiber', 'sugar', 'satFat', 'sodium', 'potassium', 'iron']);
    expect(microRows(oats, true)).toHaveLength(11);
  });
  it('microRows marks missing micros as unknown (no 0 mg)', () => {
    const rows = microRows(oats, true);
    expect(rows.find((r) => r.key === 'potassium')?.known).toBe(true);
    expect(rows.find((r) => r.key === 'calcium')?.known).toBe(false);
    expect(rows.find((r) => r.key === 'sodium')?.known).toBe(true);
  });
});

describe('suggestedMeal', () => {
  it('breakfast until 11:00 (one rule everywhere), lunch to 15:00, snack, dinner 17:00-22:00, late snack', () => {
    const at = (h: number, m = 0) => suggestedMealForMinutes(h * 60 + m);
    expect(at(4)).toBe('Breakfast');
    expect(at(10, 30)).toBe('Breakfast');
    expect(at(10, 59)).toBe('Breakfast');
    expect(at(11)).toBe('Lunch');
    expect(at(14, 59)).toBe('Lunch');
    expect(at(15)).toBe('Snack');
    expect(at(17)).toBe('Dinner');
    expect(at(21, 59)).toBe('Dinner');
    expect(at(22)).toBe('Snack');
    expect(at(0, 30)).toBe('Snack');
    expect(at(3, 59)).toBe('Snack');
  });
  it('wraps minutes and reads a Date on its local clock', () => {
    expect(suggestedMealForMinutes(24 * 60 + 8 * 60)).toBe('Breakfast');
    expect(suggestedMealForMinutes(-60)).toBe('Snack');
    expect(suggestedMealForDate(new Date(2026, 11, 12, 12, 0))).toBe('Lunch');
  });
});

describe('sortByRecency', () => {
  it('orders most recently used first, never-used last in original order', () => {
    const items = [
      { n: 'a', t: '2026-12-01T10:00:00Z' },
      { n: 'b', t: null },
      { n: 'c', t: '2026-12-10T10:00:00Z' },
      { n: 'd', t: undefined },
      { n: 'e', t: 'garbage' },
    ];
    expect(sortByRecency(items, (i) => i.t).map((i) => i.n)).toEqual(['c', 'a', 'b', 'd', 'e']);
  });
  it('is stable on ties, accepts numbers and dates, and does not mutate', () => {
    const items = [{ n: 'x', t: 5 }, { n: 'y', t: 5 }, { n: 'z', t: new Date(9) }];
    const out = sortByRecency(items, (i) => i.t);
    expect(out.map((i) => i.n)).toEqual(['z', 'x', 'y']);
    expect(items[0]?.n).toBe('x');
  });
});

describe('packet serving', () => {
  it('knows whether a food came with a serving of its own', () => {
    expect(hasOwnServing([])).toBe(false);
    expect(hasOwnServing([{ label: '1 serving (40 g)', grams: 40 }])).toBe(true);
  });
  it('turns a typed weight into one serving chip, and refuses nonsense', () => {
    expect(packetServing(34)).toEqual({ label: 'Packet (34 g)', grams: 34 });
    expect(packetServing(0)).toBeNull();
    expect(packetServing(6000)).toBeNull();
    expect(packetServing(null)).toBeNull();
    expect(parsePacketGrams(' 34 g ')).toBe(34);
    expect(parsePacketGrams('34,5')).toBe(34.5);
    expect(parsePacketGrams('abc')).toBeNull();
    expect(parsePacketGrams('0' + ' '.repeat(5000) + 'x')).toBeNull();
    expect(parsePacketGrams('34g')).toBe(34);
    expect(parsePacketGrams('34  g')).toBeNull();
    expect(parsePacketGrams('')).toBeNull();
  });
  it('the 34 g Milk Bikis case: 500 kcal per 100 g is 170 kcal for one packet', () => {
    const food = snap('Milk Bikis', { ...oats, kcal: 500 });
    const p = packetServing(34)!;
    expect(nutrientsForServings(food, p, 1).kcal).toBe(170);
  });
});

describe('servingLabelGrams', () => {
  it('reads the weight in a serving label, the same units servingChoices offers', () => {
    expect(servingLabelGrams('g', 150)).toBe(150);
    expect(servingLabelGrams('100 g', 1.5)).toBe(150);
    expect(servingLabelGrams('ml', 200)).toBe(200);
    expect(servingLabelGrams('oz', 2)).toBe(56.7);
    expect(servingLabelGrams('1 serving (40 g)', 2)).toBe(80);
    expect(servingLabelGrams('Packet (34.5 g)', 1)).toBe(34.5);
    expect(servingLabelGrams('1 cup (240 ml)', 0.5)).toBe(120);
    expect(servingLabelGrams('kg', 0.5)).toBe(500);
  });
  it('is null for a serving without a weight, or no quantity', () => {
    expect(servingLabelGrams('medium', 2)).toBeNull();
    expect(servingLabelGrams('serving', 1)).toBeNull();
    expect(servingLabelGrams(null, 1)).toBeNull();
    expect(servingLabelGrams('g', null)).toBeNull();
    expect(servingLabelGrams('g', 0)).toBeNull();
  });
});

describe('microText', () => {
  it('rounds by unit for display', () => {
    expect(microText(409.99, 'mg')).toBe('410 mg');
    expect(microText(0.02, 'mg')).toBe('<0.1 mg');
    expect(microText(2.46, 'mg')).toBe('2.5 mg');
    expect(microText(5, 'mcg')).toBe('5 mcg');
    expect(microText(1.26, 'g')).toBe('1.3 g');
    expect(microText(0, 'mg')).toBe('0 mg');
  });
});
