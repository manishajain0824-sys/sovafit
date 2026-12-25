import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadStyleOf } from '../../src/awards/load-style';
import { LIBRARY_MUSCLE_WORDS, muscleIdsOf } from '../../src/exercises/muscle-map';
import { jointLoads, movementPattern, type MovementPattern } from '../../src/exercises/patterns';
import {
  buildExerciseIndex,
  equipmentChipOf,
  muscleChipsOf,
  searchExercises,
  type EquipmentChip,
  type MuscleChip,
  type SearchBoosts,
  type SearchFilters,
} from '../../src/exercises/search';
import { LIBRARY_TRACKING_TYPES, V2_TRACKING_TYPES } from '../../src/exercises/tracking';
import { isOneImplement, weightIsEach } from '../../src/workouts/weight-basis';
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
// The 11 exercises as the migration adds them (one source: scripts/library-exercises-11.json).
const DEFS = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../scripts/library-exercises-11.json', import.meta.url)), 'utf8')) as Def[];

const NO_FILTERS: SearchFilters = { muscles: [], equipment: [], customOnly: false };
const NO_BOOSTS: SearchBoosts = { favourites: new Set(), recent: [] };
const index = buildExerciseIndex(LIBRARY);
const search = (q: string, f: Partial<SearchFilters> = {}) => searchExercises(index, q, { ...NO_FILTERS, ...f }, NO_BOOSTS).map((h) => h.row.name);

const PATTERN: Record<string, MovementPattern | null> = {
  'Incline Treadmill Walk': null,
  'Fan Bike': null,
  'Plank Pull Through': 'core',
  'Copenhagen Plank': 'core',
  'Hanging Oblique Raise': 'core',
  'Thread the Needle': null,
  'Star Side Plank': 'core',
  'Wall Ball': 'squat',
  'Rope Flow Figure Eight': null,
  'Lizard Lunge with Rotation': null,
  'Standing Hip Shift at Wall': null,
};
const CHIPS: Record<string, { muscle: MuscleChip; equipment: EquipmentChip }> = {
  'Incline Treadmill Walk': { muscle: 'Glutes', equipment: 'Machine' },
  'Fan Bike': { muscle: 'Legs', equipment: 'Machine' },
  'Plank Pull Through': { muscle: 'Core', equipment: 'Dumbbell' },
  'Copenhagen Plank': { muscle: 'Legs', equipment: 'Other' },
  'Hanging Oblique Raise': { muscle: 'Core', equipment: 'Bodyweight' },
  'Thread the Needle': { muscle: 'Back', equipment: 'Bodyweight' },
  'Star Side Plank': { muscle: 'Core', equipment: 'Bodyweight' },
  'Wall Ball': { muscle: 'Legs', equipment: 'Other' },
  'Rope Flow Figure Eight': { muscle: 'Shoulders', equipment: 'Other' },
  'Lizard Lunge with Rotation': { muscle: 'Legs', equipment: 'Bodyweight' },
  'Standing Hip Shift at Wall': { muscle: 'Legs', equipment: 'Bodyweight' },
};

