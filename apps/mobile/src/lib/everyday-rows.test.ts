import { describe, expect, it } from 'vitest';
import { searchEveryday, type EverydayFood, type RefFood } from '@caltracker/shared';
import { everydayRecentIds, everydaySections, everydayWanted } from './everyday-rows';

const food = (over: Partial<EverydayFood> & { displayName: string }): EverydayFood => ({ id: over.displayName.toLowerCase(), sourceName: `${over.displayName} src`, servingLabel: '1 whole', aliases: [], ...over });
const ref = (name: string, servings: { label: string; grams: number }[], kcal = 100): RefFood =>
  ({ versionId: `v-${name}`, source: 'ref', attribution: null, foodId: null, snapshot: { name, brand: null, source: 'ref', per100g: { kcal, protein: 10, carbs: 0, fat: 5 } as never, servings }, regions: [], sourceId: 'x', score: 1 });

describe('everydayRecentIds', () => {
  it('matches the client recent food names to source names, ignoring case', () => {
    const list = [food({ displayName: 'Egg', sourceName: 'Eggs, whole' }), food({ displayName: 'Milk', sourceName: 'Milk, whole' })];
    expect(everydayRecentIds(['eggs, WHOLE', 'Other'], list)).toEqual(['egg']);
  });
});

describe('everydayWanted', () => {
  it('lists each source name once, at most the cap', () => {
    const a = food({ displayName: 'Apple' });
    const b = food({ displayName: 'Apple pie' });
    const r = searchEveryday('apple', [a, b]);
    expect(everydayWanted(r, 1)).toEqual(['Apple src']);
    expect(everydayWanted(r)).toEqual(['Apple src', 'Apple pie src']);
  });
});

describe('everydaySections', () => {
  const egg = food({ displayName: 'Egg', sourceName: 'Eggs whole', servingLabel: '1 whole' });
  const white = food({ displayName: 'Egg white', sourceName: 'Eggs white', servingLabel: '1 white' });
  const result = searchEveryday('egg', [egg, white], [egg.id]);
  const lookup = {
    'Eggs whole': ref('Eggs whole', [{ label: '1 whole', grams: 50 }], 148),
    'Eggs white': ref('Eggs white', [{ label: '1 white', grams: 34 }], 55),
  };
  it('builds titled sections with the plain name and the foodResultLine', () => {
    const s = everydaySections(result, lookup, 'us');
    expect(s.map((x) => x.title)).toEqual(['Your foods (Recent)', 'Everyday']);
    expect(s[0].rows[0]).toMatchObject({ name: 'Egg', line: '1 whole · 74 kcal · P 5 · C 0 · F 3' });
    expect(s[1].rows[0].name).toBe('Egg white');
  });
  it('drops a row whose source row or serving is missing, and a section left empty', () => {
    const s = everydaySections(result, { 'Eggs whole': ref('Eggs whole', [{ label: 'other', grams: 50 }]) }, 'us');
    expect(s).toEqual([]);
  });
  it('shows a drink in ml for metric and cups for US', () => {
    const coffee = food({ displayName: 'Coffee', sourceName: 'Coffee brewed', servingLabel: '1 cup', liquid: true });
    const r = searchEveryday('coffee', [coffee]);
    const l = { 'Coffee brewed': ref('Coffee brewed', [{ label: '1 cup', grams: 240 }], 1) };
    expect(everydaySections(r, l, 'metric')[0].rows[0].line).toContain('240 ml');
    expect(everydaySections(r, l, 'us')[0].rows[0].line).toContain('1 cup');
  });
});
