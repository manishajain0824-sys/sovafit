import { describe, expect, it } from 'vitest';
import {
  MAX_SECTION_TYPES,
  sectionMenuNames,
  sectionTypesFromRow,
  sectionTypesProblem,
  sectionTypesToRow,
} from '../../src/workouts/section-types';
import { SECTION_PRESETS } from '../../src/workouts/sections';

describe('section types (the "+ Section" menu)', () => {
  it('with nothing saved: the built-in five, all shown', () => {
    const types = sectionTypesFromRow(null);
    expect(types).toEqual(SECTION_PRESETS.map((name) => ({ name, shown: true })));
    expect(sectionMenuNames(types)).toEqual(['Warm-Up', 'Core', 'Main', 'Finisher', 'Cool-down']);
  });

  it('a saved list: its order, hidden ones kept but left out of the menu', () => {
    const types = sectionTypesFromRow({ names: ['Mobility', 'Main', 'Cool-down'], hidden: ['Cool-down'] });
    expect(types).toEqual([
      { name: 'Mobility', shown: true },
      { name: 'Main', shown: true },
      { name: 'Cool-down', shown: false },
    ]);
    expect(sectionMenuNames(types)).toEqual(['Mobility', 'Main']);
  });

  it('saves trimmed names, hidden ones by name', () => {
    expect(
      sectionTypesToRow([
        { name: '  Prehab ', shown: true },
        { name: 'Main', shown: false },
      ]),
    ).toEqual({ names: ['Prehab', 'Main'], hidden: ['Main'] });
  });

  it('says what is wrong before saving (the database refuses the same)', () => {
    expect(sectionTypesProblem([{ name: 'Main', shown: true }])).toBeNull();
    expect(sectionTypesProblem([{ name: '  ', shown: true }])).toBe('Name each section type.');
    expect(sectionTypesProblem([{ name: 'x'.repeat(41), shown: true }])).toBe('Keep section type names to 40 characters.');
    expect(
      sectionTypesProblem([
        { name: 'Main', shown: true },
        { name: ' main', shown: false },
      ]),
    ).toBe('“main” is in the list twice.');
    expect(sectionTypesProblem(Array.from({ length: MAX_SECTION_TYPES + 1 }, (_, i) => ({ name: `T${i}`, shown: true })))).toBe(
      'Use at most 20 section types.',
    );
    // An empty list is fine: the menu then offers only "Custom…".
    expect(sectionTypesProblem([])).toBeNull();
  });
});
