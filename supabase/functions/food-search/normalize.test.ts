import { assert, assertEquals } from '@std/assert';
import { cachePayload, canonicalBarcode, fdcSearchTerm, isUsdaSearchBody, normalizeQuery, offSnapshot, usdaBarcodeMatch, usdaSearchHits, usdaSnapshot, offContradicts } from './normalize.ts';

Deno.test('usda: search-shape nutrients, branded serving, brand and name cleaning', () => {
  const s = usdaSnapshot({
    fdcId: 1, description: '  PROTEIN   BAR\n', brandOwner: 'Acme', servingSize: 45.5, servingSizeUnit: 'g', householdServingFullText: '1 bar',
    foodNutrients: [
      { nutrientId: 1008, value: 400, unitName: 'KCAL' }, { nutrientId: 1003, value: 20, unitName: 'G' }, { nutrientId: 1005, value: 40, unitName: 'G' },
      { nutrientId: 1004, value: 15, unitName: 'G' }, { nutrientId: 1093, value: 300, unitName: 'MG' }, { nutrientId: 1092, value: 150, unitName: 'MG' },
    ],
  })!;
  assertEquals([s.name, s.brand, s.source], ['PROTEIN BAR', 'Acme', 'usda']);
  assertEquals([s.per100g.kcal, s.per100g.sodium, s.per100g.micros], [400, 300, { potassium: 150 }]);
  assertEquals(s.servings, [{ label: '1 bar (45.5 g)', grams: 45.5 }]);
});

Deno.test('usda: Atwater energy is the fallback, kJ is never read as kcal, junk is null', () => {
  const at = usdaSnapshot({ description: 'Egg', foodNutrients: [{ nutrient: { id: 2047, unitName: 'kcal' }, amount: 143 }] });
  assertEquals(at?.per100g.kcal, 143);
  assertEquals(usdaSnapshot({ description: 'Egg', foodNutrients: [{ nutrient: { id: 1008, unitName: 'kJ' }, amount: 600 }] }), null);
  for (const j of [null, 'x', 5, [], {}, { description: '', foodNutrients: [] }]) assertEquals(usdaSnapshot(j), null);
});

Deno.test('usda: name and brand are cut to the database limits, huge nutrient lists are bounded', () => {
  const s = usdaSnapshot({ description: 'n'.repeat(500), brandName: 'b'.repeat(500), foodNutrients: [{ nutrient: { id: 1008, unitName: 'kcal' }, amount: 1 }] })!;
  assertEquals([s.name.length, s.brand?.length], [120, 80]);
});

Deno.test('usda search: skips bad hits, caps at 25, tolerates a missing total', () => {
  const food = (i: number) => ({ fdcId: i, description: `F${i}`, foodNutrients: [{ nutrientId: 1008, value: 10, unitName: 'KCAL' }] });
  const r = usdaSearchHits({ foods: [...Array.from({ length: 40 }, (_, i) => food(i + 1)), { fdcId: 'x' }] });
  assertEquals([r.hits.length, r.total], [25, 25]);
  assertEquals(usdaSearchHits('nope'), { hits: [], total: 0 });
  assertEquals(usdaSearchHits({ foods: [{ fdcId: 1.5, description: 'x' }] }).hits, []);
});

Deno.test('usda barcode match ignores leading zeros and other codes', () => {
  const f = { fdcId: 3, description: 'A', gtinUpc: '00012345678905', foodNutrients: [{ nutrientId: 1008, value: 1, unitName: 'KCAL' }] };
  assertEquals(usdaBarcodeMatch({ foods: [f] }, '12345678905')?.id, '3');
  assertEquals(usdaBarcodeMatch({ foods: [f] }, '12345678906'), null);
});

