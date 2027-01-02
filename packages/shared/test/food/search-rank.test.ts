import { describe, expect, it } from 'vitest';
import { TACO_CREDIT, dropShownDuplicates, foodSourceLine, searchRowKeys, nameMatchScore, matchesEveryWord, rankSearchResults, titleCaseIfShouting } from '../../src';

type R = { name: string; local: boolean };
const r = (name: string, local = false): R => ({ name, local });
const rank = (q: string, items: R[]) => rankSearchResults(q, items, (x) => x).map((x) => x.name);

describe('rankSearchResults', () => {
  it('diet coke: drops one-word matches, exact first', () => {
    expect(rank('diet coke', [r('Roll, diet'), r('Coca-Cola, diet coke'), r('Diet Coke'), r('Diet soda')])).toEqual(['Diet Coke', 'Coca-Cola, diet coke']);
  });
  it('chicken breast: exact, prefix, then all words; one-word matches dropped', () => {
    expect(rank('chicken breast', [r('Chicken thigh'), r('Roast chicken breast, skinless'), r('Chicken breast'), r('Chicken breast, grilled'), r('Breast milk')])).toEqual([
      'Chicken breast',
      'Chicken breast, grilled',
      'Roast chicken breast, skinless',
    ]);
  });
  it('shows the best partial matches when nothing matches every word', () => {
    expect(rank('diet coke', [r('Roll, diet'), r('Cola'), r('Diet soda')])).toEqual(['Roll, diet', 'Diet soda', 'Cola']);
  });
  it('a single word keeps everything, best first', () => {
    expect(rank('dal', [r('Lentil dal'), r('Dal tadka'), r('Dal')])).toEqual(['Dal', 'Dal tadka', 'Lentil dal']);
  });
  it('accents and typos', () => {
    expect(rank('pao de queijo', [r('Pão de queijo'), r('Queijo minas')])).toEqual(['Pão de queijo']);
    expect(rank('kofte', [r('Köfte'), r('Soup')])[0]).toBe('Köfte');
    expect(rank('chiken breast', [r('Chicken breast'), r('Chicken thigh')])).toEqual(['Chicken breast']);
  });
  it('local rows stay ahead of USDA on equal scores, USDA exact still beats a local partial', () => {
    expect(rank('rice', [r('Rice', false), r('Rice', true)]).length).toBe(2);
    const out = rankSearchResults('rice', [{ name: 'Rice', local: false, id: 'u' }, { name: 'Rice', local: true, id: 'l' }], (x) => x).map((x) => x.id);
    expect(out).toEqual(['l', 'u']);
    expect(rank('rice pudding', [r('Rice pudding'), r('Rice, white', true)])).toEqual(['Rice pudding']);
  });
  const b = (name: string, branded = false) => ({ name, local: false, branded });
  const rb = (q: string, items: ReturnType<typeof b>[]) => rankSearchResults(q, items, (x) => x).map((x) => x.name);
  it('banana: generic banana foods first, a branded exact "BANANA" after them', () => {
    expect(rb('banana', [b('BANANA', true), b('Banana chips', true), b('Banana bread'), b('Banana, raw')])).toEqual(['Banana, raw', 'Banana bread', 'BANANA', 'Banana chips']);
  });
  it('diet coke: branded exact first when no generic starts with the query', () => {
    expect(rb('diet coke', [b('Coca-Cola, diet coke'), b('Diet Coke', true)])).toEqual(['Diet Coke', 'Coca-Cola, diet coke']);
  });
  it('coke zero: branded exact first when only other generics match', () => {
    expect(rb('coke zero', [b('Cola zero sugar, generic coke zero'), b('Coke Zero', true)])).toEqual(['Coke Zero', 'Cola zero sugar, generic coke zero']);
  });
  it('chicken: generic exact then shortest prefix, branded after', () => {
    expect(rb('chicken', [b('CHICKEN', true), b('Chicken, roasted, skin removed'), b('Chicken, raw'), b('Chicken')])).toEqual(['Chicken', 'Chicken, raw', 'Chicken, roasted, skin removed', 'CHICKEN']);
  });
  it('a branded-only query keeps the exact branded match first', () => {
    expect(rb('zorbo', [b('Zorbo bar', true), b('ZORBO', true)])).toEqual(['ZORBO', 'Zorbo bar']);
  });
  it('nameMatchScore tiers', () => {
    expect(nameMatchScore('dal', 'Dal')).toBe(4);
    expect(nameMatchScore('dal', 'Dal tadka')).toBe(3);
    expect(nameMatchScore('chicken breast', 'Roast chicken breast')).toBe(2);
    expect(nameMatchScore('diet coke', 'Roll, diet')).toBe(0.5);
    expect(nameMatchScore('', 'x')).toBe(0);
  });
});

describe('matchesEveryWord: every searched word is in the brand or the name', () => {
  it('counts the brand', () => {
    expect(matchesEveryWord('eggo waffles protein', 'Protein waffles', 'Eggo')).toBe(true);
    expect(matchesEveryWord('eggo waffles protein', 'Protein waffles', null)).toBe(false);
  });
  it('a plural typed for a brand still matches it', () => {
    expect(matchesEveryWord('eggos waffles', 'Waffles', 'Eggo')).toBe(true);
  });
  it('one word of two is not enough, and an empty search matches nothing', () => {
    expect(matchesEveryWord('greek yogurt', 'Yogurt, plain')).toBe(false);
    expect(matchesEveryWord('  ', 'Yogurt')).toBe(false);
  });
});

