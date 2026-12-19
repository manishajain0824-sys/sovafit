import { describe, expect, it } from 'vitest';
import { emptyCustomFoodForm } from '../../src/nutrition/food-client';
import { formFromLabelScan, parseNutritionLabel } from '../../src/nutrition/label-scan';

const lines = (s: string) => s.trim().split('\n');

describe('parseNutritionLabel: UK/EU tables', () => {
  it('takes the per 100 g column of a per 100 g + per bar table, kJ/kcal on one line, salt as sodium', () => {
    const r = parseNutritionLabel(
      lines(`
NUTRITION
Typical values Per 100g Per bar (40g) %RI*
Energy 1569kJ/375kcal 628kJ/150kcal 8%
Fat 15g 6.0g 9%
of which saturates 5.2g 2.1g 11%
Carbohydrate 45g 18g 7%
of which sugars 10.5g 4.2g 5%
Fibre 12.5g 5.0g
Protein 37.5g 15g 30%
Salt 0.75g 0.30g 5%
`),
    );
    expect(r.basis).toEqual({ amount: 100, unit: 'g', text: 'Per 100g', column: 'per100' });
    expect(r.values).toEqual({ kcal: 375, fat: 15, satFat: 5.2, carbs: 45, sugar: 10.5, fiber: 12.5, protein: 37.5, sodium: 300 });
  });

  it('reads cells split onto their own lines, kJ and kcal on separate lines, commas as decimals and "<0,01 g"', () => {
    const r = parseNutritionLabel(
      lines(`
Nutrition information
Per 100 g
Per serving (30 g)
Energy
1569 kJ
471 kJ
375 kcal
113 kcal
Fat
12,5 g
3,8 g
of which saturates
1,2 g
0,4 g
Carbohydrate
60,1 g
18,0 g
of which sugars
22 g
6,6 g
Fibre
7,4 g
2,2 g
Protein
9,8 g
2,9 g
Salt
<0,01 g
<0,01 g
`),
    );
    expect(r.basis).toEqual({ amount: 100, unit: 'g', text: 'Per 100 g', column: 'per100' });
    expect(r.values).toEqual({ kcal: 375, fat: 12.5, satFat: 1.2, carbs: 60.1, sugar: 22, fiber: 7.4, protein: 9.8, sodium: 0 });
  });

  it('converts kJ to kcal when the label has only kJ', () => {
    const r = parseNutritionLabel(lines('Per 100g Per bar (40g)\nEnergy 1569 kJ 628 kJ\nProtein 20g 8g'));
    expect(r.values.kcal).toBe(375);
    expect(r.values.protein).toBe(20);
  });

  it('reads "Energy kJ/kcal 1569/375" with unitless pairs', () => {
    const r = parseNutritionLabel(lines('Per 100 g Per portion (25 g)\nEnergy kJ/kcal 1569/375 392/94\nFat g 15 3.8'));
    expect(r.values).toEqual({ kcal: 375, fat: 15 });
  });

  it('reads a kJ value printed with a thousands separator', () => {
    const r = parseNutritionLabel(lines('Per 100g\nEnergy 1,569 kJ'));
    expect(r.values.kcal).toBe(375);
  });

  it('uses the per 100 column even when it is printed second', () => {
    const r = parseNutritionLabel(lines('Per serving (30g) Per 100g\nEnergy 113kcal 375kcal\nProtein 2.9g 9.8g'));
    expect(r.basis?.column).toBe('per100');
    expect(r.values).toEqual({ kcal: 375, protein: 9.8 });
  });

  it('never mixes columns: a row missing its per 100 value stays unread', () => {
    const r = parseNutritionLabel(lines('Per serving (30g) Per 100g\nEnergy 113kcal 375kcal\nFibre 3g'));
    expect(r.values.fiber).toBeUndefined();
    expect(r.values.kcal).toBe(375);
  });

  it('reads per 100 ml for drinks', () => {
    const r = parseNutritionLabel(lines('Typical values per 100ml\nEnergy 180kJ / 42kcal\nCarbohydrate 10.6g\nof which sugars 10.6g\nSalt 0g'));
    expect(r.basis).toEqual({ amount: 100, unit: 'ml', text: 'per 100ml', column: 'per100' });
    expect(r.values).toEqual({ kcal: 42, carbs: 10.6, sugar: 10.6, sodium: 0 });
  });
});

