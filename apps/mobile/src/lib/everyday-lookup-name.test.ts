import { describe, expect, it } from 'vitest';
import type { RefFood } from '@caltracker/shared';
import { lookupQuery, pickExact } from './everyday-lookup-name';

const row = (name: string) => ({ versionId: name, snapshot: { name } }) as unknown as RefFood;
const LONG = "Fish, tuna, light, canned in water, drained solids (Includes foods for USDA's Food Distribution Program)";

describe('everyday lookup', () => {
  it('searches a long name by its first 100 characters', () => {
    expect(LONG.length).toBeGreaterThan(100);
    expect(lookupQuery(LONG)).toHaveLength(100);
    expect(lookupQuery('Egg')).toBe('Egg');
  });
  it('still matches the row by the full name', () => {
    expect(pickExact([row(LONG.slice(0, 100)), row(LONG)], LONG)?.snapshot.name).toBe(LONG);
    expect(pickExact([row('Other')], LONG)).toBeNull();
  });
});
