import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { foodNorm, recipeSnapshot, type FoodSnapshot, type RecipeIngredient } from '@caltracker/shared';
import { parseCsv, uuidOf } from './usda-ref';

// Sovafit-made Indian dishes (foods.kind 'ref', source_id 'sov-in:<slug>', regions {IN}, food_versions.license 'sovafit').
// Plan: sovafit-ops/plans/nutrition/regional-food-scope.md ("India", "Data pipeline").
//
//   india/ingredients.csv  USDA FoodData Central ingredients (public domain, CC0), plus a few UK CoFID 2021 rows (Open Government Licence v3.0; cofid:<id>, carbs exclude fibre) and one recipe
//                          row (recipe:usda:<fdcId>); key, source id and the values per 100 g. Dishes themselves stay license sovafit.
//   india/dishes.csv       one reviewed row per dish: grams of each ingredient, the cooked weight of the batch, household
//                          servings (katori, roti, glass ...) and aliases (en, hi-Latn, hi). Our own estimates; NO IFCT / INDB /
//                          NIN data is used or copied.
//   USDA has no row for some ingredients, so the closest proxy is used (estimates, listed in the PR): Remaining proxies: chhena = paneer, jaggery = brown sugar, mutton = goat, tinda = zucchini, bajra = millet, garam masala = curry powder, poha = raw white rice,
//   fish = tilapia. Not proxies any more: urad = USDA mungo 174259, lauki = USDA calabash 169232, methi / rohu = CoFID, paneer = a Sovafit estimate (Indian brand label),
//   mawa = recipe from USDA buffalo milk 171280 boiled down to about 24% water.
//   The per-100 g values are worked out with the shared recipe function (recipeSnapshot), like a coach's own recipe.
//
//   pnpm --filter @caltracker/scripts exec tsx food-seed/india-dishes.ts migration --out ../supabase/migrations --start 20261214600000
//   pnpm --filter @caltracker/scripts exec tsx food-seed/india-dishes.ts variants --out ../supabase/migrations --start 20261216110000  (the ~33 regional variants)
//   writes ONE add-only data migration (foods, versions, current-version link, aliases); re-running writes the same ids.
//   pnpm --filter @caltracker/scripts exec tsx food-seed/india-dishes.ts revision2 --out ../supabase/migrations --start 20261216300000  (chole bhature plate fat, new version)
//   NOTE: 20261214600000 is FROZEN (deployed). Later data fixes go through `revision` (new versions, see revisionSql), never by regenerating v1.
//   pnpm --filter @caltracker/scripts exec tsx food-seed/india-dishes.ts revision --out ../supabase/migrations --start 20261215100000

export type Ingredient = { key: string; sourceId: string; name: string; per100g: FoodSnapshot['per100g'] };
export type Serving = { label: string; grams: number };
export type Alias = { lang: 'en' | 'hi' | 'hi-Latn'; alias: string };
export type Dish = {
  slug: string;
  name: string;
  restaurant: boolean;
  yieldG: number;
  ingredients: { key: string; grams: number }[];
  servings: Serving[];
  aliases: Alias[];
};
export type Computed = Dish & { sourceId: string; kcal: number; protein: number; carbs: number; fat: number; fiber: number; sugar: number; satFat: number; sodium: number };

export const RESTAURANT_BRAND = 'Restaurant estimate';
export const MAX_ALIASES = 12;
const DEVANAGARI = /[ऀ-ॿ]/;

const num = (s: string | undefined) => Number(s ?? '');
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

export function parseIngredients(text: string): Map<string, Ingredient> {
  const [, ...rows] = parseCsv(text);
  const out = new Map<string, Ingredient>();
  for (const r of rows) {
    const [key = '', sourceId = '', name = '', kcal, protein, carbs, fat, fiber, sugar, satFat, sodium] = r;
    out.set(key, { key, sourceId, name, per100g: { kcal: num(kcal), protein: num(protein), carbs: num(carbs), fat: num(fat), fiber: num(fiber), sugar: num(sugar), satFat: num(satFat), sodium: num(sodium), micros: {} } });
  }
  return out;
}

