import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LIBRARY_MUSCLE_WORDS, muscleIdsOf } from '../../src/exercises/muscle-map';
import { movementPattern } from '../../src/exercises/patterns';
import { buildExerciseIndex, equipmentChipOf, muscleChipsOf, searchExercises, type SearchBoosts, type SearchFilters } from '../../src/exercises/search';
import { LIBRARY_TRACKING_TYPES } from '../../src/exercises/tracking';
import { LIBRARY } from './fixtures/library';

type Def = {
  externalId: string;
  name: string;
  equipment: string;
  category: string;
  trackingType: string;
  trackingTypeV2: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  perSide: 'side' | 'leg' | null;
  defaultRows: number | null;
  instructions: string[];
};
// The 4 exercises as the migration adds them (one source: scripts/library-exercises-four.json). No pictures.
const DEFS = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../scripts/library-exercises-four.json', import.meta.url)), 'utf8')) as Def[];
const NAMES = ['Torso Rotation Machine', 'Lateral Raise Machine', 'Dragon Flag', 'Barbell Single-Leg Romanian Deadlift'];

const NO_FILTERS: SearchFilters = { muscles: [], equipment: [], customOnly: false };
const NO_BOOSTS: SearchBoosts = { favourites: new Set(), recent: [] };
const index = buildExerciseIndex(LIBRARY);
const search = (q: string) => searchExercises(index, q, NO_FILTERS, NO_BOOSTS).map((h) => h.row.name);

describe('the four added library exercises', () => {
  it('are the four asked for, with fixed unique ids, each once in the names fixture and none under another name already', () => {
    expect(DEFS.map((d) => d.name)).toEqual(NAMES);
    expect(new Set(DEFS.map((d) => d.externalId)).size).toBe(4);
    for (const d of DEFS) expect(d.externalId).toMatch(/^caltracker:[a-z0-9]+(-[a-z0-9]+)*$/);
    const lower = LIBRARY.map((r) => r.name.toLowerCase());
    for (const n of NAMES) expect(lower.filter((x) => x === n.toLowerCase()), n).toHaveLength(1);
    expect(new Set(lower).size).toBe(lower.length);
  });

  it('use only values the library already uses, and carry at least 4 how-to steps', () => {
    const equipment = new Set(LIBRARY.map((r) => r.equipment).filter((e) => e !== null));
    for (const d of DEFS) {
      expect(equipment.has(d.equipment), d.name).toBe(true);
      expect(LIBRARY_TRACKING_TYPES as readonly string[]).toContain(d.trackingType);
      for (const m of [...d.primaryMuscles, ...d.secondaryMuscles]) expect(LIBRARY_MUSCLE_WORDS as string[]).toContain(m);
      expect(muscleIdsOf(d.primaryMuscles).length).toBeGreaterThan(0);
      expect(d.instructions.length).toBeGreaterThanOrEqual(4);
    }
  });

  it.each(NAMES.map((n) => [n]))('search: %s finds itself first', (name) => {
    expect(search(name)[0]).toBe(name);
  });

  it('the exercise-ball Torso Rotation stays, and "single leg rdl" finds the barbell one', () => {
    const names = LIBRARY.map((r) => r.name);
    expect(names).toContain('Torso Rotation');
    expect(search('single leg rdl')).toContain('Barbell Single-Leg Romanian Deadlift');
  });

  it('chips and swap patterns', () => {
    const by = (n: string) => DEFS.find((d) => d.name === n)!;
    expect(equipmentChipOf(by('Torso Rotation Machine').equipment)).toBe('Machine');
    expect(equipmentChipOf(by('Dragon Flag').equipment)).toBe('Bodyweight');
    expect(equipmentChipOf(by('Barbell Single-Leg Romanian Deadlift').equipment)).toBe('Barbell');
    expect(muscleChipsOf(by('Lateral Raise Machine').primaryMuscles)).toContain('Shoulders');
    expect(muscleChipsOf(by('Dragon Flag').primaryMuscles)).toContain('Core');
    expect(movementPattern({ name: 'Barbell Single-Leg Romanian Deadlift', primaryMuscles: ['hamstrings'], category: 'strength' })).toBe(
      movementPattern({ name: 'Romanian Deadlift', primaryMuscles: ['hamstrings'], category: 'strength' }),
    );
  });
});
