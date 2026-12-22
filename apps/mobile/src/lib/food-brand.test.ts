import { describe, expect, it } from 'vitest';
import { tidyBrand } from './food-brand';

describe('tidyBrand', () => {
  it('title-cases all-capitals brands without capitalising after an apostrophe', () => {
    expect(tidyBrand("BETTER'N PEANUT BUTTER")).toBe("Better'n Peanut Butter");
    expect(tidyBrand("O'BRIEN")).toBe("O'brien");
  });
  it('keeps & and - separated words', () => {
    expect(tidyBrand('NUTTY & FRUITY')).toBe('Nutty & Fruity');
    expect(tidyBrand('COCA-COLA')).toBe('Coca-Cola');
  });
  it('leaves mixed-case brands alone', () => {
    expect(tidyBrand('Thomas Brothers Ham Company')).toBe('Thomas Brothers Ham Company');
    expect(tidyBrand('Barebells')).toBe('Barebells');
  });
  it('returns null for empty, blank or missing brands', () => {
    expect(tidyBrand('')).toBeNull();
    expect(tidyBrand('  ')).toBeNull();
    expect(tidyBrand(null)).toBeNull();
    expect(tidyBrand(undefined)).toBeNull();
  });
});
