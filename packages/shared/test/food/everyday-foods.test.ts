import { describe, expect, it } from 'vitest';
import { EVERYDAY_FOODS } from '../../src/food/everyday-foods';

// A plain name may never change what the food is. Each rule: if the source name has the idea, the plain name keeps it,
// and (for the ones marked both) the plain name never claims it when the source does not.
const MEANING: { idea: string; src: RegExp; shown: RegExp; both?: boolean }[] = [
  { idea: 'fat free', src: /nonfat|fat free/i, shown: /nonfat|fat free/i, both: true },
  { idea: 'low fat', src: /low ?fat|reduced fat/i, shown: /low ?fat|reduced fat|1%|2%/i },
  { idea: 'raw', src: /\braw\b/i, shown: /\braw\b/i, both: true },
  { idea: 'cooked', src: /\bcooked\b/i, shown: /cooked|boiled|roasted|baked|scrambled/i },
  { idea: 'dry', src: /\bdry\b/i, shown: /\bdry\b/i },
  { idea: 'dried', src: /\bdried\b/i, shown: /\bdried\b/i, both: true },
  { idea: 'frozen', src: /\bfrozen\b/i, shown: /\bfrozen\b/i, both: true },
  { idea: 'decaf', src: /decaffeinated/i, shown: /decaf/i, both: true },
  { idea: 'without salt', src: /without (added )?salt/i, shown: /no (added )?salt|without salt/i },
  { idea: 'with salt', src: /\bwith salt\b/i, shown: /\bwith salt\b/i, both: true },
  { idea: 'unsalted', src: /unsalted/i, shown: /unsalted/i },
  { idea: 'unsweetened', src: /unsweetened/i, shown: /unsweetened/i },
  { idea: 'from concentrate', src: /concentrate/i, shown: /concentrate/i },
  { idea: 'drained', src: /drained/i, shown: /drained/i },
  { idea: 'with skin', src: /and skin/i, shown: /with skin/i },
  { idea: 'skinless', src: /meat only/i, shown: /skinless/i },
  { idea: 'part skim', src: /part[- ]skim/i, shown: /part[- ]skim/i, both: true },
];

describe('EVERYDAY_FOODS', () => {
  it('has about 60 foods, none twice', () => {
    expect(EVERYDAY_FOODS.length).toBeGreaterThanOrEqual(55);
    const ids = new Set(EVERYDAY_FOODS.map((f) => f.id));
    expect(ids.size).toBe(EVERYDAY_FOODS.length);
    expect(new Set(EVERYDAY_FOODS.map((f) => f.sourceName)).size).toBe(EVERYDAY_FOODS.length);
  });

  it('every entry is complete', () => {
    for (const f of EVERYDAY_FOODS) {
      expect(f.displayName.length).toBeGreaterThan(2);
      expect(f.sourceName.length).toBeGreaterThan(2);
      expect(f.servingLabel.length).toBeGreaterThan(0);
      expect(f.displayName.length).toBeLessThan(f.sourceName.length + 12);
    }
  });

  it.each(EVERYDAY_FOODS.map((f) => [f.displayName, f] as const))('%s keeps the meaning of its source name', (_n, f) => {
    for (const r of MEANING) {
      if (r.src.test(f.sourceName)) expect(f.displayName, `${f.sourceName} -> ${r.idea}`).toMatch(r.shown);
      else if (r.both) expect(f.displayName, `${f.displayName} claims ${r.idea}`).not.toMatch(r.shown);
    }
  });

  it('the cases MJ and Luis named', () => {
    const by = (d: string) => EVERYDAY_FOODS.find((f) => f.displayName === d);
    expect(by('Mozzarella, fat free')?.sourceName).toBe('Cheese, Mozzarella, nonfat or fat free');
    expect(by('Decaf coffee')).toBeDefined();
    expect(EVERYDAY_FOODS.some((f) => /low fat/i.test(f.displayName) && /mozzarella/i.test(f.displayName))).toBe(false);
    expect(by('Grape tomatoes, raw')?.aliases).toContain('cherry tomatoes');
    expect(by('Coffee, brewed')?.aliases).toContain('cold brew');
  });
});
