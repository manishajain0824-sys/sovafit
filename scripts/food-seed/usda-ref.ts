import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { certainZeros, partsOfZero } from '../../packages/shared/src/nutrition/certain-zeros.ts';

// USDA FoodData Central (public domain, CC0) -> Sovafit reference foods (foods.kind 'ref', source_id 'usda:<fdcId>',
// food_versions.license 'usda_cc0'). Plan: sovafit-ops/plans/nutrition/regional-food-scope.md ("Data pipeline").
//
//   1. csv        node scripts/food-seed/usda-ref.ts csv --sr <dir> --foundation <dir> --survey <dir> --out foods.csv
//                 Reads the unzipped FDC CSV folders (SR Legacy, Foundation, Survey/FNDDS). Branded is never read.
//                 Writes a reviewable CSV (edit or delete rows by hand) and prints counts.
//   2. migration  node scripts/food-seed/usda-ref.ts migration --csv foods.csv --out <dir> --start 20261213910000 [--chunk 1500]
//                 Turns the reviewed CSV into SQL migration files (foods, versions, aliases), deterministic ids, re-runnable.
//
// The source data and the CSV stay OUTSIDE the repo until the owner approves. Node runs this file directly (type stripping):
// node: imports and import-free shared files only, erasable syntax only.

export type Dataset = 'foundation' | 'sr' | 'survey';
const PRIORITY: Record<Dataset, number> = { foundation: 0, sr: 1, survey: 2 };

export type Serving = { label: string; grams: number };
// English only: Hindi/Hinglish names need a native reviewer and come with the Sovafit India dishes.
export type Alias = { lang: 'en'; alias: string };
export type Row = {
  fdcId: string;
  dataset: Dataset;
  name: string;
  category: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Null: USDA does not give it. Never 0 for that. */
  fiber: number | null;
  sugar: number | null;
  satFat: number | null;
  sodium: number | null;
  servings: Serving[];
  aliases: Alias[];
};

// --- CSV --------------------------------------------------------------------------------------------------------

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Null is an empty cell. */
export function csvEscape(v: string | number | null): string {
  const s = v === null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One CSV line keyed by header; the FDC columns we read are always present (empty string when blank). */
export type Rec = {
  [k: string]: string | undefined;
  fdc_id: string; data_type: string; description: string; food_category_id: string; id: string; name: string; nutrient_nbr: string;
  nutrient_id: string; amount: string; seq_num: string; measure_unit_id: string; portion_description: string; modifier: string;
  gram_weight: string; wweia_category_number: string; wweia_food_category: string; wweia_food_category_description: string;
};

/** A CSV file as objects keyed by header. */
function table(dir: string, file: string): Rec[] {
  const path = join(dir, file);
  if (!existsSync(path)) return [];
  const [head = [], ...rest] = parseCsv(readFileSync(path, 'utf8'));
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])) as Rec);
}

// --- Nutrients and servings -------------------------------------------------------------------------------------