Deno.test('off: units are converted, kJ fallback, missing macros default to 0, no name or energy is null', () => {
  const s = offSnapshot({
    product_name: 'Bar', brands: ' Acme ,x', serving_quantity: '30',
    nutriments: { 'energy_100g': 1255, proteins_100g: 10, 'vitamin-c_100g': 0.01, 'vitamin-d_100g': 0.000005, cholesterol_100g: 0.02, calcium_100g: 0.12 },
  })!;
  assertEquals(s.per100g.kcal, 300);
  assertEquals([s.per100g.carbs, s.per100g.fat, s.brand], [0, 0, 'Acme']);
  assertEquals(s.per100g.micros, { calcium: 120, vitaminC: 10, vitaminD: 5, cholesterol: 20 });
  assertEquals(s.servings, [{ label: '30 g', grams: 30 }]);
  assertEquals(offSnapshot({ product_name: 'x', nutriments: {} }), null);
  assertEquals(offSnapshot({ nutriments: { 'energy-kcal_100g': 1 } }), null);
  assertEquals(offSnapshot({ product_name: 'x', nutriments: { 'energy-kcal_100g': 5000 } }), null);
  assertEquals(offSnapshot({ product_name: 'x', nutriments: { 'energy-kcal_100g': 100, fat_100g: 400 } }), null);
});

Deno.test('usda: serving labels use portionDescription, never a numeric modifier code', () => {
  const nut = [{ nutrientId: 1008, value: 89, unitName: 'KCAL' }];
  const s = usdaSnapshot({
    fdcId: 2709224, description: 'Banana, raw', foodNutrients: nut,
    foodPortions: [
      { amount: 1, modifier: '10118', portionDescription: '1 cup, mashed', gramWeight: 225, measureUnit: { name: 'undetermined' } },
      { amount: 1, modifier: '60343', portionDescription: 'Quantity not specified', gramWeight: 118 },
      { amount: 1, modifier: 'cup', gramWeight: 240 },
      { amount: 2, modifier: '90000', gramWeight: 50 },
      { amount: 1, modifier: 'undetermined', gramWeight: 100 },
    ],
  })!;
  assertEquals(s.servings, [
    { label: '1 cup, mashed', grams: 225 },
    { label: '118 g', grams: 118 },
    { label: '1 cup', grams: 240 },
    { label: '50 g', grams: 50 },
    { label: '100 g', grams: 100 },
  ]);
});

Deno.test('normalizeQuery: trims, lowercases and collapses whitespace', () => {
  assertEquals(normalizeQuery('  Diet   COKE \t'), 'diet coke');
  assertEquals(normalizeQuery('Dal\n Makhani'), 'dal makhani');
  assertEquals(normalizeQuery('rice'), 'rice');
});

Deno.test('fdcSearchTerm: USDA search operators become spaces, so no term can be a syntax error at USDA', () => {
  // Unmatched brackets or quotes (typed mid-word, e.g. "Kadhi (no"), a lone slash or backslash: USDA answers 400.
  assertEquals(fdcSearchTerm('Kadhi (no'), 'kadhi no');
  assertEquals(fdcSearchTerm('Kadhi (no pakora)'), 'kadhi no pakora');
  assertEquals(fdcSearchTerm('"paneer tikka'), 'paneer tikka');
  assertEquals(fdcSearchTerm('1/2 cup rice'), '1 2 cup rice');
  assertEquals(fdcSearchTerm('roti\\'), 'roti');
  assertEquals(fdcSearchTerm('dal [tadka] {x} a:b c^2 d~ e* f? !g h&&i j||k <l> m=n'), 'dal tadka x a b c 2 d e f g h i j k l m n');
  assertEquals(fdcSearchTerm('sugar-free +cola'), 'sugar free cola');
  // Plain characters stay: apostrophes, accents, digits, commas, dots, percent, other scripts.
  assertEquals(fdcSearchTerm("Haldiram's 2% milk, café 1.5"), "haldiram's 2% milk, café 1.5");
  assertEquals(fdcSearchTerm('दाल  मखनी'), 'दाल मखनी');
  // Only operators: nothing left to search.
  assertEquals(fdcSearchTerm('(( ))'), '');
});

Deno.test('added sugars: USDA 1235 and OFF added-sugars_100g land in micros.addedSugar (grams, no scaling)', () => {
  const u = usdaSnapshot({
    description: 'Biscuit',
    foodNutrients: [{ nutrientId: 1008, value: 480, unitName: 'KCAL' }, { nutrientId: 2000, value: 25, unitName: 'G' }, { nutrientId: 1235, value: 18.5, unitName: 'G' }],
  })!;
  assertEquals(u.per100g.micros, { addedSugar: 18.5 });
  const o = offSnapshot({ product_name: 'Biscuit', nutriments: { 'energy-kcal_100g': 480, sugars_100g: 25, 'added-sugars_100g': 18.5 } })!;
  assertEquals(o.per100g.micros, { addedSugar: 18.5 });
  const none = offSnapshot({ product_name: 'Biscuit', nutriments: { 'energy-kcal_100g': 480 } })!;
  assertEquals('addedSugar' in none.per100g.micros, false);
});

