import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTerms } from './warm-food-search';

describe('warm-food-search', () => {
  it('skips comments and blanks, normalizes and de-duplicates', () => {
    expect(parseTerms('# hi\n\n  Diet   Coke \nrice\r\nRICE\nx\n')).toEqual(['diet coke', 'rice']);
  });
  it('the seed list is 150+ valid unique terms and covers the staples', () => {
    const text = readFileSync(new URL('../supabase/seed/popular-food-searches.txt', import.meta.url), 'utf8');
    const terms = parseTerms(text);
    expect(terms.length).toBeGreaterThanOrEqual(150);
    for (const t of ['roti', 'dal', 'paneer', 'rice', 'idli', 'dosa', 'chai', 'samosa', 'biryani', 'diet coke']) expect(terms).toContain(t);
  });
});