const ENERGY = [1008, 2047, 2048]; // 1008 kcal; Foundation foods may only carry the Atwater ids
const N = { protein: 1003, fat: 1004, carbs: 1005, fiber: 1079, sugar: 2000, sugarAlt: 1063, satFat: 1258, sodium: 1093 };
const NEEDED = new Set([...ENERGY, ...Object.values(N)]);

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** Same limits as food_versions: kcal 0-1000, macros 0-100 g, sodium 0-40000 mg. Null = unusable. */
export function nutrients(a: Map<number, number>) {
  const kcal = ENERGY.map((id) => a.get(id)).find((v) => v !== undefined);
  const protein = a.get(N.protein);
  const fat = a.get(N.fat);
  const carbs = a.get(N.carbs);
  if (kcal === undefined || protein === undefined || fat === undefined || carbs === undefined) return null;
  const within = (v: number, hi: number) => Math.min(Math.max(v, 0), hi);
  const known = (v: number | undefined, hi: number, d: number) => (v === undefined ? null : round(within(v, hi), d));
  // Fiber, sugar and saturated fat are 0 when USDA gives the carbs or fat as exactly 0 (the numbers here are still USDA's own).
  const parts = partsOfZero({ carbs, fat });
  const part = (k: 'fiber' | 'sugar' | 'satFat', v: number | undefined) => v ?? (parts.includes(k) ? 0 : undefined);
  // "Carbohydrate, by difference" can be slightly negative for raw meats (-0.48): the table wants 0 or more.
  if (kcal < 0 || kcal > 1000 || protein > 100 || fat > 100 || carbs > 100) return null;
  return {
    kcal: round(kcal, 1),
    protein: round(within(protein, 100), 2),
    carbs: round(within(carbs, 100), 2),
    fat: round(within(fat, 100), 2),
    fiber: known(part('fiber', a.get(N.fiber)), 100, 2),
    sugar: known(part('sugar', a.get(N.sugar) ?? a.get(N.sugarAlt)), 100, 2),
    satFat: known(part('satFat', a.get(N.satFat)), 100, 2),
    sodium: known(a.get(N.sodium), 40000, 1),
  };
}

const MAX_SERVINGS = 6;
const MAX_LABEL = 40;

/** Household servings from food_portion rows: "1 cup, chopped" = 140 g. Total grams for the label (amount included). */
export function servingsOf(portions: Pick<Rec, 'seq_num' | 'amount' | 'measure_unit_id' | 'portion_description' | 'modifier' | 'gram_weight'>[], units: Map<string, string>): Serving[] {
  const out: Serving[] = [];
  const sorted = [...portions].sort((x, y) => Number(x.seq_num || 99) - Number(y.seq_num || 99));
  for (const p of sorted) {
    const grams = Number(p.gram_weight);
    if (!Number.isFinite(grams) || grams <= 0 || grams > 5000) continue;
    const amount = Number(p.amount);
    const unit = units.get(p.measure_unit_id) ?? '';
    const words = (s: string) => s.trim().replace(/\s+/g, ' ');
    // FNDDS: portion_description is complete ("1 cup"); modifier is a numeric code. SR/Foundation: amount + modifier or unit.
    const modifier = /^\d+$/.test(p.modifier) ? '' : p.modifier;
    const desc = words(p.portion_description) || words(modifier) || (unit && unit !== 'undetermined' ? unit : '');
    if (!desc || /quantity not specified|^n\/a$/i.test(desc)) continue;
    const hasAmount = /^[\d./\s-]+\s*\S/.test(desc) && /^\d/.test(desc);
    const label = (hasAmount || !Number.isFinite(amount) || amount <= 0 ? desc : `${round(amount, 2)} ${desc}`).slice(0, MAX_LABEL).trim();
    if (!label || out.some((s) => s.label.toLowerCase() === label.toLowerCase())) continue;
    out.push({ label, grams: round(grams, 2) });
    if (out.length >= MAX_SERVINGS) break;
  }
  return out;
}

// --- Selecting generic foods ------------------------------------------------------------------------------------

// SR Legacy mixes in fast-food chains, restaurant dishes and brand products; baby and Alaska Native foods are noise for search.
const SKIP_CATEGORIES = new Set(['Fast Foods', 'Restaurant Foods', 'Baby Foods', 'American Indian/Alaska Native Foods']);
const ALLOWED_CAPS = new Set(['USDA', 'NFS', 'USDC', 'NS', 'AS', 'RTE', 'RTD', 'TV', 'BBQ', 'FAT', 'ADD', 'PAN']);