const splitPairs = (s: string, sep: string) => s.split(sep).map((p) => p.trim()).filter((p) => p !== '').map((p) => {
  const i = p.lastIndexOf('=');
  return [p.slice(0, i), p.slice(i + 1)] as const;
});

export function parseDishes(text: string): Dish[] {
  const [, ...rows] = parseCsv(text);
  return rows.map((r) => {
    const [slug = '', name = '', flag = '', yieldG = '', ingredients = '', servings = '', aliases = ''] = r;
    return {
      slug, name, restaurant: flag === 'R', yieldG: num(yieldG),
      ingredients: splitPairs(ingredients, ';').map(([key, g]) => ({ key, grams: num(g) })),
      servings: splitPairs(servings, '|').map(([label, g]) => ({ label, grams: num(g) })),
      aliases: aliases.split('|').filter((a) => a !== '').map((a) => ({ lang: a.slice(0, a.indexOf(':')) as Alias['lang'], alias: a.slice(a.indexOf(':') + 1) })),
    };
  });
}

/** Per 100 g of the finished dish, from the ingredient grams and the cooked weight (shared recipe maths). */
export function compute(dish: Dish, ingredients: Map<string, Ingredient>): Computed {
  const list: RecipeIngredient[] = dish.ingredients.map((i) => {
    const ing = ingredients.get(i.key);
    if (!ing) throw new Error(`${dish.slug}: unknown ingredient ${i.key}`);
    return { grams: i.grams, snapshot: { name: ing.name, brand: null, source: 'usda', per100g: ing.per100g, servings: [] } };
  });
  const p = recipeSnapshot(dish.name, list, 1, dish.yieldG).per100g;
  return {
    ...dish, sourceId: `sov-in:${dish.slug}`,
    kcal: round(p.kcal, 1), protein: round(p.protein, 2), carbs: round(p.carbs, 2), fat: round(p.fat, 2), fiber: round(p.fiber, 2),
    sugar: round(p.sugar, 2), satFat: round(p.satFat, 2), sodium: round(p.sodium, 1),
  };
}

