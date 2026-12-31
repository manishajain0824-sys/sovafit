import { describe, expect, it } from 'vitest';
import { canApprove, canFix, fixFields, numbersLine, whyWaiting } from './shared-foods';

const form = (v: Record<string, string>) => {
  const f = new FormData();
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return f;
};
const GOOD = { name: ' Roti ', kcal: '297', protein: '9,8', carbs: '46', fat: '7.5' };

describe('shared foods queue', () => {
  it('says why a food waits, and what people reported', () => {
    expect(whyWaiting({ kind: 'held', reasons: ['clash', 'calories_mismatch', 'new_one'], reports: {} })).toEqual(['Calories do not match protein, carbs and fat', 'Different from the food already shared']);
    expect(whyWaiting({ kind: 'hidden', reasons: [], reports: { rude_spam: 1, numbers: 2 } })).toEqual(['The numbers are wrong (2)', 'The name is rude or spam (1)']);
  });
  it('offers only what the database accepts', () => {
    expect([canApprove(['calories_mismatch', 'clash']), canApprove(['calories_high']), canApprove(['barcode'])]).toEqual([true, false, false]);
    expect([canFix(['calories_high']), canFix(['barcode'])]).toEqual([true, false]);
  });
  it('reads the fix form', () => {
    expect(fixFields(form(GOOD))).toEqual({ ok: true, food: { name: 'Roti', kcal: 297, protein: 9.8, carbs: 46, fat: 7.5 } });
    expect(fixFields(form({ ...GOOD, name: ' ' })).ok).toBe(false);
    for (const bad of ['', '-1', 'x', '1e3']) expect(fixFields(form({ ...GOOD, fat: bad })).ok).toBe(false);
  });
  it('writes the numbers on one line', () => expect(numbersLine({ kcal: 420, protein: 10, carbs: 60.04, fat: 15 })).toBe('420 kcal · protein 10 g · carbs 60 g · fat 15 g'));
});
