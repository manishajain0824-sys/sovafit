import { describe, expect, it } from 'vitest';
import { extraErrorPlan } from './weekly-plan-card';

const x = (protein: string, carbs: string, fat: string) => ({ protein, carbs, fat });

describe('which field an Extra error marks (look 6, M6)', () => {
  it('over 300 g: that field only', () => {
    const r = extraErrorPlan(['0 to 300 g'], x('301', '50', '10'));
    expect([...r.fields]).toEqual(['protein']);
    expect(r.inside).toEqual([0]);
  });
  it('over 300 g in two fields: both', () => {
    expect([...extraErrorPlan(['0 to 300 g'], x('400', '50', '999')).fields].sort()).toEqual(['fat', 'protein']);
  });
  it('"below 0 g of X": each X named', () => {
    expect([...extraErrorPlan(['A day would go below 0 g of fat.'], x('300', '300', '10')).fields]).toEqual(['fat']);
    expect([...extraErrorPlan(['A day would go below 0 g of protein and carbs.'], x('1', '1', '300')).fields].sort()).toEqual(['carbs', 'protein']);
  });
  it('"below 0 g of a macro" names no field', () => {
    expect([...extraErrorPlan(['Lower days would go below 0 g of a macro.'], x('300', '300', '10')).fields]).toEqual([]);
  });
  it('"below 0 kcal": the field with the most kcal (fat counts 9 a gram)', () => {
    expect([...extraErrorPlan(['Lower days would go below 0 kcal. Lower the extra.'], x('300', '300', '300')).fields]).toEqual(['fat']);
    expect([...extraErrorPlan(['Lower days would go below 0 kcal. Lower the extra.'], x('50', '300', '10')).fields]).toEqual(['carbs']);
  });
  it('all zero: no field', () => {
    expect([...extraErrorPlan(['Lower days would go below 0 kcal. Lower the extra.'], x('0', '0', '0')).fields]).toEqual([]);
    expect([...extraErrorPlan(['Add an extra or pick fewer higher days.'], x('', '', '')).fields]).toEqual([]);
  });
  it('day errors: no field and shown outside the box', () => {
    for (const m of ['Pick at least 1 higher day.', 'Choose 1 to 3 higher days.', '3 higher days is the most']) {
      const r = extraErrorPlan([m], x('300', '300', '300'));
      expect([...r.fields]).toEqual([]);
      expect(r.inside).toEqual([]);
    }
  });
});