/** Every problem found in the reviewed data, as readable lines (empty = fine). Limits mirror the database checks. */
export function validate(dishes: Dish[], ingredients: Map<string, Ingredient>): string[] {
  const bad: string[] = [];
  const slugs = new Set<string>();
  const names = new Map<string, string>();
  const aliasOwner = new Map<string, string>();
  for (const d of dishes) {
    const at = (m: string) => bad.push(`${d.slug || '(no slug)'}: ${m}`);
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(d.slug)) at('slug must match [a-z0-9-], at most 32 characters (source_id sov-in:<slug>)');
    if (slugs.has(d.slug)) at('duplicate slug / source_id');
    slugs.add(d.slug);
    if (d.name.length < 1 || d.name.length > 120 || d.name !== d.name.trim()) at('name must be 1-120 characters, trimmed');
    const nameNorm = foodNorm(d.name);
    if (names.has(nameNorm)) at(`name collides with ${names.get(nameNorm)}`);
    names.set(nameNorm, d.slug);
    if (d.restaurant && RESTAURANT_BRAND.length > 80) at('brand too long');

    // grams
    const keys = new Set<string>();
    let sum = 0;
    if (d.ingredients.length < 1 || d.ingredients.length > 60) at('1 to 60 ingredients');
    for (const i of d.ingredients) {
      if (!ingredients.has(i.key)) at(`unknown ingredient "${i.key}"`);
      if (keys.has(i.key)) at(`ingredient "${i.key}" listed twice`);
      keys.add(i.key);
      if (!(i.grams > 0 && i.grams <= 1500)) at(`ingredient "${i.key}" grams must be 0-1500`);
      sum += i.grams;
    }
    if (!(d.yieldG > 0)) at('yield_g must be positive');
    else if (d.yieldG < sum * 0.3 || d.yieldG > sum * 10) at(`cooked weight ${d.yieldG} g is not plausible for ${round(sum, 1)} g of ingredients (0.3x to 10x)`);

    // servings
    if (d.servings.length < 1 || d.servings.length > 8) at('1 to 8 servings');
    const labels = new Set<string>();
    for (const s of d.servings) {
      if (s.label.length < 1 || s.label.length > 40) at(`serving label "${s.label}" must be 1-40 characters`);
      if (labels.has(s.label.toLowerCase())) at(`serving "${s.label}" listed twice`);
      labels.add(s.label.toLowerCase());
      if (!(s.grams >= 1 && s.grams <= d.yieldG)) at(`serving "${s.label}" ${s.grams} g must be 1 g up to the batch weight ${d.yieldG} g`);
    }

    // aliases
    if (d.aliases.length < 2 || d.aliases.length > MAX_ALIASES) at(`2 to ${MAX_ALIASES} aliases`);
    if (!d.aliases.some((a) => a.lang === 'hi')) at('needs a Devanagari (hi) alias');
    if (!d.aliases.some((a) => a.lang === 'hi-Latn')) at('needs a hi-Latn alias');
    const seen = new Set<string>([nameNorm]);
    for (const a of d.aliases) {
      if (!['en', 'hi', 'hi-Latn'].includes(a.lang)) at(`alias lang "${a.lang}" must be en, hi or hi-Latn`);
      if (a.alias.length < 1 || a.alias.length > 80 || a.alias !== a.alias.trim()) at(`alias "${a.alias}" must be 1-80 characters, trimmed`);
      if (a.lang === 'hi' ? !DEVANAGARI.test(a.alias) : DEVANAGARI.test(a.alias)) at(`alias "${a.alias}" is in the wrong script for ${a.lang}`);
      const n = foodNorm(a.alias);
      if (n === '' ) at(`alias "${a.alias}" has no searchable text`);
      if (seen.has(n)) at(`alias "${a.alias}" repeats the name or another alias after normalising`);
      seen.add(n);
      const owner = aliasOwner.get(n);
      if (owner && owner !== d.slug) at(`alias "${a.alias}" is also used by ${owner}`);
      aliasOwner.set(n, d.slug);
      const named = names.get(n);
      if (named && named !== d.slug) at(`alias "${a.alias}" equals the name of ${named}`);
    }

    // computed nutrients
    if (![...keys].every((k) => ingredients.has(k))) continue;
    const c = compute(d, ingredients);
    const macros = c.protein + c.carbs + c.fat;
    if (c.kcal < 5 || c.kcal > 700) at(`${c.kcal} kcal per 100 g is outside 5-700`);
    if ([c.protein, c.carbs, c.fat].some((v) => v < 0 || v > 100) || macros > 100.5) at(`macros ${round(macros, 1)} g per 100 g (protein+carbs+fat must stay within 100 g)`);
    const atwater = 4 * c.protein + 4 * c.carbs + 9 * c.fat;
    if (c.kcal >= 20 && Math.abs(atwater - c.kcal) / c.kcal > 0.3) at(`kcal ${c.kcal} does not match macros (${round(atwater, 0)} kcal from 4P+4C+9F)`);
    for (const s of d.servings) if ((c.kcal * s.grams) / 100 > 1500) at(`serving "${s.label}" is over 1500 kcal`);
  }
  return bad;
}

// --- Migration --------------------------------------------------------------------------------------------------

