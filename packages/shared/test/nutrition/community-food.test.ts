import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  communityBarcodeKey,
  communityHoldReasons,
  communityNumbersClash,
  foodFromVersionRow,
  foodSourceLine,
  holdFix,
  holdReasonLine,
  holdSummary,
  isRealBarcode,
  macroCalories,
  nameHasContact,
  parseHoldReasons,
  parseShareResult,
  type CommunityNumbers,
} from '../../src/index';

const bar: CommunityNumbers = { kcal: 420, protein: 14, carbs: 48, fat: 19 };

// The same list the database test runs (between $cases$ marks), so the app's rules and the server's stay the same.
type Case = { what: string; name: string; barcode: string; n: [number, number, number, number]; shared?: [number, number, number, number]; key: string; want: string[] };
const sql = readFileSync(new URL('../../../../supabase/tests/community_foods.test.sql', import.meta.url), 'utf8');
const cases = JSON.parse(sql.split('$cases$')[1] ?? '[]') as Case[];
const numbers = ([kcal, protein, carbs, fat]: [number, number, number, number]): CommunityNumbers => ({ kcal, protein, carbs, fat });

describe('the checks, on the same cases as the database', () => {
  it('has cases', () => expect(cases.length).toBeGreaterThan(30));
  it.each(cases.map((c) => [c.what, c] as const))('%s', (_what, c) => {
    expect(communityHoldReasons(c.name, c.barcode, numbers(c.n), c.shared ? numbers(c.shared) : null)).toEqual(c.want);
    expect(communityBarcodeKey(c.barcode)).toBe(c.key);
  });
});

describe('barcodes', () => {
  it('refuses anything but 8 to 14 digits', () => {
    for (const code of ['', '1234567', '890123456789012', '8901234x67890']) {
      expect(communityBarcodeKey(code)).toBeNull();
      expect(isRealBarcode(code)).toBe(false);
    }
  });
});

describe('words', () => {
  it('adds macros up', () => expect(macroCalories(bar)).toBe(419));
  it('says why, as drawn', () => {
    expect(holdReasonLine('calories_mismatch', { ...bar, kcal: 120 })).toBe('Protein, carbs and fat add up to about 419 kcal. You typed 120.');
    expect(holdSummary(['calories_mismatch'])).toBe('The numbers do not add up, so the Sovafit team will look first. You can use it now.');
    expect(holdFix(['calories_mismatch'])).toBe('Check my numbers');
    expect(holdFix(['name_contact'])).toBe('Check the name');
    expect(holdFix(['barcode', 'reported_before'])).toBeNull();
  });
  it('has a line for every reason', () => {
    for (const r of parseHoldReasons(['reported_before', 'clash', 'name_contact', 'name_length', 'barcode', 'calories_mismatch', 'macros_over', 'calories_high'])) {
      expect(holdReasonLine(r, bar)).toMatch(/\.$/);
      expect(holdSummary([r])).toMatch(/so the Sovafit team will look first/);
    }
  });
});

describe('server answers', () => {
  it('reads reasons in order and drops unknown ones', () => expect(parseHoldReasons(['clash', 'later', 'barcode'])).toEqual(['barcode', 'clash']));
  it('reads a share result', () => {
    expect(parseShareResult({ version_id: 'v', status: 'shared' })).toEqual({ versionId: 'v', status: 'shared' });
    expect(parseShareResult({ version_id: 'v', status: 'held', reasons: ['clash'] })).toEqual({ versionId: 'v', status: 'held', reasons: ['clash'] });
    expect(parseShareResult({ version_id: 'v', status: 'odd' })).toBeNull();
    expect(parseShareResult(null)).toBeNull();
  });
});

describe('a community food', () => {
  it('is not mine to edit and names its source', () => {
    const f = foodFromVersionRow({ id: 'v', food_id: 'f', name: 'Bar', brand: null, kcal: 420, protein_g: 14, carbs_g: 48, fat_g: 19, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, micros: {}, servings: [] }, 'community');
    expect(f).toMatchObject({ source: 'community', foodId: null, snapshot: { source: 'community' } });
    expect(foodSourceLine(f.source, f.attribution)).toBe('Added by the community');
  });
  it('clash ignores label rounding', () => {
    expect(communityNumbersClash({ kcal: 3, protein: 0.1, carbs: 0.5, fat: 0 }, { kcal: 0, protein: 0, carbs: 0, fat: 0 })).toBe(false);
  });
  it('sees through tricks in a name', () => {
    expect(nameHasContact('c\u200Ball me')).toBe(true);
    expect(nameHasContact('Bar \u202Eevil')).toBe(true);
    expect(nameHasContact('９８７６５４３２１０')).toBe(true);
    expect(nameHasContact('मूंगफली बार')).toBe(false);
  });
});
