import { describe, expect, it } from 'vitest';
import { FOOD_ITEMS, FOOD_NOTE, FOOD_SUB } from './food-copy';

const text = [FOOD_SUB, ...FOOD_ITEMS.flatMap((i) => [i.name, i.line])].join(' ').toLowerCase();

describe('Food copy is honest to what is live', () => {
  it('says values are approximate', () => expect(FOOD_NOTE.toLowerCase()).toContain('approximate'));
  it('the note disclaims medical advice', () => expect(FOOD_NOTE.toLowerCase()).toContain('not medical advice'));
  it('covers regional dishes, search and macros', () => {
    expect(text).toContain('india');
    expect(text).toContain('search');
    expect(text).toContain('calories');
    expect(text).toContain('protein');
  });
  it('makes no barcode, medical or dietitian claims', () => {
    for (const bad of ['barcode', 'scan a', 'dietitian', 'nutritionist', 'diagnos', 'treat', 'cure', 'lose weight', 'guarantee']) {
      expect(text).not.toContain(bad);
    }
  });
});
