import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTerms } from './warm-food-search';

describe('warm-food-search', () => {
  it('skips comments and blanks, normalizes and de-duplicates', () => {
    expect(parseTerms('# hi\n\n  Diet   Coke \nrice\r\nRICE\nx\n')).toEqual(['diet coke', 'rice']);
  });
  it('the seed list is about 1,000 valid unique branded terms and skips generic foods', () => {
    const text = readFileSync(new URL('../supabase/seed/popular-food-searches.txt', import.meta.url), 'utf8');
    const terms = parseTerms(text);
    expect(terms.length).toBeGreaterThanOrEqual(900);
    expect(terms.length).toBeLessThanOrEqual(1200);
    for (const t of ['diet coke', 'coke zero', 'red bull', 'oreo', 'maggi noodles']) expect(terms).toContain(t);
    for (const t of ['banana', 'rice', 'roti', 'chicken breast']) expect(terms).not.toContain(t);
  });
});