const sq = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Version ids: generation 1 is the original migration; generation 2 is the audit fix (revision 1). Logged meals point at a version id, so old ids never change. */
const idOf = (r: Computed, gen: 1 | 2 | 3 = 1) => ({ food: uuidOf(`food:${r.sourceId}`), ver: uuidOf(`${gen === 1 ? 'ver' : gen === 2 ? 'ver2' : 'ver3'}:${r.sourceId}`) });
const brandOf = (r: Computed) => (r.restaurant ? sq(RESTAURANT_BRAND) : 'null');
export const foodTuple = (r: Computed) => `(${sq(idOf(r).food)}, 'ref', ${sq(r.sourceId)}, ${sq(r.name)}, ${brandOf(r)}, '{IN}')`;
export const versionTuple = (r: Computed, gen: 1 | 2 | 3 = 1) => `(${sq(idOf(r, gen).ver)}, ${sq(idOf(r).food)}, ${sq(r.name)}, ${brandOf(r)}, ${r.kcal}, ${r.protein}, ${r.carbs}, ${r.fat}, ${r.fiber}, ${r.sugar}, ${r.satFat}, ${r.sodium}, ${sq(JSON.stringify(r.servings))}::jsonb)`;
const aliasTuples = (r: Computed) => r.aliases.map((a) => `(${sq(idOf(r).food)}, ${sq(a.alias)}, ${sq(a.lang)})`);

export function migrationSql(rows: Computed[]): string {
  const id = (r: Computed) => idOf(r);
  const foods = rows.map(foodTuple).join(',\n');
  const vers = rows.map((r) => versionTuple(r)).join(',\n');
  const link = rows.map((r) => `(${sq(id(r).food)}::uuid, ${sq(id(r).ver)}::uuid)`).join(',\n');
  const aliases = rows.flatMap((r) => r.aliases.map((a) => `(${sq(id(r).food)}, ${sq(a.alias)}, ${sq(a.lang)})`));
  return [
    '-- Regional food PR 4 (India): Sovafit-made Indian dishes (foods.kind ref, regions {IN}, license sovafit).',
    '-- Generated by scripts/food-seed/india-dishes.ts from the reviewed scripts/food-seed/india/*.csv; do not edit by hand.',
    `-- ${rows.length} dishes (${rows.filter((r) => r.restaurant).length} flagged "${RESTAURANT_BRAND}"), ${aliases.length} aliases. Per 100 g, worked out from USDA FoodData Central`,
    '-- ingredients (public domain) and a few UK CoFID 2021 rows (paneer, fenugreek leaves, rohu; Open Government Licence v3.0:',
    '-- Contains public sector information licensed under the OGL v3.0) with the shared recipe maths. Our own estimates: no IFCT, INDB or NIN data.',
    '-- Data only and add-only (insert ... on conflict do nothing): the schema is in 20261213300000_regional_food_db.sql, which it needs.',
    '-- Deploys with the database; nothing in the web or phone code has to ship first.',
    '',
    'insert into public.foods (id, kind, source_id, name, brand, regions) values',
    `${foods}\non conflict do nothing;`,
    '',
    'insert into public.food_versions (id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings, license)',
    `select v.id::uuid, v.food_id::uuid, v.name, v.brand, v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.sugar_g, v.sat_fat_g, v.sodium_mg, v.servings, 'sovafit' from (values\n${vers}\n) as v(id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings)`,
    'on conflict do nothing;',
    '',
    `update public.foods f set current_version_id = l.ver from (values\n${link}\n) as l(food, ver) where f.id = l.food and f.current_version_id is null;`,
    '',
    'insert into public.food_aliases (food_id, alias, lang) values',
    `${aliases.join(',\n')}\non conflict do nothing;`,
    '',
  ].join('\n');
}

// --- Revision 1 (nutrition audit, 14 Dec 2026) ------------------------------------------------------------------
// The v1 migration is frozen (already deployed; logged meals point at its version ids). A fix adds a NEW version per changed
// dish and moves foods.current_version_id to it; nothing is deleted or updated in food_versions (they are immutable).

