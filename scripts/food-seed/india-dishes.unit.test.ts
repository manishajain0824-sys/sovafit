import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COFID_DISH_SLUGS, foodNorm } from '@caltracker/shared';
import { MAX_ALIASES, RESTAURANT_BRAND, compute, migrationSql, parseDishes, parseIngredients, validate, type Dish } from './india-dishes';

const dir = join(import.meta.dirname, 'india');
const ingredients = parseIngredients(readFileSync(join(dir, 'ingredients.csv'), 'utf8'));
const dishes = parseDishes(readFileSync(join(dir, 'dishes.csv'), 'utf8'));
const computed = dishes.map((d) => compute(d, ingredients));

const base: Dish = {
  slug: 'test-dal', name: 'Test dal', restaurant: false, yieldG: 300, ingredients: [{ key: 'toor', grams: 60 }, { key: 'oil', grams: 10 }],
  servings: [{ label: '1 katori (bowl)', grams: 150 }], aliases: [{ lang: 'hi-Latn', alias: 'tadka wali dal' }, { lang: 'hi', alias: 'दाल' }],
};
const problems = (d: Partial<Dish>) => validate([{ ...base, ...d }], ingredients);

describe('India dish data (reviewed CSV)', () => {
  it('COFID_DISH_SLUGS (shared credit list) equals the dishes that use a cofid: ingredient', () => {
    const used = dishes.filter((d) => d.ingredients.some((i) => ingredients.get(i.key)?.sourceId.startsWith('cofid:'))).map((d) => d.slug);
    expect([...used].sort()).toEqual([...COFID_DISH_SLUGS].sort());
  });
  it('has about 200 dishes, some flagged as restaurant estimates', () => {
    expect(dishes.length).toBeGreaterThanOrEqual(190);
    expect(dishes.length).toBeLessThanOrEqual(230);
    expect(dishes.filter((d) => d.restaurant).length).toBeGreaterThan(20);
  });
  it('passes every validation rule (grams, macros, aliases, unique sov-in source ids)', () => {
    expect(validate(dishes, ingredients)).toEqual([]);
  });
  it('uses unique sov-in source ids', () => {
    const ids = computed.map((c) => c.sourceId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((i) => /^sov-in:[a-z0-9][a-z0-9-]{0,31}$/.test(i))).toBe(true);
  });
  it('keeps every ingredient a USDA row with a fdcId', () => {
    for (const i of ingredients.values()) expect(i.sourceId).toMatch(/^(usda:\d+|cofid:\d+-\d+|recipe:usda:\d+)$/);
  });
  it('stays within the table limits per 100 g and per food', () => {
    for (const c of computed) {
      expect(c.kcal).toBeLessThanOrEqual(1000);
      expect(c.aliases.length).toBeLessThanOrEqual(MAX_ALIASES);
      expect(JSON.stringify(c.servings).length).toBeLessThan(1500); // column check is 3000 bytes
      expect(c.sodium).toBeLessThanOrEqual(40000);
    }
  });
  it('has household servings with local units', () => {
    const labels = computed.flatMap((c) => c.servings.map((s) => s.label)).join('|');
    for (const w of ['katori', 'roti', 'glass', 'ladle', 'piece', 'idli']) expect(labels).toContain(w);
  });
  it('gives sensible per-serving values for well-known dishes', () => {
    const kcalOf = (slug: string, label: string) => {
      const c = computed.find((x) => x.slug === slug);
      const s = c?.servings.find((x) => x.label.includes(label));
      return c && s ? (c.kcal * s.grams) / 100 : NaN;
    };
    expect(kcalOf('roti', '1 roti')).toBeGreaterThan(80);
    expect(kcalOf('roti', '1 roti')).toBeLessThan(130);
    expect(kcalOf('dal-tadka', 'katori')).toBeGreaterThan(90);
    expect(kcalOf('dal-tadka', 'katori')).toBeLessThan(220);
    expect(kcalOf('idli', '1 idli')).toBeGreaterThan(40);
    expect(kcalOf('idli', '1 idli')).toBeLessThan(80);
    expect(kcalOf('samosa', '1 samosa')).toBeGreaterThan(150);
    expect(kcalOf('samosa', '1 samosa')).toBeLessThan(300);
    expect(kcalOf('steamed-rice', 'katori')).toBeGreaterThan(110);
    expect(kcalOf('steamed-rice', 'katori')).toBeLessThan(200);
  });
});

