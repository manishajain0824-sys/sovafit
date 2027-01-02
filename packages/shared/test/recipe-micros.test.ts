import { describe, expect, it } from 'vitest';
import { emptyNutrients, MICRONUTRIENTS, recipeMicroRows } from '../src/nutrition/food-nutrients';

const known = (rows: ReturnType<typeof recipeMicroRows>) => Object.fromEntries(rows.map((r) => [r.key, r.known ? r.value : null]));

describe('recipeMicroRows: one serving of a recipe', () => {
  it('lists every micronutrient in the shared order', () => {
    expect(recipeMicroRows(emptyNutrients(), []).map((r) => r.key)).toEqual(MICRONUTRIENTS.map((m) => m.key));
  });

  it('shows a dash, never 0, when no ingredient has the number', () => {
    const rows = known(recipeMicroRows(emptyNutrients(), ['fiber', 'sugar', 'satFat', 'sodium', 'addedSugar']));
    expect(Object.values(rows).every((v) => v === null)).toBe(true);
  });

  it('shows the sum of the ingredients that have it', () => {
    const n = { ...emptyNutrients(), fiber: 7.9, sodium: 612, micros: { iron: 4.1 } };
    const rows = known(recipeMicroRows(n, ['fiber', 'sodium']));
    expect([rows.fiber, rows.sodium, rows.iron, rows.calcium]).toEqual([7.9, 612, 4.1, null]);
  });

  it('shows 0 when every ingredient says 0', () => {
    const rows = known(recipeMicroRows({ ...emptyNutrients(), micros: { cholesterol: 0 } }, []));
    expect([rows.fiber, rows.sugar, rows.cholesterol]).toEqual([0, 0, 0]);
  });

  it('treats a 0 from an old recipe, which cannot tell, as no number', () => {
    const rows = known(recipeMicroRows({ ...emptyNutrients(), sugar: 5.2 }, null));
    expect([rows.sugar, rows.fiber]).toEqual([5.2, null]);
  });
});