describe('the 11 added library exercises', () => {
  it('are 11, with fixed ids, and are all in the names fixture', () => {
    expect(DEFS).toHaveLength(11);
    expect(new Set(DEFS.map((d) => d.externalId)).size).toBe(11);
    const names = LIBRARY.map((r) => r.name);
    for (const d of DEFS) expect(names.filter((n) => n === d.name)).toHaveLength(1);
  });

  it('use only values the library already uses', () => {
    const equipment = new Set(LIBRARY.map((r) => r.equipment).filter((e) => e !== null).concat(['bands', 'kettlebells', 'foam roll', 'exercise ball', 'e-z curl bar']));
    for (const d of DEFS) {
      expect(equipment.has(d.equipment), d.name).toBe(true);
      expect(['strength', 'stretching', 'plyometrics', 'cardio']).toContain(d.category);
      expect(LIBRARY_TRACKING_TYPES as readonly string[]).toContain(d.trackingType);
      if (d.trackingTypeV2 !== null) expect(V2_TRACKING_TYPES as readonly string[]).toContain(d.trackingTypeV2);
      for (const m of [...d.primaryMuscles, ...d.secondaryMuscles]) expect(LIBRARY_MUSCLE_WORDS as string[]).toContain(m);
      expect(d.primaryMuscles.length).toBeGreaterThan(0);
      expect(d.instructions.length).toBeGreaterThanOrEqual(4);
    }
  });

  it.each(DEFS.map((d) => [d.name]))('search: %s finds itself first, and by a word', (name) => {
    expect(search(name)[0]).toBe(name);
    expect(search(name.toLowerCase().split(' ').slice(-2).join(' '))).toContain(name);
  });

  it.each(DEFS.map((d) => [d.name]))('filters: %s shows under its muscle and equipment filter and not under a wrong one', (name) => {
    const c = CHIPS[name]!;
    const def = DEFS.find((d) => d.name === name)!;
    expect(muscleChipsOf(def.primaryMuscles)).toContain(c.muscle);
    expect(equipmentChipOf(def.equipment)).toBe(c.equipment);
    expect(search('', { muscles: [c.muscle] })).toContain(name);
    expect(search('', { equipment: [c.equipment] })).toContain(name);
    const wrong = c.equipment === 'Cable' ? 'Barbell' : 'Cable';
    expect(search('', { equipment: [wrong] })).not.toContain(name);
  });

  it.each(DEFS.map((d) => [d.name]))('swap suggestions: %s has the movement pattern the swap suggestions use', (name) => {
    const def = DEFS.find((d) => d.name === name)!;
    const pattern = movementPattern({ name, primaryMuscles: def.primaryMuscles, category: def.category });
    expect(pattern).toBe(PATTERN[name]);
    // Never a crash; a pattern-less exercise (cardio, stretch, flow) has no joint loads.
    expect(jointLoads({ name, primaryMuscles: def.primaryMuscles, category: def.category })).toEqual(pattern === null ? null : expect.any(Array));
  });

  it('swap suggestions: a plank pull through swaps with other core work, the wall ball with squats', () => {
    const wall = DEFS.find((d) => d.name === 'Wall Ball')!;
    expect(movementPattern({ name: 'Goblet Squat', primaryMuscles: ['quadriceps'] })).toBe(movementPattern({ name: wall.name, primaryMuscles: wall.primaryMuscles, category: wall.category }));
    expect(movementPattern({ name: 'Plank', primaryMuscles: ['abdominals'] })).toBe('core');
  });

  it.each(DEFS.map((d) => [d.name]))('muscle volume: %s counts toward body-map muscles', (name) => {
    const def = DEFS.find((d) => d.name === name)!;
    expect(muscleIdsOf(def.primaryMuscles).length).toBeGreaterThanOrEqual(def.primaryMuscles.length);
    expect(muscleIdsOf(def.secondaryMuscles).length).toBeGreaterThanOrEqual(def.secondaryMuscles.length);
  });

  it('per side: the one-sided exercises say so, the rest do not', () => {
    const perSide = DEFS.filter((d) => d.perSide === 'side').map((d) => d.name).sort();
    expect(perSide).toEqual(['Copenhagen Plank', 'Hanging Oblique Raise', 'Lizard Lunge with Rotation', 'Standing Hip Shift at Wall', 'Star Side Plank', 'Thread the Needle']);
    expect(DEFS.filter((d) => d.perSide === null)).toHaveLength(5);
  });

  it('load style and weight basis: one dumbbell is one weight, not "each"; nothing reads as added or assisted load', () => {
    expect(isOneImplement('Plank Pull Through')).toBe(true);
    expect(weightIsEach('dumbbell', 'Plank Pull Through')).toBe(false);
    expect(weightIsEach('dumbbell', 'Dumbbell Lunges')).toBe(true);
    for (const d of DEFS) expect(loadStyleOf(d.name), d.name).toBe('weight');
  });
});

describe('other names for exercises the library already has', () => {
  const top = (q: string) => search(q)[0];
  it.each([
    ['bulgarian split squat', 'Split Squat with Dumbbells'],
    ['cable chest fly', 'Cable Crossover'],
    ['lat pullover', 'Straight-Arm Pulldown'],
    ['weighted dips', 'Dips - Chest Version'],
    ['hip cars', 'Standing Hip Circles'],
    ['chest supported row machine', 'Leverage Iso Row'],
    ['assault bike', 'Fan Bike'],
  ])('%s finds %s first', (q, name) => {
    expect(top(q)).toBe(name);
  });

  it('"pullover" keeps the dumbbell pullover first', () => {
    expect(top('pullover')).toBe('Straight-Arm Dumbbell Pullover');
    expect(search('pullover').indexOf('Straight-Arm Pulldown')).toBeGreaterThan(search('pullover').indexOf('Straight-Arm Dumbbell Pullover'));
  });

  it('"weighted" does not put Dips first', () => {
    expect(top('weighted')).not.toBe('Dips - Chest Version');
    expect(search('weighted').slice(0, 4)).toEqual(['Weighted Squat', 'Weighted Crunches', 'Weighted Pull Ups', 'Weighted Bench Dip']);
  });

  it('"air bike" finds the new Fan Bike and still the ab exercise, the ab exercise first', () => {
    const hits = search('air bike');
    expect(hits[0]).toBe('Air Bike');
    expect(hits).toContain('Fan Bike');
  });
});