/** SR Legacy writes brands in capitals (KELLOGG, GENERAL MILLS); a name with such a word is a product, not a generic food. */
export function looksBranded(name: string): boolean {
  return (name.match(/\b[A-Z][A-Z'&.-]{2,}\b/g) ?? []).some((w) => !ALLOWED_CAPS.has(w.replace(/[^A-Z]/g, '')));
}

export const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function aliasesFor(name: string): Alias[] {
  const out: Alias[] = [];
  const seen = new Set([nameKey(name)]);
  const add = (alias: string, lang: Alias['lang']) => {
    const k = nameKey(alias);
    if (k && !seen.has(k) && alias.length <= 80 && out.length < 12) {
      seen.add(k);
      out.push({ lang, alias });
    }
  };
  // "Lentils, raw" -> "raw lentils"
  const parts = name.split(',').map((s) => s.trim());
  if (parts.length === 2 && /^[A-Za-z-]{2,12}$/.test(parts[1] ?? '') && !/[()]/.test(name)) add(`${parts[1] ?? ''} ${parts[0] ?? ''}`.toLowerCase(), 'en');
  return out;
}

// --- Build ------------------------------------------------------------------------------------------------------

export type Stats = Record<string, number>;

function loadDataset(dir: string, dataset: Dataset, dataType: string, stats: Stats): Row[] {
  const categories = new Map(table(dir, 'food_category.csv').map((c) => [c.id, c.description]));
  const units = new Map(table(dir, 'measure_unit.csv').map((u) => [u.id, u.name]));
  const foods = table(dir, 'food.csv').filter((f) => f.data_type === dataType);
  stats[`${dataset}_foods_in_source`] = foods.length;
  const ids = new Set(foods.map((f) => f.fdc_id));

  // Survey foods carry their WWEIA category on survey_fndds_food, not food_category_id.
  const wweia = new Map(table(dir, 'wweia_food_category.csv').map((c) => [c.wweia_food_category ?? c.wweia_food_category_code, c.wweia_food_category_description]));
  const surveyCat = new Map(table(dir, 'survey_fndds_food.csv').map((s) => [s.fdc_id, wweia.get(s.wweia_category_number) ?? '']));

  // FNDDS food_nutrient.nutrient_id holds the old nutrient number (208, 203 ...), not the FDC id (1008, 1003 ...).
  const idOfNbr = new Map(table(dir, 'nutrient.csv').map((x) => [Number(x.nutrient_nbr), Number(x.id)]));
  const idOf = (raw: number) => (dataset === 'survey' ? (idOfNbr.get(raw) ?? raw) : raw);
  const amounts = new Map<string, Map<number, number>>();
  const [nh = [], ...nrows] = parseCsv(readFileSync(join(dir, 'food_nutrient.csv'), 'utf8'));
  const iF = nh.indexOf('fdc_id'), iN = nh.indexOf('nutrient_id'), iA = nh.indexOf('amount');
  for (const r of nrows) {
    const nid = idOf(Number(r[iN]));
    const fdc = r[iF] ?? '';
    if (!NEEDED.has(nid) || !ids.has(fdc) || r[iA] === '') continue;
    let m = amounts.get(fdc);
    if (!m) amounts.set(fdc, (m = new Map<number, number>()));
    m.set(nid, Number(r[iA]));
  }
  const portions = new Map<string, Rec[]>();
  for (const p of table(dir, 'food_portion.csv')) {
    if (!ids.has(p.fdc_id)) continue;
    const l = portions.get(p.fdc_id);
    if (l) l.push(p);
    else portions.set(p.fdc_id, [p]);
  }

  const rows: Row[] = [];
  for (const f of foods) {
    const category = dataset === 'survey' ? (surveyCat.get(f.fdc_id) ?? '') : (categories.get(f.food_category_id) ?? '');
    const name = f.description.trim().replace(/\s+/g, ' ');
    if (SKIP_CATEGORIES.has(category)) { stats[`${dataset}_skipped_category`] = (stats[`${dataset}_skipped_category`] ?? 0) + 1; continue; }
    if (dataset === 'sr' && looksBranded(name)) { stats.sr_skipped_branded = (stats.sr_skipped_branded ?? 0) + 1; continue; }
    if (name.length > 120) { stats[`${dataset}_skipped_long_name`] = (stats[`${dataset}_skipped_long_name`] ?? 0) + 1; continue; }
    const n = nutrients(amounts.get(f.fdc_id) ?? new Map<number, number>());
    if (!n) { stats[`${dataset}_skipped_no_nutrients`] = (stats[`${dataset}_skipped_no_nutrients`] ?? 0) + 1; continue; }
    // A number USDA leaves out is 0 only where the kind of food makes that certain. Survey foods have no gaps.
    if (dataset !== 'survey') for (const k of certainZeros({ category, name, carbs: n.carbs })) n[k] ??= 0;
    rows.push({ fdcId: f.fdc_id, dataset, name, category, ...n, servings: servingsOf(portions.get(f.fdc_id) ?? [], units), aliases: aliasesFor(name) });
  }
  return rows;
}

/** Foundation, then SR Legacy, then Survey; the first row of a name wins. */
export function dedupe(all: Row[], stats: Stats): Row[] {
  const sorted = [...all].sort((a, b) => PRIORITY[a.dataset] - PRIORITY[b.dataset] || Number(a.fdcId) - Number(b.fdcId));
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const r of sorted) {
    const k = nameKey(r.name);
    if (seen.has(k)) { stats[`${r.dataset}_dropped_duplicate_name`] = (stats[`${r.dataset}_dropped_duplicate_name`] ?? 0) + 1; continue; }
    seen.add(k);
    out.push(r);
  }
  return out;
}

export const CSV_HEADER = ['source_id', 'dataset', 'name', 'category', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg', 'servings', 'aliases'];

export function toCsv(rows: Row[]): string {
  const lines = rows.map((r) => [
    `usda:${r.fdcId}`, r.dataset, r.name, r.category, r.kcal, r.protein, r.carbs, r.fat, r.fiber, r.sugar, r.satFat, r.sodium,
    JSON.stringify(r.servings), r.aliases.map((a) => `${a.lang}:${a.alias}`).join('|'),
  ].map(csvEscape).join(','));
  return [CSV_HEADER.join(','), ...lines].join('\n') + '\n';
}

const cell = (s: string | undefined) => (s === undefined || s === '' ? null : Number(s));

export function fromCsv(text: string): Row[] {
  const [head = [], ...rest] = parseCsv(text);
  if (head.join(',') !== CSV_HEADER.join(',')) throw new Error('Unexpected CSV header');
  return rest.map((line) => {
    const c = Array.from({ length: CSV_HEADER.length }, (_, i) => line[i] ?? '');
    const [id = '', ds = '', name = '', category = '', , , , , , , , , servings = '[]', aliases = ''] = c;
    return { id, ds, name, category, servings, aliases, c };
  }).map(({ id, ds, name, category, servings, aliases, c }) => ({
    fdcId: id.replace(/^usda:/, ''), dataset: ds as Dataset, name, category,
    kcal: Number(c[4]), protein: Number(c[5]), carbs: Number(c[6]), fat: Number(c[7]), fiber: cell(c[8]), sugar: cell(c[9]),
    satFat: cell(c[10]), sodium: cell(c[11]), servings: JSON.parse(servings) as Serving[],
    aliases: aliases === '' ? [] : aliases.split('|').map((a) => ({ lang: a.slice(0, a.indexOf(':')) as Alias['lang'], alias: a.slice(a.indexOf(':') + 1) })),
  }));
}

// --- Migration --------------------------------------------------------------------------------------------------

const sq = (s: string) => `'${s.replace(/'/g, "''")}'`;

// The cast matters when a whole file has no value for a column: a bare null would make it text.
const sqlNum = (n: number | null) => (n === null ? 'null::numeric' : String(n));

/** Stable uuid from a text key, so a re-run produces the same ids. */
export function uuidOf(key: string): string {
  const h = createHash('sha256').update(key).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** One migration's SQL for a slice of rows: foods, then versions, then the current-version link, then aliases. */
export function migrationSql(rows: Row[], label: string, fetchedAt: string): string {
  const q = (r: Row) => ({ food: uuidOf(`food:usda:${r.fdcId}`), ver: uuidOf(`ver:usda:${r.fdcId}`) });
  const foods = rows.map((r) => `(${sq(q(r).food)}, 'ref', ${sq(`usda:${r.fdcId}`)}, ${sq(r.name)})`).join(',\n');
  const vers = rows.map((r) => `(${sq(q(r).ver)}, ${sq(q(r).food)}, ${sq(r.name)}, ${r.kcal}, ${r.protein}, ${r.carbs}, ${r.fat}, ${sqlNum(r.fiber)}, ${sqlNum(r.sugar)}, ${sqlNum(r.satFat)}, ${sqlNum(r.sodium)}, ${sq(JSON.stringify(r.servings))}::jsonb)`).join(',\n');
  const link = rows.map((r) => `(${sq(q(r).food)}::uuid, ${sq(q(r).ver)}::uuid)`).join(',\n');
  const aliases = rows.flatMap((r) => r.aliases.map((a) => `(${sq(q(r).food)}, ${sq(a.alias)}, ${sq(a.lang)})`));
  return [
    `-- ${label}: USDA FoodData Central reference foods (public domain, CC0). Generated by scripts/food-seed/usda-ref.ts from a reviewed CSV; do not edit by hand.`,
    `-- ${rows.length} foods, ${aliases.length} aliases. Data only; the schema is in the regional food migration.`,
    '',
    'insert into public.foods (id, kind, source_id, name) values',
    `${foods}\non conflict do nothing;`,
    '',
    'insert into public.food_versions (id, food_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings, source_fetched_at, license)',
    `select v.id::uuid, v.food_id::uuid, v.name, v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.sugar_g, v.sat_fat_g, v.sodium_mg, v.servings, ${sq(fetchedAt)}::timestamptz, 'usda_cc0' from (values\n${vers}\n) as v(id, food_id, name, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, servings)`,
    'on conflict do nothing;',
    '',
    `update public.foods f set current_version_id = l.ver from (values\n${link}\n) as l(food, ver) where f.id = l.food and f.current_version_id is null;`,
    ...(aliases.length ? ['', 'insert into public.food_aliases (food_id, alias, lang) values', `${aliases.join(',\n')}\non conflict do nothing;`] : []),
    '',
  ].join('\n');
}

// --- CLI --------------------------------------------------------------------------------------------------------

function args(argv: string[]): Record<string, string> {
  const o: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) o[(argv[i] ?? '').replace(/^--/, '')] = argv[i + 1] ?? '';
  return o;
}

function fail(k: string): never {
  throw new Error(`Missing --${k}`);
}

function main(argv: string[]) {
  const [cmd, ...rest] = argv;
  const o = args(rest);
  const need = (k: string) => o[k] ?? fail(k);
  if (cmd === 'csv') {
    const stats: Stats = {};
    const all = [
      ...loadDataset(need('foundation'), 'foundation', 'foundation_food', stats),
      ...loadDataset(need('sr'), 'sr', 'sr_legacy_food', stats),
      ...loadDataset(need('survey'), 'survey', 'survey_fndds_food', stats),
    ];
    const rows = dedupe(all, stats);
    writeFileSync(need('out'), toCsv(rows));
    stats.rows_written = rows.length;
    console.log(JSON.stringify(stats, null, 2));
  } else if (cmd === 'migration') {
    const rows = fromCsv(readFileSync(need('csv'), 'utf8'));
    const chunk = Number(o.chunk ?? 1500);
    mkdirSync(need('out'), { recursive: true });
    const start = BigInt(need('start'));
    const fetchedAt = o.fetched ?? new Date().toISOString().slice(0, 10);
    for (let i = 0, n = 0; i < rows.length; i += chunk, n++) {
      const ts = start + BigInt(n) * 100n;
      const file = join(need('out'), `${ts}_usda_ref_foods_${String(n + 1).padStart(2, '0')}.sql`);
      writeFileSync(file, migrationSql(rows.slice(i, i + chunk), `USDA part ${n + 1}`, fetchedAt));
      console.log(file);
    }
  } else {
    console.error('usage: usda-ref.ts csv|migration ...');
    process.exit(2);
  }
}

if (import.meta.main) main(process.argv.slice(2));