describe('validation catches bad rows', () => {
  it('accepts the clean fixture', () => expect(problems({})).toEqual([]));
  it('rejects a bad slug and a long slug', () => {
    expect(problems({ slug: 'Bad Slug' }).join()).toContain('slug');
    expect(problems({ slug: 'a'.repeat(33) }).join()).toContain('slug');
  });
  it('rejects unknown ingredients and zero grams', () => {
    expect(problems({ ingredients: [{ key: 'nope', grams: 5 }] }).join()).toContain('unknown ingredient');
    expect(problems({ ingredients: [{ key: 'toor', grams: 0 }] }).join()).toContain('grams');
  });
  it('rejects an implausible cooked weight and a serving above the batch', () => {
    expect(problems({ yieldG: 5000 }).join()).toContain('not plausible');
    expect(problems({ servings: [{ label: 'big', grams: 400 }] }).join()).toContain('batch weight');
  });
  it('rejects macros that do not fit in 100 g', () => {
    expect(problems({ yieldG: 21, ingredients: [{ key: 'toor', grams: 60 }, { key: 'oil', grams: 10 }] }).join()).toContain('macros');
  });
  it('rejects too many aliases, wrong script, and names repeated after normalising', () => {
    const many = Array.from({ length: MAX_ALIASES + 1 }, (_, i) => ({ lang: 'en' as const, alias: `name ${String.fromCharCode(97 + i)}` }));
    expect(problems({ aliases: [...base.aliases, ...many] }).join()).toContain('aliases');
    expect(problems({ aliases: [{ lang: 'hi', alias: 'dal' }, { lang: 'hi-Latn', alias: 'x dal' }] }).join()).toContain('wrong script');
    expect(problems({ aliases: [...base.aliases, { lang: 'hi-Latn', alias: 'daal test' }, { lang: 'en', alias: 'Test Dal' }] }).join()).toContain('repeats');
  });
  it('rejects duplicate slugs and aliases shared by two dishes', () => {
    expect(validate([base, base], ingredients).join()).toContain('duplicate slug');
    const other = { ...base, slug: 'other', name: 'Other dal' };
    expect(validate([base, other], ingredients).join()).toContain('also used by');
  });
});

describe('search spellings (foodNorm)', () => {
  // A query finds a dish when every query word starts a word of the dish name or one alias, as search_ref_foods does.
  const words = (s: string) => foodNorm(s).split(' ');
  const finds = (q: string, slug: string) => {
    const c = computed.find((x) => x.slug === slug);
    if (!c) return false;
    const qs = words(q);
    return [c.name, ...c.aliases.map((a) => a.alias)].some((t) => qs.every((w) => words(t).some((tw) => tw.startsWith(w))));
  };
  it.each([
    ['aloo gobi', 'aloo-gobi'], ['alu gobi', 'aloo-gobi'], ['aaloo gobhi', 'aloo-gobi'], ['dal tadka', 'dal-tadka'], ['daal tadka', 'dal-tadka'],
    ['dhal tadka', 'dal-tadka'], ['dahl fry', 'dal-fry'], ['paneer butter masala', 'paneer-butter-masala'], ['panir makhani', 'paneer-butter-masala'],
    ['chapati', 'roti'], ['phulka', 'roti'], ['biriyani chicken', 'chicken-biryani'], ['idly', 'idli'], ['dosai', 'plain-dosa'], ['chhole', 'chole'],
    ['rajmah', 'rajma'], ['sabji', 'lauki-sabzi'], ['parantha', 'paratha'], ['khichri', 'khichdi'], ['chai', 'masala-chai'],
    ['दाल तड़का', 'dal-tadka'], ['पनीर', 'palak-paneer'], ['समोसा', 'samosa'], ['रोटी', 'roti'], ['खिचड़ी', 'khichdi'], ['इडली', 'idli'],
    ['golgappa', 'pani-puri'], ['kheema', 'keema-matar'], ['lassi', 'sweet-lassi'], ['bhindi', 'bhindi-masala'], ['chaas', 'chaas'],
  ])('"%s" finds %s', (q, slug) => expect(finds(q, slug)).toBe(true));
});

describe('migration SQL', () => {
  const sql = migrationSql(computed);
  it('is add-only data: inserts plus one update of the current-version link, never a delete or schema change', () => {
    expect(sql).not.toMatch(/\b(drop|delete|truncate|alter|create)\b\s/i);
    expect(sql.match(/^insert into public\.foods /gm)?.length).toBe(1);
    expect(sql).toContain("'sovafit'");
    expect(sql).toContain("'{IN}'");
    expect(sql.match(/on conflict do nothing;/g)?.length).toBe(3);
  });
  it('flags restaurant dishes with the Restaurant estimate brand only', () => {
    const n = computed.filter((c) => c.restaurant).length;
    expect(sql.split(`'${RESTAURANT_BRAND}'`).length - 1).toBe(n * 2);
  });
  it('equals the committed migration (regenerate after any CSV change)', () => {
    const file = join(import.meta.dirname, '../../supabase/migrations/20261214600000_sovafit_india_dishes.sql');
    expect(readFileSync(file, 'utf8')).toBe(sql);
  });
});
