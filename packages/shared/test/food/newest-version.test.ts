import { describe, expect, it } from 'vitest';
import { versionToLog, type StoredVersion } from '../../src/food/newest-version';

const v = (id: string, over: Partial<StoredVersion> = {}): StoredVersion => ({ id, kcal: 231.1, protein_g: 6.25, carbs_g: 33.32, fat_g: 8.25, servings: [{ label: '1 cup', grams: 240 }, { label: 'slice', grams: 30 }], ...over });
const old = v('old');

describe('versionToLog (which version Recent & frequent and Meals you logged add)', () => {
  it('takes the newest when calories, macros and the serving are the same', () => {
    expect(versionToLog(old, v('new'), '1 cup')).toBe('new');
    expect(versionToLog(old, v('new', { kcal: '231.10' }), ' 1 CUP ')).toBe('new');
  });
  it.each(['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const)('keeps the logged one when %s differs, even by less than rounding shows', (k) => {
    expect(versionToLog(old, v('new', { [k]: Number(old[k]) + 0.01 }), '1 cup')).toBe('old');
  });
  it('keeps the logged one when the serving is gone, renamed or weighs something else', () => {
    expect(versionToLog(old, v('new', { servings: [] }), '1 cup')).toBe('old');
    expect(versionToLog(old, v('new', { servings: [{ label: '1 Cup', grams: 240 }] }), '1 cup')).toBe('old');
    expect(versionToLog(old, v('new', { servings: [{ label: '1 cup', grams: 240.01 }] }), '1 cup')).toBe('old');
  });
  it('looks only at the serving used, not the others', () => {
    expect(versionToLog(old, v('new', { servings: [{ label: '1 cup', grams: 240 }] }), '1 cup')).toBe('new');
  });
  it('takes the newest for grams and a saved serving, unless the newest has its own serving with that name', () => {
    expect(versionToLog(old, v('new'), 'g')).toBe('new');
    expect(versionToLog(old, v('new', { servings: null }), 'Packet (34 g)')).toBe('new');
    expect(versionToLog(old, v('new', { servings: [{ label: '100 g', grams: 90 }] }), '100 g')).toBe('old');
  });
  it('keeps the logged one when there is no newest version or a number is missing', () => {
    expect(versionToLog(old, null, '1 cup')).toBe('old');
    expect(versionToLog(v('old', { fat_g: null }), v('new', { fat_g: null }), '1 cup')).toBe('old');
    expect(versionToLog(old, old, '1 cup')).toBe('old');
  });
});