/** Dishes whose numbers, servings or name changed after v1: the 12 paneer dishes (paneer row now about 20 g protein per 100 g) and the audit fixes. */
export const REVISION_1_CHANGED: readonly string[] = [
  'palak-paneer', 'paneer-butter-masala', 'kadai-paneer', 'shahi-paneer', 'matar-paneer', 'paneer-bhurji', 'paneer-tikka', 'paneer-do-pyaza',
  'chilli-paneer', 'navratan-korma', 'malai-kofta', 'paneer-paratha', 'kadhi', 'paratha', 'naan', 'butter-naan', 'garlic-naan', 'tandoori-chicken',
  'samosa', 'pav-bhaji',
];
/** Dishes that did not exist in v1. */
export const REVISION_1_NEW: readonly string[] = ['pav-bhaji-plate', 'kadhi-pakora'];

export function revisionSql(rows: Computed[]): string {
  const changed = rows.filter((r) => REVISION_1_CHANGED.includes(r.slug));
  const added = rows.filter((r) => REVISION_1_NEW.includes(r.slug));
  if (changed.length !== REVISION_1_CHANGED.length || added.length !== REVISION_1_NEW.length) throw new Error('revision lists name a dish that is not in dishes.csv');
  const all = [...changed, ...added];
  const vers = all.map((r) => versionTuple(r, 2)).join(',\n');
  const link = all.map((r) => `(${sq(idOf(r).food)}::uuid, ${sq(idOf(r, 2).ver)}::uuid, ${sq(r.name)}, ${added.includes(r) ? 'null::uuid' : sq(idOf(r, 1).ver) + '::uuid'})`).join(',\n');
  return [
    '-- Nutrition audit fixes for the India dishes (14 Dec 2026). Generated by scripts/food-seed/india-dishes.ts (revision); do not edit by hand.',
    '-- Our own Sovafit estimates; no IFCT, INDB or NIN data. Add-only: logged meals keep their old version ids (food_versions are immutable);',
    `-- each changed dish gets a NEW version and foods.current_version_id moves to it. ${changed.length} dishes revised, ${added.length} added.`,
    '--   * paneer row: about 20 g protein / 25 g fat per 100 g (Indian brand label) instead of 26 g, so all 12 paneer dishes change; palak and matar paneer use less paneer per batch',
    '--   * Kadhi is renamed "Kadhi (no pakora)" and "Punjabi kadhi pakora" is added; Pav bhaji is renamed "(bhaji only)" and "Pav bhaji with 2 pav" is added',
    '--   * samosa, tandoori chicken portions fixed; plain paratha fat (about 2 tsp each); naan, butter naan and garlic naan baked weights fixed',
    '-- Deploys with the database; nothing in the web or phone code has to ship first (the credit list in packages/shared changes with it, harmless either way).',
    '',
    'insert into public.foods (id, kind, source_id, name, brand, regions) values',
    `${added.map(foodTuple).join(',\n')}\non conflict do nothing;`,
    '',
    'insert into public.food_versions (id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings, license)',
    `select v.id::uuid, v.food_id::uuid, v.name, v.brand, v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.sugar_g, v.sat_fat_g, v.sodium_mg, v.servings, 'sovafit' from (values\n${vers}\n) as v(id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings)`,
    'on conflict do nothing;',
    '',
    '-- Move each dish to its new version, but only if it still points at the v1 version (or has none yet): a later hand fix is never overwritten.',
    `update public.foods f set current_version_id = l.ver, name = l.name from (values\n${link}\n) as l(food, ver, name, old_ver) where f.id = l.food and (f.current_version_id is null or f.current_version_id = l.old_ver);`,
    '',
    'insert into public.food_aliases (food_id, alias, lang) values',
    `${added.flatMap(aliasTuples).join(',\n')}\non conflict do nothing;`,
    '',
  ].join('\n');
}

// --- Regional variants (15 Dec 2026) ----------------------------------------------------------------------------
// Dishes the audit found missing (south, east, west, north, plates, rolls, biryani styles). All new: first versions only, so nothing
// existing is touched. Same ids as a v1 insert would give (generation 1), so a later regeneration cannot create duplicates.

