import { describe, expect, it } from 'vitest';
import { TACO_CREDIT, foodSourceLine, nameMatchScore, rankSearchResults, titleCaseIfShouting } from '../../src';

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
  it('diet coke: a generic exact name first, then other generics, then the branded exact', () => {
    expect(rb('diet coke', [b('Diet Coke', true), b('Beverages, cola, diet coke'), b('Diet Coke')])).toEqual(['Diet Coke', 'Beverages, cola, diet coke', 'Diet Coke']);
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
