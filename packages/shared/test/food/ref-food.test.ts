import { describe, expect, it } from 'vitest';
import {
  OGL_V3_URL,
  TACO_CREDIT,
  dropUsdaDuplicates,
  foodFromVersionRow,
  foodRegionsLabel,
  orderRefFoods,
  parseRefRows,
  refAttribution,
  creditParts,
  regionServingHint,
  suggestFoodRegion,
  toggleFoodRegion,
  withLabelNumbers,
} from '../../src';

const row = (over: Record<string, unknown>) => ({
  food_id: 'f1', version_id: 'v1', name: 'Arroz', brand: null, source_id: 'taco:1', regions: ['BR'], score: 2.6,
  kcal: '128', protein_g: 2.5, carbs_g: 28, fat_g: 0.2, fiber_g: null, servings: [{ label: 'colher de sopa', grams: 25 }], ...over,
});

describe('parseRefRows', () => {
  it('reads a row as a ref food with credit and fiber unknown', () => {
    const [f] = parseRefRows([row({})]);
    expect(f).toMatchObject({ source: 'ref', versionId: 'v1', attribution: TACO_CREDIT, regions: ['BR'], score: 2.6 });
    expect(f!.snapshot.per100g.kcal).toBe(128);
    expect(f!.snapshot.per100g.unknown).toEqual(['fiber', 'sugar', 'satFat', 'sodium']);
    expect(f!.snapshot.servings).toEqual([{ label: 'colher de sopa', grams: 25 }]);
  });
  it('skips rows without a name or ids, and non-arrays', () => {
    expect(parseRefRows([row({ name: ' ' }), row({ version_id: null }), null])).toEqual([]);
    expect(parseRefRows(null)).toEqual([]);
  });
});

describe('withLabelNumbers (search leaves out sugar, saturated fat and sodium)', () => {
  const numbers = (over: Record<string, unknown> = {}) => ({ id: 'v1', sugar_g: '0.4', sat_fat_g: 0, sodium_mg: 12, micros: { potassium: 30, bad: 'x' }, ...over });
  it('shows the known numbers, a known 0 too', () => {
    const [f] = withLabelNumbers(parseRefRows([row({ fiber_g: 1.6 })]), [numbers()]);
    expect(f!.snapshot.per100g).toMatchObject({ kcal: 128, fiber: 1.6, sugar: 0.4, satFat: 0, sodium: 12, micros: { potassium: 30 } });
    expect(f!.snapshot.per100g.unknown).toBeUndefined();
  });
  it('keeps an empty number not known, and fiber as the search gave it', () => {
    const [f] = withLabelNumbers(parseRefRows([row({})]), [numbers({ sugar_g: null })]);
    expect(f!.snapshot.per100g.unknown).toEqual(['fiber', 'sugar']);
  });
  it('leaves a food without a row as it was', () => {
    const foods = parseRefRows([row({})]);
    expect(withLabelNumbers(foods, [numbers({ id: 'other' })])).toEqual(foods);
  });
});

describe('credits', () => {
  it('TACO and Sovafit estimate lines', () => {
    expect(refAttribution('taco:9')).toContain('TACO');
    expect(refAttribution('sov-in:dal-tadka')).toContain('Sovafit estimate');
    expect(refAttribution('other')).toBeNull();
  });
  it('only dishes with a CoFID ingredient credit UK CoFID 2021 (OGL v3, carbs exclude fibre)', () => {
    const line = refAttribution('sov-in:macher-jhol') ?? '';
    expect(line).toContain('USDA');
    expect(line).toContain('Contains public sector information licensed under the Open Government Licence v3.0 (UK CoFID 2021, PHE/OHID).');
    expect(line).toContain('fibre');
    expect(refAttribution('sov-in:methi-thepla')).toBe(line);
    expect(refAttribution('sov-in:paneer-butter-masala')).toBe('Sovafit estimate, worked out from USDA ingredients');
    expect(refAttribution('sov-in:dal-tadka')).toBe('Sovafit estimate, worked out from USDA ingredients');
    expect(OGL_V3_URL).toBe('https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/');
    expect(refAttribution('sov-br:x')).toBe('Sovafit estimate, worked out from USDA ingredients');
  });
});