export const VARIANTS_1_NEW: readonly string[] = [
  'malabar-parotta', 'appam', 'puttu', 'idiyappam', 'avial', 'pesarattu', 'chettinad-chicken', 'tamarind-kuzhambu', 'luchi', 'shukto', 'dalma',
  'mishti-doi', 'sandesh', 'litti-chokha', 'thukpa', 'dabeli', 'fafda', 'handvo', 'undhiyu', 'zunka', 'usal', 'chicken-vindaloo', 'xacuti',
  'dal-baati-churma', 'gatte-ki-sabzi', 'chole-bhature', 'rajma-chawal', 'dal-chawal', 'chicken-kathi-roll', 'egg-kathi-roll',
  'hyderabadi-dum-biryani', 'kolkata-biryani', 'lucknowi-biryani',
];

/** Revision 2 (16 Dec 2026): chole bhature plate fat. The variants migration is deployed, so it keeps the numbers it first shipped (frozen here); the new numbers come from dishes.csv via revision2Sql. */
export const REVISION_2_CHANGED: readonly string[] = ['chole-bhature'];
const REVISION_2_FROZEN_V1: Record<string, Partial<Computed>> = {
  'chole-bhature': { kcal: 195, protein: 6.25, carbs: 33.32, fat: 4.16, fiber: 3.11, sugar: 2.86, satFat: 0.45, sodium: 284.2 },
};
export const frozenV1 = (r: Computed): Computed => ({ ...r, ...(REVISION_2_FROZEN_V1[r.slug] ?? {}) });

export function revision2Sql(rows: Computed[]): string {
  const changed = rows.filter((r) => REVISION_2_CHANGED.includes(r.slug));
  if (changed.length !== REVISION_2_CHANGED.length) throw new Error('revision 2 list names a dish that is not in dishes.csv');
  const vers = changed.map((r) => versionTuple(r, 3)).join(',\n');
  const link = changed.map((r) => `(${sq(idOf(r).food)}::uuid, ${sq(idOf(r, 3).ver)}::uuid, ${sq(idOf(r, 1).ver)}::uuid)`).join(',\n');
  return [
    '-- Chole bhature plate fat fix (16 Dec 2026). Generated by scripts/food-seed/india-dishes.ts (revision2); do not edit by hand.',
    '-- Our own Sovafit estimate; no IFCT, INDB or NIN data. The plate (chole + 2 bhature) came out about 18 g fat; our own chole and bhatura rows give about 36 g,',
    '-- so the plate recipe uses more oil (12 g to 30 g). Add-only: logged meals keep their old version id (food_versions are immutable); the dish gets a NEW version',
    '-- and foods.current_version_id moves to it.',
    '-- Deploys with the database; nothing in the web or phone code has to ship first. Needs 20261216110000.',
    '',
    'insert into public.food_versions (id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings, license)',
    `select v.id::uuid, v.food_id::uuid, v.name, v.brand, v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.sugar_g, v.sat_fat_g, v.sodium_mg, v.servings, 'sovafit' from (values\n${vers}\n) as v(id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings)`,
    'on conflict do nothing;',
    '',
    '-- Move the dish to its new version, but only if it still points at the first version (or has none yet): a later hand fix is never overwritten.',
    `update public.foods f set current_version_id = l.ver from (values\n${link}\n) as l(food, ver, old_ver) where f.id = l.food and (f.current_version_id is null or f.current_version_id = l.old_ver);`,
    '',
  ].join('\n');
}