describe('parseNutritionLabel: serving-only labels', () => {
  it('uses "per bar (40 g)" when there is no per 100 column', () => {
    const r = parseNutritionLabel(
      lines(`
Nutrition per bar (40 g)
Energy 750 kJ / 180 kcal
Fat 6 g
of which saturates 2.1 g
Carbohydrate 18 g
of which sugars 4.2 g
Fibre 5 g
Protein 15 g
Salt 0.3 g
`),
    );
    expect(r.basis).toEqual({ amount: 40, unit: 'g', text: 'per bar (40 g)', column: 'serving' });
    expect(r.values).toEqual({ kcal: 180, fat: 6, satFat: 2.1, carbs: 18, sugar: 4.2, fiber: 5, protein: 15, sodium: 120 });
  });

  it('reads a US Nutrition Facts panel per serving, with added sugars and sodium in mg', () => {
    const r = parseNutritionLabel(
      lines(`
Nutrition Facts
8 servings per container
Serving size 2/3 cup (55g)
Amount per serving
Calories 230
% Daily Value*
Total Fat 8g 10%
Saturated Fat 1g 5%
Trans Fat 0g
Cholesterol 0mg 0%
Sodium 160mg 7%
Total Carbohydrate 37g 13%
Dietary Fiber 4g 14%
Total Sugars 12g
Includes 10g Added Sugars 20%
Protein 3g
Vitamin D 2mcg 10%
`),
    );
    expect(r.basis).toEqual({ amount: 55, unit: 'g', text: 'Serving size 2/3 cup (55g)', column: 'serving' });
    expect(r.values).toEqual({ kcal: 230, fat: 8, satFat: 1, sodium: 160, carbs: 37, fiber: 4, sugar: 12, addedSugar: 10, protein: 3 });
  });

  it('reads "Calories" and its number on separate lines', () => {
    const r = parseNutritionLabel(lines('Serving size 1 bar (40g)\nAmount per serving\nCalories\n180\nProtein 15g'));
    expect(r.values).toEqual({ kcal: 180, protein: 15 });
  });

  it('prefers a printed sodium row over salt, and g of sodium becomes mg', () => {
    const r = parseNutritionLabel(lines('Per 100g\nSodium 0.12g\nSalt 0.3g'));
    expect(r.values.sodium).toBe(120);
  });

  it('drops a value bigger than the amount it is for (a misread)', () => {
    const r = parseNutritionLabel(lines('Per bar (40 g)\nProtein 150 g\nFat 6 g'));
    expect(r.values).toEqual({ fat: 6 });
  });

  it('returns values with no basis when the column heading is unreadable', () => {
    const r = parseNutritionLabel(lines('Energy 375kcal\nProtein 9.8g'));
    expect(r.basis).toBeNull();
    expect(r.values).toEqual({ kcal: 375, protein: 9.8 });
  });

  it('reads nothing from text that is not a nutrition table', () => {
    const r = parseNutritionLabel(lines('Ingredients: oats, honey 12%, salt.\nBest before 12.03.2027\nStore in a cool dry place'));
    expect(r).toEqual({ values: {}, basis: null });
  });

  it('splits blocks that hold several lines', () => {
    const r = parseNutritionLabel(['Per 100g\nEnergy 375kcal', 'Protein 9.8g']);
    expect(r.values).toEqual({ kcal: 375, protein: 9.8 });
  });
});

describe('parseNutritionLabel: review fixes (PR #678)', () => {
  it('reads "gm" as grams and never shortens a number with trailing letters', () => {
    const r = parseNutritionLabel(lines('Per 100gm\nProtein 15gm\nFat 9.8gm\nCarbohydrate 15q'));
    expect(r.basis).toEqual({ amount: 100, unit: 'g', text: 'Per 100gm', column: 'per100' });
    expect(r.values).toEqual({ protein: 15, fat: 9.8 });
  });

  it('reads "per bar (40gm)" as a 40 g serving', () => {
    expect(parseNutritionLabel(lines('Nutrition per bar (40gm)\nProtein 15gm')).basis).toEqual({ amount: 40, unit: 'g', text: 'per bar (40gm)', column: 'serving' });
  });

  it('gives no wrong value when OCR reads every label first and every value after', () => {
    const r = parseNutritionLabel(
      lines('Per 100g Per bar (40g)\nEnergy\nFat\nCarbohydrate\nProtein\nSalt\n1569kJ/375kcal\n628kJ/150kcal\n15 g\n6 g\n45 g\n18 g\n37.5 g\n15 g\n0.75 g\n0.3 g'),
    );
    expect(r.values).toEqual({});
  });

  it('takes no more cells on a row than the label has columns', () => {
    expect(parseNutritionLabel(lines('Per 100g\nSalt\n0.75 g\n15 g\n6 g')).values).toEqual({ sodium: 300 });
  });

  it('does not take an energy value onto a grams row', () => {
    expect(parseNutritionLabel(lines('Per 100g\nSalt\n375 kcal')).values).toEqual({ kcal: 375 });
    expect(parseNutritionLabel(lines('Per 100g\nSalt\n1569kJ/375kcal')).values).toEqual({});
  });

  it('does not count "2 servings per pack" as a column', () => {
    const r = parseNutritionLabel(lines('2 servings per pack\nPer serving (30g) Per 100g\nProtein 2.9g 9.8g'));
    expect(r.basis?.column).toBe('per100');
    expect(r.values).toEqual({ protein: 9.8 });
  });
});

describe('formFromLabelScan', () => {
  it('fills what was read, leaves the rest empty and lists it, and keeps name and brand', () => {
    const form = { ...emptyCustomFoodForm(), name: 'Protein bar', brand: 'Acme', fiber: '9' };
    const r = formFromLabelScan(form, {
      values: { kcal: 180, protein: 15, carbs: 18, fat: 6, sugar: 4.2, fiber: 5, satFat: 2.1, sodium: 120 },
      basis: { amount: 40, unit: 'g', text: 'per bar (40 g)', column: 'serving' },
    });
    expect(r.form).toMatchObject({ name: 'Protein bar', brand: 'Acme', kcal: '180', protein: '15', sugar: '4.2', fiber: '5', sodium: '120', addedSugar: '', per: '40', perUnit: 'g' });
    expect(r.missed).toEqual(['addedSugar']);
    expect(r.found).toBe(true);
  });

  it('leaves "Values per" empty and missed when the basis amount was not read', () => {
    const r = formFromLabelScan({ ...emptyCustomFoodForm(), perUnit: 'ml' }, { values: { kcal: 375 }, basis: null });
    expect(r.form.per).toBe('');
    expect(r.form.perUnit).toBe('ml');
    expect(r.missed).toContain('per');
    expect(r.missed).toContain('protein');
  });

  it('changes nothing when nothing was read', () => {
    const form = { ...emptyCustomFoodForm(), kcal: '99' };
    const r = formFromLabelScan(form, { values: {}, basis: null });
    expect(r).toEqual({ form, missed: [], found: false });
  });
});
