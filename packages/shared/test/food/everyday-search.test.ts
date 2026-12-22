import { describe, expect, it } from 'vitest';
import { EVERYDAY_FOODS } from '../../src/food/everyday-foods';
import { searchEveryday, type EverydayGroup } from '../../src/food/everyday-search';

const names = (g: EverydayGroup | undefined) => (g ? g.entries.map((e) => e.displayName) : []);
const group = (q: string, kind: EverydayGroup['kind'], recentIds?: string[]) => {
  const r = searchEveryday(q, EVERYDAY_FOODS, recentIds);
  return r.fallbackToFullDatabase ? undefined : r.groups.find((g) => g.kind === kind);
};

describe('searchEveryday', () => {
  it('eggs: egg is Your foods when recent, the other exact word matches are Everyday', () => {
    const r = searchEveryday('eggs', EVERYDAY_FOODS, ['egg']);
    expect(r.fallbackToFullDatabase).toBe(false);
    expect(names(group('eggs', 'recent', ['egg']))).toEqual(['Egg']);
    const everyday = names(group('eggs', 'everyday', ['egg']));
    expect(everyday).toEqual(expect.arrayContaining(['Egg white', 'Egg yolk']));
    expect(everyday).not.toContain('Egg');
  });

  it('eggs without recents: Egg is under Everyday, no Your foods group', () => {
    expect(names(group('eggs', 'everyday'))).toContain('Egg');
    expect(group('eggs', 'recent')).toBeUndefined();
  });

  it('cherry tomatoes: grape tomatoes is the closest match, never under Everyday', () => {
    expect(names(group('cherry tomatoes', 'closest'))).toEqual(['Grape tomatoes, raw']);
    expect(group('cherry tomatoes', 'everyday')).toBeUndefined();
    expect(names(group('cherry tomatoes', 'similar'))).toContain('Tomatoes, raw');
  });

  it("MJ's word order 'tomatoes cherry' finds grape tomatoes", () => {
    expect(names(group('tomatoes cherry', 'closest'))).toEqual(['Grape tomatoes, raw']);
    expect(group('tomatoes cherry', 'everyday')).toBeUndefined();
  });

  it("MJ's typo 'tomatoe' finds the tomatoes, none of them as an exact word match", () => {
    expect(names(group('tomatoe', 'closest'))).toEqual(expect.arrayContaining(['Grape tomatoes, raw', 'Tomatoes, raw']));
    expect(group('tomatoe', 'everyday')).toBeUndefined();
  });

  it('cold brew maps to coffee, black as the closest match', () => {
    expect(names(group('cold brew', 'closest'))).toEqual(['Coffee, brewed']);
    expect(group('cold brew', 'everyday')).toBeUndefined();
  });

  it('Everyday only holds entries where every typed word is a word of the name', () => {
    for (const q of ['egg white', 'mozzarella', 'coffee', 'milk', 'tomatoes', 'rice']) {
      const g = group(q, 'everyday');
      const words = q.split(' ');
      for (const e of g?.entries ?? []) {
        const hay = e.displayName.toLowerCase();
        for (const w of words) expect(hay).toContain(w.replace(/s$/, '').replace(/oe$/, 'o'));
      }
    }
  });

  it('a recent food only appears once', () => {
    const r = searchEveryday('egg', EVERYDAY_FOODS, ['egg']);
    if (r.fallbackToFullDatabase) throw new Error('expected groups');
    const all = r.groups.flatMap((g) => g.entries.map((e) => e.id));
    expect(new Set(all).size).toBe(all.length);
  });

  it('group order is recent, everyday, closest, similar', () => {
    const r = searchEveryday('tomato', EVERYDAY_FOODS, ['tomatoes-raw']);
    if (r.fallbackToFullDatabase) throw new Error('expected groups');
    const order = ['recent', 'everyday', 'closest', 'similar'];
    const kinds = r.groups.map((g) => order.indexOf(g.kind));
    expect(kinds).toEqual([...kinds].sort((a, b) => a - b));
  });

  it('nothing found goes straight to the full database', () => {
    expect(searchEveryday('zzqxv', EVERYDAY_FOODS)).toEqual({ fallbackToFullDatabase: true, groups: [] });
    expect(searchEveryday('lasagne ready meal', EVERYDAY_FOODS).fallbackToFullDatabase).toBe(true);
  });

  it('an unrelated recent food is not shown for a query it does not match', () => {
    expect(searchEveryday('zzqxv', EVERYDAY_FOODS, ['egg']).fallbackToFullDatabase).toBe(true);
  });

  it('oatmeal and yogurt are not mapped onto a different food (dry oats, nonfat Greek)', () => {
    const oat = searchEveryday('oatmeal', EVERYDAY_FOODS);
    expect(oat.groups.flatMap((g) => g.entries.map((e) => e.displayName)).join(' ')).not.toMatch(/Oats, dry/);
    const yog = searchEveryday('yogurt', EVERYDAY_FOODS);
    expect(yog.groups.find((g) => g.kind === 'everyday')).toBeUndefined();
  });

  it('cold brew is only ever a closest match, never listed as an exact everyday match', () => {
    const r = searchEveryday('cold brew', EVERYDAY_FOODS);
    expect(r.groups.map((g) => g.kind)).toEqual(['closest']);
    expect(r.groups[0]?.entries.map((e) => e.displayName)).toEqual(['Coffee, brewed']);
  });

  it('the orange juice row keeps what its source row says', () => {
    const oj = EVERYDAY_FOODS.find((f) => f.sourceName.startsWith('Orange juice, chilled'));
    expect(oj?.displayName).toBe(oj?.sourceName);
  });
});