Deno.test('added sugars above the total sugars (or the carbs when sugars are missing) are dropped, not cached', () => {
  const off = (n: Record<string, number>) => offSnapshot({ product_name: 'Biscuit', nutriments: { 'energy-kcal_100g': 480, ...n } })!.per100g.micros;
  assertEquals(off({ carbs_100g: 70, carbohydrates_100g: 70, sugars_100g: 25, 'added-sugars_100g': 250 }), {});
  assertEquals(off({ carbohydrates_100g: 70, sugars_100g: 25, 'added-sugars_100g': 30 }), {});
  assertEquals(off({ carbohydrates_100g: 70, sugars_100g: 25, 'added-sugars_100g': 25 }), { addedSugar: 25 });
  assertEquals(off({ carbohydrates_100g: 20, 'added-sugars_100g': 30 }), {});
  assertEquals(off({ carbohydrates_100g: 70, 'added-sugars_100g': 30 }), { addedSugar: 30 });
});

Deno.test('usda serving in millilitres is labelled ml, grams stay g (the number is the same)', () => {
  const base = { fdcId: 1, description: 'Cola', dataType: 'Branded', foodNutrients: [{ nutrientId: 1008, value: 42, unitName: 'KCAL' }, { nutrientId: 1003, value: 1, unitName: 'G' }, { nutrientId: 1005, value: 10, unitName: 'G' }, { nutrientId: 1004, value: 0, unitName: 'G' }] };
  const ml = usdaSnapshot({ ...base, servingSize: 250, servingSizeUnit: 'ml' });
  assertEquals(ml?.servings[0], { label: '250 ml', grams: 250 });
  const g = usdaSnapshot({ ...base, servingSize: 30, servingSizeUnit: 'g' });
  assertEquals(g?.servings[0], { label: '30 g', grams: 30 });
});

Deno.test('canonicalBarcode: UPC-A and EAN-13 agree; isUsdaSearchBody needs the foods list', () => {
  assertEquals(canonicalBarcode('012345678905'), '0012345678905');
  assertEquals(canonicalBarcode('0012345678905'), '0012345678905');
  assertEquals(isUsdaSearchBody({ foods: [] }), true);
  assertEquals([isUsdaSearchBody({}), isUsdaSearchBody(null), isUsdaSearchBody({ foods: 1 })], [false, false, false]);
});

Deno.test('a fiber, sugar, saturated fat or sodium the source does not give is null, a given 0 stays 0', () => {
  const four = (s: { per100g: { fiber: number | null; sugar: number | null; satFat: number | null; sodium: number | null } } | null) =>
    s && [s.per100g.fiber, s.per100g.sugar, s.per100g.satFat, s.per100g.sodium];
  const usda = (extra: object[]) => usdaSnapshot({ description: 'Food', foodNutrients: [{ nutrientId: 1008, unitName: 'KCAL', value: 100 }, ...extra] });
  assertEquals(four(usda([])), [null, null, null, null]);
  assertEquals(four(usda([1079, 2000, 1258, 1093].map((nutrientId) => ({ nutrientId, value: 0 })))), [0, 0, 0, 0]);
  const off = (nutriments: object) => offSnapshot({ product_name: 'Food', nutriments: { 'energy-kcal_100g': 100, ...nutriments } });
  assertEquals(four(off({})), [null, null, null, null]);
  assertEquals(four(off({ fiber_100g: 0, sugars_100g: 0, 'saturated-fat_100g': 0, sodium_100g: 0 })), [0, 0, 0, 0]);
  // An impossible number tells us nothing, so it is unknown too.
  assertEquals(four(off({ fiber_100g: 250, sodium_100g: 90 })), [null, null, null, null]);
  const p = cachePayload('off', '12345678', off({ fiber_100g: 3 })!, '2026-12-24T00:00:00Z');
  assertEquals([p.fiber, p.sugar, p.sat_fat, p.sodium], [3, null, null, null]);
});