describe('ranking order', () => {
  it('boosted regional rows come first, ties keep database order', () => {
    const rows = parseRefRows([
      row({ version_id: 'a', name: 'Global dal', regions: [], score: 2 }),
      row({ version_id: 'b', name: 'Dal tadka', regions: ['IN'], score: 2.7 }),
      row({ version_id: 'c', name: 'Dal makhani', regions: ['IN'], score: 2.7 }),
    ]);
    expect(orderRefFoods(rows).map((f) => f.versionId)).toEqual(['b', 'c', 'a']);
  });
});

describe('food region setting', () => {
  it('suggests only supported phone regions', () => {
    expect(suggestFoodRegion('in')?.code).toBe('IN');
    expect(suggestFoodRegion('US')).toBeNull();
    expect(suggestFoodRegion(null)).toBeNull();
  });
  it('toggles up to three, null when empty', () => {
    expect(toggleFoodRegion(null, 'in')).toEqual(['IN']);
    expect(toggleFoodRegion(['IN'], 'BR')).toEqual(['IN', 'BR']);
    expect(toggleFoodRegion(['IN'], 'IN')).toBeNull();
    expect(toggleFoodRegion(['IN', 'BR', 'TR'], 'XX')).toEqual(['BR', 'TR', 'XX']);
  });
  it('labels', () => {
    expect(foodRegionsLabel(null)).toBe('Off');
    expect(foodRegionsLabel(['IN', 'BR'])).toBe('India, Brazil');
  });
});

describe('regionServingHint', () => {
  it('names the region unit with its English hint and grams', () => {
    expect(regionServingHint([{ label: 'katori', grams: 150 }], ['IN'])).toBe('1 katori (bowl) ≈ 150 g');
    expect(regionServingHint([{ label: 'colher de sopa', grams: 25 }], ['BR'])).toBe('1 colher de sopa (tablespoon) ≈ 25 g');
  });
  it('null when no serving matches', () => {
    expect(regionServingHint([{ label: '1 cup', grams: 240 }], ['IN'])).toBeNull();
    expect(regionServingHint([{ label: 'katori', grams: 150 }], null)).toBeNull();
  });
});

describe('foodFromVersionRow keeps the TACO credit for a ref food (Recents)', () => {
  it('credits by source id', () => {
    const v = { id: 'v', food_id: 'f', name: 'Arroz', brand: null, kcal: 1, protein_g: 1, carbs_g: 1, fat_g: 1, fiber_g: 1, sugar_g: null, sat_fat_g: null, sodium_mg: null, micros: {}, servings: [] };
    expect(foodFromVersionRow(v, 'ref', undefined, 'taco:1').attribution).toBe(TACO_CREDIT);
    expect(foodFromVersionRow(v, 'ref', undefined, null).attribution).toBeNull();
  });
});

describe('dropUsdaDuplicates', () => {
  const hit = (fdcId: string) => ({ fdcId, name: 'x' });
  it('a ref food from usda:171077 replaces the USDA hit 171077; an unrelated hit stays', () => {
    expect(dropUsdaDuplicates([{ sourceId: 'usda:171077' }], [hit('171077'), hit('999')])).toEqual([hit('999')]);
  });
  it('taco:171077 and other ids never match', () => {
    expect(dropUsdaDuplicates([{ sourceId: 'taco:171077' }, { sourceId: 'usda:17107' }, { sourceId: 'usda:171077x' }, { sourceId: '' }], [hit('171077')])).toEqual([hit('171077')]);
  });
  it('no refs keeps every hit', () => {
    expect(dropUsdaDuplicates([], [hit('1'), hit('2')])).toEqual([hit('1'), hit('2')]);
  });
});

describe('creditParts', () => {
  it('turns the licence name into a link to the OGL v3 page', () => {
    const parts = creditParts(refAttribution('sov-in:methi-thepla'));
    expect(parts.map((p) => p.text).join('')).toBe(refAttribution('sov-in:methi-thepla'));
    expect(parts.filter((p) => p.href)).toEqual([{ text: 'Open Government Licence v3.0', href: OGL_V3_URL }]);
  });
  it('leaves other credits as one plain piece', () => {
    expect(creditParts('Data from Open Food Facts')).toEqual([{ text: 'Data from Open Food Facts' }]);
    expect(creditParts(null)).toEqual([]);
  });
});
