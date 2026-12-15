import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FOOD_SPELLING_ALIASES, foodNorm } from '../../src';

// foodNorm has a SQL twin, private.food_norm (20261213300000_regional_food_db.sql). Both run the same fixture list, which lives in
// the pgTAP test supabase/tests/food_norm.test.sql (SQL side); this test reads it from there (TypeScript side), so one list
// proves both give the same output. The SQL alias map must also equal FOOD_SPELLING_ALIASES.
const PGTAP = fileURLToPath(new URL('../../../../supabase/tests/food_norm.test.sql', import.meta.url));
const MIGRATION = fileURLToPath(new URL('../../../../supabase/migrations/20261213300000_regional_food_db.sql', import.meta.url));

function fixture(): [string, string][] {
  const m = /\$fixture\$(\[[\s\S]*?\])\$fixture\$/.exec(readFileSync(PGTAP, 'utf8'));
  if (!m) throw new Error('fixture not found in food_norm.test.sql');
  return JSON.parse(m[1]!) as [string, string][];
}

function sqlAliases(): Record<string, string> {
  const m = /'(\{"[^']*\})'::jsonb/.exec(readFileSync(MIGRATION, 'utf8'));
  if (!m) throw new Error('alias map not found in the migration');
  return JSON.parse(m[1]!) as Record<string, string>;
}

describe('foodNorm and SQL private.food_norm share one fixture', () => {
  const pairs = fixture();

  it('has Turkish, Portuguese, Indian and Devanagari cases', () => {
    const inputs = pairs.map(([i]) => i).join(' ');
    for (const ch of ['ı', 'İ', 'ş', 'ğ', 'ã', 'ç', 'é', 'आ']) expect(inputs).toContain(ch);
    expect(pairs.length).toBeGreaterThan(50);
  });

  it.each(pairs)('%j -> %j', (input, expected) => {
    expect(foodNorm(input)).toBe(expected);
  });

  it('covers every spelling alias', () => {
    const inputs = new Set(pairs.flatMap(([i]) => i.toLowerCase().split(/[^a-z]+/)));
    for (const key of Object.keys(FOOD_SPELLING_ALIASES)) expect(inputs, key).toContain(key);
  });

  it('uses the same alias map as the SQL function', () => {
    expect(sqlAliases()).toEqual({ ...FOOD_SPELLING_ALIASES });
  });
});