Deno.test('a missing number is 0 only for a plain USDA food where that is certain; a given number and a branded food are left alone', () => {
  const food = (o: object, extra: object[] = []) =>
    usdaSnapshot({
      description: 'Chicken, breast, boneless, skinless, raw', dataType: 'Foundation', foodCategory: { description: 'Poultry Products' },
      foodNutrients: [{ nutrient: { id: 1008, unitName: 'kcal' }, amount: 106 }, { nutrient: { id: 1005 }, amount: 0.2 }, ...extra], ...o,
    })!.per100g;
  assertEquals([food({}).fiber, food({}).satFat, food({}).sodium], [0, null, null]);
  assertEquals(food({ foodCategory: 'Poultry Products', dataType: 'SR Legacy' }).fiber, 0);
  assertEquals(food({}, [{ nutrient: { id: 1079 }, amount: 0.4 }]).fiber, 0.4);
  assertEquals(food({ dataType: 'Branded' }).fiber, null);
  assertEquals(food({ foodCategory: undefined }).fiber, null);
  assertEquals(food({ description: 'Chicken, breast, breaded, fried' }).fiber, null);
});

Deno.test('no carbs or no fat in the source means none of their parts; a missing, tiny or given number is not touched', () => {
  const off = (n: object): (number | null | undefined)[] => {
    const p = offSnapshot({ product_name: 'Food', nutriments: { 'energy-kcal_100g': 100, ...n } })!.per100g;
    return [p.fiber, p.sugar, p.micros.addedSugar, p.satFat, p.sodium];
  };
  assertEquals(off({ carbohydrates_100g: 0, fat_100g: 0 }), [0, 0, 0, 0, null]);
  assertEquals(off({ carbohydrates_100g: 0, fat_100g: 3 }), [0, 0, 0, null, null]);
  // Missing carbs and fat are saved as 0 by us: that says nothing about their parts.
  assertEquals(off({}), [null, null, undefined, null, null]);
  // Saved as 0 after rounding, but the source did not say 0.
  assertEquals(off({ carbohydrates_100g: 0.004, fat_100g: 0.004 }), [null, null, undefined, null, null]);
  assertEquals(off({ carbohydrates_100g: 0.4, fat_100g: 0.4 }), [null, null, undefined, null, null]);
  assertEquals(off({ carbohydrates_100g: 0, fat_100g: 0, fiber_100g: 0.3, sugars_100g: 0.2, 'added-sugars_100g': 0.1, 'saturated-fat_100g': 0.1 }), [0.3, 0.2, 0.1, 0.1, null]);
  const usda = usdaSnapshot({ description: 'Food', dataType: 'Branded', foodNutrients: [{ nutrientId: 1008, unitName: 'KCAL', value: 100 }, { nutrientId: 1005, value: 0 }] })!.per100g;
  assertEquals([usda.fiber, usda.sugar, usda.micros.addedSugar, usda.satFat], [0, 0, 0, null]);
});

Deno.test('Open Food Facts entries that contradict themselves are recognised', () => {
  const entry = (nutriments: Record<string, number>) => ({ product_name: 'x', nutriments });
  // Per-serving numbers typed as per 100 g, while the kilojoules are per 100 g.
  assert(offContradicts(entry({ 'energy-kcal_100g': 10, 'energy-kj_100g': 123.3, carbohydrates_100g: 3 })));
  // The macros hold far more energy than the entry says.
  assert(offContradicts(entry({ 'energy-kcal_100g': 60, proteins_100g: 20, carbohydrates_100g: 60, fat_100g: 10 })));
  assert(!offContradicts(entry({ 'energy-kcal_100g': 370, 'energy-kj_100g': 1548, proteins_100g: 9, carbohydrates_100g: 62, fat_100g: 7 })));
  // Wine (alcohol), a sugar-free sweet (polyols) and a fibre powder are not mistakes.
  assert(!offContradicts(entry({ 'energy-kcal_100g': 83, 'energy_100g': 347, carbohydrates_100g: 2.6 })));
  assert(!offContradicts(entry({ 'energy-kcal_100g': 180, carbohydrates_100g: 95, polyols_100g: 90 })));
  assert(!offContradicts(entry({ 'energy-kcal_100g': 200, carbohydrates_100g: 85, fiber_100g: 70 })));
  assert(!offContradicts(entry({ proteins_100g: 20 })));
  assert(!offContradicts(null));
});