describe('two words or more: a food whose brand holds a word is a full match', () => {
  const b = (name: string, brand: string | null) => ({ name, brand, local: false, branded: brand !== null });
  const names = (q: string, items: ReturnType<typeof b>[]) => rankSearchResults(q, items, (x) => x).map((x) => x.name);
  it('is not dropped for a food with every word in its name', () => {
    expect(names('eggo protein waffles', [b('Protein waffles', 'Eggo'), b('Eggo style protein waffles', null), b('Waffles', null)]).sort()).toEqual(['Eggo style protein waffles', 'Protein waffles']);
  });
  it('one word is ranked by the name alone, as before', () => {
    expect(names('banana', [b('Chips', 'Banana Co'), b('Banana, raw', null)])).toEqual(['Banana, raw', 'Chips']);
  });
});

describe('foodSourceLine', () => {
  it('names the source, credit wins', () => {
    expect(foodSourceLine('usda', null)).toContain('USDA');
    expect(foodSourceLine('ref', TACO_CREDIT)).toBe(TACO_CREDIT);
    expect(foodSourceLine('ref', null)).toContain('Sovafit');
    expect(foodSourceLine('off', 'Data from Open Food Facts')).toBe('Data from Open Food Facts');
  });
});

describe('generic above branded, except an exact name match', () => {
  type B = { name: string; local: boolean; branded: boolean };
  const b = (name: string, branded = false, local = false): B => ({ name, local, branded });
  const rb = (q: string, items: B[]) => rankSearchResults(q, items, (x) => x).map((x) => x.name);
  it('banana: Banana, raw before a branded banana product, shortest prefix first', () => {
    expect(rb('banana', [b('BANANA - BETTER\'N PEANUT BUTTER', true), b('Banana, dehydrated, or banana powder'), b('Banana, raw'), b('Banana')])).toEqual([
      'Banana',
      'Banana, raw',
      'Banana, dehydrated, or banana powder',
      'BANANA - BETTER\'N PEANUT BUTTER',
    ]);
  });
  it('diet coke: exact names first, then the word-only generic match', () => {
    expect(rb('diet coke', [b('Diet Coke', true), b('Beverages, cola, diet coke'), b('Diet Coke')])).toEqual(['Diet Coke', 'Diet Coke', 'Beverages, cola, diet coke']);
  });
  it('chicken: generic foods starting with the query come before the branded exact name', () => {
    expect(rb('chicken', [b('Chicken', true), b('Chicken, broilers, raw'), b('Chicken breast')])).toEqual(['Chicken breast', 'Chicken, broilers, raw', 'Chicken']);
  });
});

describe('titleCaseIfShouting', () => {
  it('title-cases all capitals only', () => {
    expect(titleCaseIfShouting("BANANA - BETTER'N PEANUT BUTTER")).toBe("Banana - Better'n Peanut Butter");
    expect(titleCaseIfShouting('Banana, raw')).toBe('Banana, raw');
    expect(titleCaseIfShouting('KRAFT')).toBe('Kraft');
    expect(titleCaseIfShouting('123')).toBe('123');
  });
});

describe('diet coke: partial generic never beats the branded exact', () => {
  type B = { name: string; local: boolean; branded: boolean };
  const b = (name: string, branded = false, local = false): B => ({ name, local, branded });
  const rb = (q: string, items: B[]) => rankSearchResults(q, items, (x) => x).map((x) => x.name);
  it('Cake ... dietary (word matches only) is below branded Diet Coke rows', () => {
    expect(rb('diet coke', [b('Cake, white, dry mix, special dietary, calorie-reduced', false, true), b('Diet Coke - Coca-Cola', true), b('Diet Coke', true)])).toEqual([
      'Diet Coke',
      'Diet Coke - Coca-Cola',
      'Cake, white, dry mix, special dietary, calorie-reduced',
    ]);
  });
});

describe('dropShownDuplicates', () => {
  type Row = { ref?: { versionId: string; sourceId: string; name: string }; hit?: { fdcId: string; name: string } };
  const keys = (m: Row) => searchRowKeys({ ...(m.ref ?? {}), ...(m.hit ?? {}) }, true);
  it('a local ref usda:1105073 and the live hit 1105073 collapse, keeping the local row', () => {
    const rows: Row[] = [{ ref: { versionId: 'v1', sourceId: 'usda:1105073', name: 'Bananas, overripe, raw' } }, { hit: { fdcId: '1105073', name: 'Bananas, overripe, raw' } }, { hit: { fdcId: '2', name: 'Other' } }];
    expect(dropShownDuplicates(rows, keys)).toEqual([rows[0], rows[2]]);
  });
  it('drops rows already shown under Recent (by version or by name)', () => {
    const recent = new Set([...searchRowKeys({ versionId: 'v9', name: 'Bananas, raw' }, true), ...searchRowKeys({ versionId: 'vx', name: 'Banana, raw' }, true)]);
    const rows: Row[] = [{ ref: { versionId: 'v9', sourceId: '', name: 'Bananas, raw' } }, { ref: { versionId: 'v2', sourceId: 'taco:1', name: 'Banana, raw' } }, { hit: { fdcId: '5', name: 'Banana bread' } }];
    expect(dropShownDuplicates(rows, keys, recent)).toEqual([rows[2]]);
  });
  it('taco ids are never usda ids', () => {
    expect(searchRowKeys({ sourceId: 'taco:171077' })).toEqual([]);
  });
});
