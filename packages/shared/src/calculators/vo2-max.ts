import type { Sex } from './body-fat';
import { KG_PER_LB } from '../units/units';

/**
 * VO2 max from the Rockport 1-mile walk test (Kline GM et al., "Estimation of VO2max from a one-mile track walk,
 * gender, age, and body weight", Med Sci Sports Exerc 1987;19(3):253-259):
 *   VO2max = 132.853 − 0.0769·weight(lb) − 0.3877·age + 6.315·sex(male 1, female 0) − 3.2649·time(min) − 0.1565·HR(bpm)
 * Omni Calculator's VO2 max calculator (omnicalculator.com/sports/vo2-max) uses this test; its worked example (man, 32,
 * 78 kg, 16 min 10 s, 20 beats in 10 s) gives 42 mL/kg/min, which this reproduces (unit test).
 *
 * Fitness categories: The Cooper Institute for Aerobics Research, The Physical Fitness Specialist Certification
 * Manual (Dallas, TX; 1997 revision), as reprinted in Heyward VH, Advanced Fitness Assessment and Exercise
 * Prescription. (The 2005 revision has different cut-offs.)
 */

export const VO2_LIMITS = {
  age: { min: 18, max: 90 },
  weightKg: { min: 30, max: 250 },
  /** Minutes for the mile: a brisk walk is ~11–20; under 8 is running. */
  timeMin: { min: 8, max: 40 },
  heartRate: { min: 60, max: 220 },
} as const;

export type RockportInput = { sex: Sex; age: number; weightKg: number; timeMin: number; heartRate: number };

/** The Rockport equation as published, without range checks. */
export function rockportVo2Max({ sex, age, weightKg, timeMin, heartRate }: RockportInput): number {
  const lb = weightKg / KG_PER_LB;
  return 132.853 - 0.0769 * lb - 0.3877 * age + 6.315 * (sex === 'male' ? 1 : 0) - 3.2649 * timeMin - 0.1565 * heartRate;
}

/** Minutes and seconds as decimal minutes (16:10 → 16.1667). */
export const walkMinutes = (minutes: number, seconds: number): number => minutes + seconds / 60;

const inRange = (v: number, r: { min: number; max: number }) => Number.isFinite(v) && v >= r.min && v <= r.max;

export const VO2_CATEGORIES = ['Very poor', 'Poor', 'Fair', 'Good', 'Excellent', 'Superior'] as const;
export type Vo2Category = (typeof VO2_CATEGORIES)[number];
export const VO2_CATEGORIES_SOURCE = 'Cooper Institute norms (Physical Fitness Specialist Manual, 1997 revision)';

/** Lowest VO2 max (mL/kg/min) for Poor, Fair, Good, Excellent and Superior; below the first is Very poor. */
const VO2_TABLE: Record<Sex, readonly { fromAge: number; bounds: readonly [number, number, number, number, number] }[]> = {
  male: [
    { fromAge: 13, bounds: [35.0, 38.4, 45.2, 51.0, 56.0] },
    { fromAge: 20, bounds: [33.0, 36.5, 42.5, 46.5, 52.5] },
    { fromAge: 30, bounds: [31.5, 35.5, 41.0, 45.0, 49.5] },
    { fromAge: 40, bounds: [30.2, 33.6, 39.0, 43.8, 48.1] },
    { fromAge: 50, bounds: [26.1, 31.0, 35.8, 41.0, 45.4] },
    { fromAge: 60, bounds: [20.5, 26.1, 32.3, 36.5, 44.3] },
  ],
  female: [
    { fromAge: 13, bounds: [25.0, 31.0, 35.0, 39.0, 42.0] },
    { fromAge: 20, bounds: [23.6, 29.0, 33.0, 37.0, 41.1] },
    { fromAge: 30, bounds: [22.8, 27.0, 31.5, 35.7, 40.1] },
    { fromAge: 40, bounds: [21.0, 24.5, 29.0, 32.9, 37.0] },
    { fromAge: 50, bounds: [20.2, 22.8, 27.0, 31.5, 35.8] },
    { fromAge: 60, bounds: [17.5, 20.2, 24.5, 30.3, 31.5] },
  ],
};

/** The table's age band for an age ("30–39", "60+"), or null under 13. */
export function vo2AgeBand(age: number): string | null {
  if (age < 13) return null;
  if (age < 20) return '13–19';
  if (age >= 60) return '60+';
  const from = Math.floor(age / 10) * 10;
  return `${from}–${from + 9}`;
}

/** The Cooper Institute category for a VO2 max at an age (compared at the 1 decimal shown); null under 13. */
export function vo2Category(sex: Sex, age: number, vo2: number): Vo2Category | null {
  const row = [...VO2_TABLE[sex]].reverse().find((r) => age >= r.fromAge);
  if (!row) return null;
  const shown = Math.round(vo2 * 10) / 10;
  let i = 0;
  while (i < row.bounds.length && shown >= row.bounds[i]!) i++;
  return VO2_CATEGORIES[i]!;
}

export type Vo2Result = { vo2Max: number; category: Vo2Category | null };

/** VO2 max from the walk test; null when an input is out of range or the result is under 10 or over 100. */
export function estimateVo2Max(input: RockportInput): Vo2Result | null {
  const { age, weightKg, timeMin, heartRate } = input;
  if (!inRange(age, VO2_LIMITS.age) || !inRange(weightKg, VO2_LIMITS.weightKg) || !inRange(timeMin, VO2_LIMITS.timeMin) || !inRange(heartRate, VO2_LIMITS.heartRate)) {
    return null;
  }
  const vo2Max = rockportVo2Max(input);
  if (!Number.isFinite(vo2Max) || vo2Max < 10 || vo2Max > 100) return null;
  return { vo2Max, category: vo2Category(input.sex, age, vo2Max) };
}