export function variantsSql(rows: Computed[]): string {
  const added = rows.filter((r) => VARIANTS_1_NEW.includes(r.slug));
  if (added.length !== VARIANTS_1_NEW.length) throw new Error('variants list names a dish that is not in dishes.csv');
  const link = added.map((r) => `(${sq(idOf(r).food)}::uuid, ${sq(idOf(r).ver)}::uuid)`).join(',\n');
  return [
    '-- Regional variants for the India dishes (15 Dec 2026). Generated by scripts/food-seed/india-dishes.ts (variants); do not edit by hand.',
    `-- ${added.length} new dishes the nutrition audit found missing: south (Malabar parotta, appam, puttu, idiyappam, avial, pesarattu, Chettinad chicken, kuzhambu),`,
    '-- east (luchi, shukto, dalma, mishti doi, sandesh, litti chokha, thukpa), west (dabeli, fafda, handvo, undhiyu, zunka, usal, vindaloo, xacuti),',
    '-- north (dal baati churma, gatte ki sabzi, chole bhature, rajma chawal, dal chawal, kathi rolls) and Hyderabadi, Kolkata and Lucknowi biryani.',
    '-- Our own Sovafit estimates worked out from USDA / CoFID ingredient rows with the shared recipe maths; no IFCT, INDB or NIN data.',
    '-- Add-only (insert ... on conflict do nothing); no existing dish, version or alias changes. Needs 20261214600000 and 20261215100000.',
    '-- Deploys with the database; nothing in the web or phone code has to ship first.',
    '',
    'insert into public.foods (id, kind, source_id, name, brand, regions) values',
    `${added.map(foodTuple).join(',\n')}\non conflict do nothing;`,
    '',
    'insert into public.food_versions (id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings, license)',
    `select v.id::uuid, v.food_id::uuid, v.name, v.brand, v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.sugar_g, v.sat_fat_g, v.sodium_mg, v.servings, 'sovafit' from (values\n${added.map((r) => versionTuple(frozenV1(r))).join(',\n')}\n) as v(id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings)`,
    'on conflict do nothing;',
    '',
    `update public.foods f set current_version_id = l.ver from (values\n${link}\n) as l(food, ver) where f.id = l.food and f.current_version_id is null;`,
    '',
    'insert into public.food_aliases (food_id, alias, lang) values',
    `${added.flatMap(aliasTuples).join(',\n')}\non conflict do nothing;`,
    '',
  ].join('\n');
}

export function build(dir: string): Computed[] {
  const ingredients = parseIngredients(readFileSync(join(dir, 'ingredients.csv'), 'utf8'));
  const dishes = parseDishes(readFileSync(join(dir, 'dishes.csv'), 'utf8'));
  const bad = validate(dishes, ingredients);
  if (bad.length > 0) throw new Error(`Invalid dish data:\n${bad.join('\n')}`);
  return dishes.map((d) => compute(d, ingredients));
}

function main(argv: string[]) {
  const [cmd, ...rest] = argv;
  const o: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) o[(rest[i] ?? '').replace(/^--/, '')] = rest[i + 1] ?? '';
  if ((cmd !== 'migration' && cmd !== 'revision' && cmd !== 'revision2' && cmd !== 'variants') || !o.out || !o.start) {
    console.error('usage: india-dishes.ts migration|revision|variants --out <dir> --start <migration timestamp>  (migration = frozen v1 layout, revision = audit fixes)');
    process.exit(2);
  }
  const rows = build(join(import.meta.dirname, 'india'));
  if (cmd === 'variants') {
    const f = join(o.out, `${o.start}_india_dishes_variants.sql`);
    writeFileSync(f, variantsSql(rows));
    console.log(`${f}: ${VARIANTS_1_NEW.length} added`);
    return;
  }
  if (cmd === 'revision2') {
    const f = join(o.out, `${o.start}_india_dishes_chole_bhature_fat.sql`);
    writeFileSync(f, revision2Sql(rows));
    console.log(`${f}: ${REVISION_2_CHANGED.length} revised`);
    return;
  }
  if (cmd === 'revision') {
    const f = join(o.out, `${o.start}_india_dishes_audit_fixes.sql`);
    writeFileSync(f, revisionSql(rows));
    console.log(`${f}: ${REVISION_1_CHANGED.length} revised, ${REVISION_1_NEW.length} added`);
    return;
  }
  const file = join(o.out, `${o.start}_sovafit_india_dishes.sql`);
  writeFileSync(file, migrationSql(rows));
  console.log(`${file}: ${rows.length} dishes`);
}

if (import.meta.main) main(process.argv.slice(2));
