import { describe, expect, it } from 'vitest';
import { aliasesFor, dedupe, fromCsv, looksBranded, migrationSql, nutrients, parseCsv, servingsOf, toCsv, uuidOf, type Row } from './usda-ref';

const row = (o: Partial<Row>): Row => ({
  fdcId: '1', dataset: 'sr', name: 'Lentils, raw', category: 'Legumes', kcal: 352, protein: 24.6, carbs: 63.4, fat: 1.06, fiber: 10.7,
  sugar: 2, satFat: 0.15, sodium: 6, servings: [{ label: '1 cup', grams: 192 }], aliases: [], ...o,
});

describe('usda-ref', () => {
  it('parses quoted CSV', () => {
    expect(parseCsv('a,b\n"x, ""y""",2\r\n')).toEqual([['a', 'b'], ['x, "y"', '2']]);
  });
  it('needs energy and the three macros, within the column limits', () => {
    expect(nutrients(new Map([[1008, 50], [1003, 1], [1004, 2], [1005, 3]]))?.kcal).toBe(50);
    expect(nutrients(new Map([[2048, 50], [1003, 1], [1004, 2], [1005, 3]]))?.kcal).toBe(50);
    expect(nutrients(new Map([[1008, 50], [1003, 1], [1004, 2]]))).toBeNull();
    expect(nutrients(new Map([[1008, 1200], [1003, 1], [1004, 2], [1005, 3]]))).toBeNull();
  });
  it('clamps small negative values (carbs by difference of raw meat) to 0', () => {
    const n = nutrients(new Map([[1008, 120], [1003, 20], [1004, 5], [1005, -0.48], [1079, -0.1]]));
    expect(n).toMatchObject({ carbs: 0, fiber: 0, kcal: 120 });
    expect(nutrients(new Map([[1008, 120], [1003, -1], [1004, -2], [1005, 0]]))).toMatchObject({ protein: 0, fat: 0 });
  });
  it('leaves a number USDA does not give unknown, through the CSV and into the SQL', () => {
    const n = nutrients(new Map([[1008, 120], [1003, 20], [1004, 5], [1005, 3], [1093, 0]]))!;
    expect(n).toMatchObject({ fiber: null, sugar: null, satFat: null, sodium: 0 });
    const rows = [row({ ...n })];
    expect(fromCsv(toCsv(rows))).toEqual(rows);
    expect(migrationSql(rows, 'test', '2026-12-13')).toContain('120, 20, 3, 5, null::numeric, null::numeric, null::numeric, 0,');
  });
  it('takes the parts of a stated 0 as 0, but not of a clamped or tiny number', () => {
    const parts = (carbs: number, fat: number, more: [number, number][] = []) => {
      const n = nutrients(new Map([[1008, 120], [1003, 20], [1004, fat], [1005, carbs], ...more]))!;
      return [n.fiber, n.sugar, n.satFat];
    };
    expect(parts(0, 0)).toEqual([0, 0, 0]);
    expect(parts(-0.48, 0.004)).toEqual([null, null, null]);
    expect(parts(0, 0, [[1079, 0.3], [2000, 0.2], [1258, 0.1]])).toEqual([0.3, 0.2, 0.1]);
  });
  it('builds serving labels and drops empty ones', () => {
    const p = (o: Record<string, string>) => ({ seq_num: '1', amount: '', measure_unit_id: '9999', portion_description: '', modifier: '', gram_weight: '0', ...o });
    const s = servingsOf([
      p({ amount: '1', modifier: 'cup, chopped', gram_weight: '140' }),
      p({ portion_description: '1 slice', gram_weight: '30', seq_num: '2' }),
      p({ portion_description: 'Quantity not specified', gram_weight: '0' }),
      p({ portion_description: '1 slice', gram_weight: '30', seq_num: '3' }),
    ], new Map());
    expect(s).toEqual([{ label: '1 cup, chopped', grams: 140 }, { label: '1 slice', grams: 30 }]);
  });
  it('flags SR brand names', () => {
    expect(looksBranded('Cereals ready-to-eat, KELLOGG, KELLOGG\'S Raisin Bran')).toBe(true);
    expect(looksBranded('Lentils, raw')).toBe(false);
  });
  it('makes aliases', () => {
    expect(aliasesFor('Lentils, raw')).toContainEqual({ lang: 'en', alias: 'raw lentils' });
    expect(aliasesFor('Cauliflower, raw')).toEqual([{ lang: 'en', alias: 'raw cauliflower' }]);
    expect(aliasesFor('Pasta with cream sauce, from home recipe')).toEqual([]);
  });
  it('prefers Foundation over SR over Survey for the same name', () => {
    const out = dedupe([row({ fdcId: '3', dataset: 'survey' }), row({ fdcId: '2', dataset: 'sr' }), row({ fdcId: '1', dataset: 'foundation' })], {});
    expect(out.map((r) => r.fdcId)).toEqual(['1']);
  });
  it('round-trips through the reviewed CSV', () => {
    const rows = [row({ aliases: [{ lang: 'en', alias: 'raw lentils' }] }), row({ fdcId: '2', name: 'Soup, "mixed", beef' })];
    expect(fromCsv(toCsv(rows))).toEqual(rows);
  });
  it('writes deterministic ids and quoted SQL', () => {
    expect(uuidOf('a')).toBe(uuidOf('a'));
    expect(uuidOf('a')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    const sql = migrationSql([row({ name: "Baker's yeast" })], 'test', '2026-12-13');
    expect(sql).toContain("'Baker''s yeast'");
    expect(sql).toContain("'usda:1'");
    expect(sql).toContain("'usda_cc0'");
  });
});
