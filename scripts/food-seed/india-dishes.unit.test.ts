import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COFID_DISH_SLUGS, foodNorm } from '@caltracker/shared';
import { MAX_ALIASES, REVISION_1_CHANGED, REVISION_1_NEW, RESTAURANT_BRAND, VARIANTS_1_NEW, compute, migrationSql, parseDishes, parseIngredients, frozenV1, revisionSql, revision2Sql, validate, variantsSql, versionTuple, type Dish } from './india-dishes';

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
    expect(dishes.length).toBeLessThanOrEqual(260);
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
  it('keeps every ingredient a USDA row with a fdcId, a CoFID row, a recipe row or a Sovafit estimate', () => {
    for (const i of ingredients.values()) expect(i.sourceId).toMatch(/^(usda:\d+|cofid:\d+-\d+|recipe:usda:\d+|sov:[a-z-]+)$/);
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

describe('nutrition audit fixes (14 Dec 2026)', () => {
  const get = (slug: string) => {
    const c = computed.find((x) => x.slug === slug);
    if (!c) throw new Error(`no dish ${slug}`);
    return c;
  };
  const perServing = (slug: string, label: string) => {
    const c = get(slug);
    const s = c.servings.find((x) => x.label.includes(label));
    if (!s) throw new Error(`${slug}: no serving ${label}`);
    return { kcal: (c.kcal * s.grams) / 100, protein: (c.protein * s.grams) / 100 };
  };
  it('paneer is about 20 g protein per 100 g (Indian brand label), a Sovafit estimate, not CoFID', () => {
    const p = ingredients.get('paneer');
    expect(p?.sourceId).toBe('sov:paneer-label');
    expect(p?.per100g.protein).toBe(20);
    expect(p?.per100g.fat).toBeGreaterThanOrEqual(24);
    expect(p?.per100g.fat).toBeLessThanOrEqual(26);
  });
  it('every paneer dish is below the old protein (paneer protein fell from 26 to 20) and plausible', () => {
    // Sandesh (a later variant) also uses the paneer row as its chhena stand-in; it has no older version to compare with.
    const paneerDishes = dishes.filter((d) => !VARIANTS_1_NEW.includes(d.slug) && d.ingredients.some((i) => i.key === 'paneer'));
    expect(paneerDishes.length).toBe(12);
    for (const d of paneerDishes) expect(REVISION_1_CHANGED).toContain(d.slug);
    expect(get('palak-paneer').protein).toBeLessThan(7.2);
    expect(get('palak-paneer').kcal).toBeLessThan(146);
    expect(get('matar-paneer').protein).toBeLessThan(7);
    expect(get('matar-paneer').kcal).toBeLessThan(140);
  });
  it('kadhi is renamed (no pakora) and a kadhi pakora dish is heavier', () => {
    expect(get('kadhi').name).toBe('Kadhi (no pakora)');
    expect(get('kadhi-pakora').name).toBe('Punjabi kadhi pakora');
    expect(get('kadhi-pakora').kcal).toBeGreaterThan(get('kadhi').kcal * 1.2);
    expect(get('kadhi-pakora').kcal).toBeLessThan(165);
  });
  it('pav bhaji has a bhaji-only dish and a plate with 2 pav, about double the calories', () => {
    expect(get('pav-bhaji').name).toBe('Pav bhaji (bhaji only)');
    const plate = perServing('pav-bhaji-plate', '2 pav').kcal;
    expect(plate).toBeGreaterThan(perServing('pav-bhaji', '1 plate').kcal * 1.8);
    expect(plate).toBeLessThan(750);
  });
  it('samosa has a typical 90 g, a small 60 g and a large 110 g serving', () => {
    expect(get('samosa').servings.map((s) => s.grams)).toEqual([90, 60, 110]);
  });
  it('tandoori chicken portions agree: 4 pieces = 4 x one piece', () => {
    const grams = (l: string) => get('tandoori-chicken').servings.find((s) => s.label.startsWith(l))?.grams ?? NaN;
    expect(grams('1 plate')).toBe(4 * grams('1 piece'));
    expect(grams('1 leg quarter')).toBeLessThanOrEqual(grams('1 half chicken'));
  });
  it('plain paratha has the 2 tsp fat of the published tables, and butter naan is clearly richer than naan', () => {
    expect(get('paratha').fat).toBeGreaterThan(13);
    expect(get('paratha').kcal).toBeGreaterThan(298);
    expect(get('naan').kcal).toBeGreaterThan(270);
    expect(get('butter-naan').kcal - get('naan').kcal).toBeGreaterThan(20);
    expect(get('butter-naan').fat - get('naan').fat).toBeGreaterThan(3);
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
  const v1 = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261214600000_sovafit_india_dishes.sql'), 'utf8');
  it('the frozen v1 migration still holds every dish the audit did not touch, byte for byte (nothing drifted)', () => {
    const touched = new Set([...REVISION_1_CHANGED, ...REVISION_1_NEW, ...VARIANTS_1_NEW]);
    const untouched = computed.filter((c) => !touched.has(c.slug));
    expect(untouched.length).toBeGreaterThan(180);
    for (const c of untouched) expect(v1, c.slug).toContain(versionTuple(c));
  });
  it('v1 holds the old version of every revised dish (the revision only adds versions after it)', () => {
    for (const slug of REVISION_1_CHANGED) expect(v1).toContain(`'sov-in:${slug}'`);
    for (const slug of REVISION_1_NEW) expect(v1).not.toContain(`'sov-in:${slug}'`);
  });
});

describe('revision migration SQL (audit fixes)', () => {
  const rev = revisionSql(computed);
  const file = join(import.meta.dirname, '../../supabase/migrations/20261215100000_india_dishes_audit_fixes.sql');
  it('equals the committed migration (regenerate after any CSV change)', () => {
    expect(readFileSync(file, 'utf8')).toBe(rev);
  });
  it('is add-only: no delete, drop, truncate or schema change, and never updates food_versions', () => {
    expect(rev).not.toMatch(/\b(drop|delete|truncate|alter|create)\b\s/i);
    expect(rev).not.toMatch(/update\s+public\.food_versions/i);
    expect(rev.match(/^insert into public\.food_versions/gm)?.length).toBe(1);
    expect(rev).toContain('current_version_id = l.old_ver');
  });
  it('gives every changed or new dish a new version id and keeps food ids stable', () => {
    const v1 = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261214600000_sovafit_india_dishes.sql'), 'utf8');
    for (const slug of REVISION_1_CHANGED) {
      const c = computed.find((x) => x.slug === slug);
      if (!c) throw new Error(slug);
      const foodId = /^\('([0-9a-f-]{36})', 'ref', 'sov-in:/m;
      const m = v1.split('\n').find((l) => l.includes(`'sov-in:${slug}'`))?.match(foodId);
      expect(m?.[1], slug).toBeTruthy();
      expect(rev, slug).toContain(`'${m?.[1]}'`);
      expect(rev).not.toContain(versionTuple(c, 1));
      expect(rev).toContain(versionTuple(c, 2));
    }
  });
});

describe('regional variants migration SQL', () => {
  const sql = variantsSql(computed);
  const file = join(import.meta.dirname, '../../supabase/migrations/20261216110000_india_dishes_variants.sql');
  const v1 = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261214600000_sovafit_india_dishes.sql'), 'utf8');
  it('equals the committed migration (regenerate after any CSV change)', () => {
    expect(readFileSync(file, 'utf8')).toBe(sql);
  });
  it('adds about 30 dishes, all new (not in v1 or the audit fixes)', () => {
    expect(VARIANTS_1_NEW.length).toBeGreaterThanOrEqual(30);
    expect(new Set(VARIANTS_1_NEW).size).toBe(VARIANTS_1_NEW.length);
    const audit = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261215100000_india_dishes_audit_fixes.sql'), 'utf8');
    for (const slug of VARIANTS_1_NEW) {
      expect(v1, slug).not.toContain(`'sov-in:${slug}'`);
      expect(audit, slug).not.toContain(`'sov-in:${slug}'`);
      expect(sql, slug).toContain(`'sov-in:${slug}'`);
    }
  });
  it('covers the dishes the audit named as missing', () => {
    for (const slug of ['malabar-parotta', 'appam', 'puttu', 'litti-chokha', 'dal-baati-churma', 'dabeli', 'gatte-ki-sabzi', 'chole-bhature', 'rajma-chawal', 'dal-chawal', 'chicken-kathi-roll', 'hyderabadi-dum-biryani', 'kolkata-biryani', 'lucknowi-biryani'])
      expect(VARIANTS_1_NEW).toContain(slug);
  });
  it('is add-only: only inserts and the first current-version link, never a delete, drop or version update', () => {
    expect(sql).not.toMatch(/\b(drop|delete|truncate|alter|create)\b\s/i);
    expect(sql).not.toMatch(/update\s+public\.food_versions/i);
    expect(sql.match(/on conflict do nothing;/g)?.length).toBe(3);
    expect(sql).toContain('f.current_version_id is null');
  });
  it('is licensed sovafit, region IN, and never mentions a copied database as a source', () => {
    expect(sql).toContain("'sovafit'");
    expect(sql).toContain("'{IN}'");
    expect(sql.split('\n').filter((l) => !l.startsWith('--')).join('\n')).not.toMatch(/ifct|indb|nin\b/i);
  });
  it('gives each variant the food and version ids of a first (generation 1) version', () => {
    for (const slug of VARIANTS_1_NEW) {
      const c = computed.find((x) => x.slug === slug);
      if (!c) throw new Error(slug);
      expect(sql, slug).toContain(versionTuple(frozenV1(c)));
    }
  });
  it('each variant has a Devanagari and a Hinglish alias and sensible servings (checked by validate)', () => {
    for (const slug of VARIANTS_1_NEW) {
      const c = computed.find((x) => x.slug === slug);
      expect(c?.aliases.some((a) => a.lang === 'hi'), slug).toBe(true);
      expect(c?.aliases.some((a) => a.lang === 'hi-Latn'), slug).toBe(true);
      expect(c?.servings.length, slug).toBeGreaterThanOrEqual(1);
    }
  });
  const words = (t: string) => foodNorm(t).split(' ');
  const finds = (q: string, slug: string) => {
    const c = computed.find((x) => x.slug === slug);
    const qs = words(q);
    return !!c && [c.name, ...c.aliases.map((a) => a.alias)].some((t) => qs.every((w) => words(t).some((tw) => tw.startsWith(w))));
  };
  it.each([['porotta', 'malabar-parotta'], ['palappam', 'appam'], ['litti choka', 'litti-chokha'], ['dal bati churma', 'dal-baati-churma'], ['kutchi dabeli', 'dabeli'], ['frankie', 'chicken-kathi-roll'], ['hyderabad biryani', 'hyderabadi-dum-biryani'], ['calcutta biryani', 'kolkata-biryani'], ['awadhi biryani', 'lucknowi-biryani'], ['chhole bhature', 'chole-bhature'], ['sondesh', 'sandesh']])('"%s" finds %s', (q, slug) => expect(finds(q, slug)).toBe(true));
});

describe('revision 2 migration SQL (chole bhature plate fat)', () => {
  const sql = revision2Sql(computed);
  const file = join(import.meta.dirname, '../../supabase/migrations/20261216300000_india_dishes_chole_bhature_fat.sql');
  it('equals the committed migration (regenerate after any CSV change)', () => {
    expect(readFileSync(file, 'utf8')).toBe(sql);
  });
  it('the plate has about 36 g fat (our own chole + 2 bhatura rows), up from about 18 g', () => {
    const c = computed.find((x) => x.slug === 'chole-bhature');
    const fatG = ((c?.fat ?? 0) * 440) / 100;
    expect(fatG).toBeGreaterThan(33);
    expect(fatG).toBeLessThan(40);
  });
  it('is add-only: a new version (generation 3), old version id kept for the link guard, never updates food_versions', () => {
    const c = computed.find((x) => x.slug === 'chole-bhature');
    if (!c) throw new Error('chole-bhature');
    expect(sql).not.toMatch(/\b(drop|delete|truncate|alter|create)\b\s/i);
    expect(sql).not.toMatch(/update\s+public\.food_versions/i);
    expect(sql).toContain(versionTuple(c, 3));
    expect(sql).toContain('current_version_id = l.old_ver');
  });
  it('the deployed variants migration still holds the first numbers (frozen)', () => {
    const variants = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261216110000_india_dishes_variants.sql'), 'utf8');
    expect(variants).toContain("'Chole bhature plate', 'Restaurant estimate', 195, 6.25, 33.32, 4.16,");
  });
});
