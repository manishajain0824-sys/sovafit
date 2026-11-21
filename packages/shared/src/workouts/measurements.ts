// What a workout exercise measures (Weight / Reps / Time), its set columns, and the Each side / Tempo badges. Pure.
//
// A workout exercise's measurements are stored as a tracking type: the library exercise's own kind unless the coach
// picked others for this workout (workout_exercises.tracking_type). Every non-empty pick of the three is one type,
// so everything that reads a tracking type (validation, logging, formatting) follows the pick with no other change.
// Distance exercises keep their kind: distance can't be picked, and their measurements can't be changed.
import { FALLBACK_TRACKING_TYPE, isTrackingType, toTrackingType } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import { distanceUnitFor, formatWeight } from '../units/units';
import type { Units } from '../units/units';
import { targetFieldsFor } from './targets';
import { validTempo } from './tempo';

export const MEASUREMENTS = ['weight', 'reps', 'time'] as const;
export type Measurement = (typeof MEASUREMENTS)[number];

export const MEASUREMENT_NAMES: Record<Measurement, string> = { weight: 'Weight', reps: 'Reps', time: 'Time' };

const BY_TYPE: Partial<Record<TrackingType, readonly Measurement[]>> = {
  weight_reps: ['weight', 'reps'],
  reps: ['reps'],
  time: ['time'],
  weight_time: ['weight', 'time'],
  weight: ['weight'],
  reps_time: ['reps', 'time'],
  weight_reps_time: ['weight', 'reps', 'time'],
};

/** The measurements a type stands for, in menu order; null for distance (nothing to pick). */
export function measurementsOf(trackingType: TrackingType): readonly Measurement[] | null {
  return BY_TYPE[trackingType] ?? null;
}

export function canPickMeasurements(trackingType: TrackingType): boolean {
  return measurementsOf(trackingType) !== null;
}

/** The type for a pick (any order); null for an empty one. */
export function trackingTypeOf(ms: readonly Measurement[]): TrackingType | null {
  const want = MEASUREMENTS.filter((m) => ms.includes(m));
  for (const [tt, have] of Object.entries(BY_TYPE) as Array<[TrackingType, readonly Measurement[]]>) {
    if (have.length === want.length && have.every((m, i) => m === want[i])) return tt;
  }
  return null;
}

/** One checkbox in the menu: the type with `m` turned on or off. Unticking the last one changes nothing. */
export function toggleMeasurement(trackingType: TrackingType, m: Measurement): TrackingType {
  const ms = measurementsOf(trackingType);
  if (!ms) return trackingType;
  const next = ms.includes(m) ? ms.filter((x) => x !== m) : [...ms, m];
  return trackingTypeOf(next) ?? trackingType;
}

/** "Weight · Reps": the pill's text. Distance reads "Distance". */
export function measurementsLabel(trackingType: TrackingType): string {
  const ms = measurementsOf(trackingType);
  if (!ms) return trackingType === 'distance' ? 'Distance' : MEASUREMENT_NAMES.reps;
  return ms.map((m) => MEASUREMENT_NAMES[m]).join(' · ');
}

/** What follows a per-side weight: "60 lb / side". The number is the plates on one side, never a total. */
export const PER_SIDE_SUFFIX = ' / side';

/** The weight unit as a header or box label shows it: "lb", or "lb / side" for a Weight per side exercise. */
export function weightUnitLabel(units: Units, weightPerSide?: boolean | null): string {
  return weightPerSide === true ? `${units}${PER_SIDE_SUFFIX}` : units;
}

/** "60 lb", or "60 lb / side" for a Weight per side exercise. No conversion: the per-side number as entered. */
export function formatSideWeight(kg: number, units: Units, weightPerSide?: boolean | null): string {
  return weightPerSide === true ? `${formatWeight(kg, units)}${PER_SIDE_SUFFIX}` : formatWeight(kg, units);
}

export type SetColumnField = 'weight' | 'reps' | 'duration' | 'distance';
export type SetColumn = { field: SetColumnField; heading: string };

const COLUMN_ORDER: readonly SetColumnField[] = ['weight', 'reps', 'duration', 'distance'];

/**
 * A set table's value columns, weight first ("LB | REPS | TIME"). For an each-side exercise weight and reps say
 * EACH ("LB EACH"); for a Weight per side exercise the weight says "LB / SIDE" (whatever Each side says); time is
 * unchanged. An unknown type (a newer server's) reads as the fallback.
 */
export function setColumns(
  trackingType: TrackingType,
  units: Units,
  opts: { eachSide?: boolean | undefined; weightPerSide?: boolean | undefined } = {},
): SetColumn[] {
  const known = isTrackingType(trackingType) ? trackingType : FALLBACK_TRACKING_TYPE;
  const fields = targetFieldsFor(known);
  const each = opts.eachSide === true ? ' EACH' : '';
  return COLUMN_ORDER.filter((f) => fields.includes(f)).map((field) => {
    switch (field) {
      case 'weight':
        return {
          field,
          heading: opts.weightPerSide === true ? weightUnitLabel(units, true).toUpperCase() : `${units.toUpperCase()}${each}`,
        };
      case 'reps':
        return { field, heading: `REPS${each}` };
      case 'duration':
        return { field, heading: 'TIME' };
      case 'distance':
        return { field, heading: distanceUnitFor(units).toUpperCase() };
    }
  });
}

type BadgeSource = {
  trackingType: TrackingType;
  eachSide?: boolean | undefined;
  weightPerSide?: boolean | undefined;
  tempo?: string | null | undefined;
};

const hasWeight = (trackingType: TrackingType): boolean =>
  targetFieldsFor(isTrackingType(trackingType) ? trackingType : FALLBACK_TRACKING_TYPE).includes('weight');

/** Whether an exercise's weights read "/ side": Weight per side is on and it measures weight. */
export function showsWeightPerSide(ex: { trackingType: TrackingType; weightPerSide?: boolean | undefined }): boolean {
  return ex.weightPerSide === true && hasWeight(ex.trackingType);
}

function eachSideHelp(trackingType: TrackingType, weightPerSide: boolean): string {
  const fields = targetFieldsFor(isTrackingType(trackingType) ? trackingType : FALLBACK_TRACKING_TYPE);
  const parts: string[] = [];
  // With Weight per side the weight is the plates on each side, explained by its own badge.
  if (fields.includes('weight') && !weightPerSide) parts.push('the weight is per hand');
  if (fields.includes('reps')) parts.push('the reps are per side');
  if (parts.length === 0) parts.push('the time is per side');
  return `Each side: ${parts.join(' and ')}.`;
}

/**
 * The client's badges for an exercise ("Each side", "Weight per side", "Tempo 3-1-1-0") and the one line explaining
 * them, or no badges and null. A tempo that isn't valid is left out, and Weight per side only shows for an exercise
 * that measures weight.
 */
export function exerciseBadges(ex: BadgeSource): { badges: string[]; help: string | null } {
  const tempo = validTempo(ex.tempo);
  const badges: string[] = [];
  const help: string[] = [];
  const perSide = showsWeightPerSide(ex);
  if (ex.eachSide === true) {
    badges.push('Each side');
    help.push(eachSideHelp(ex.trackingType, perSide));
  }
  if (perSide) {
    badges.push('Weight per side');
    help.push('Weight per side: the weight is the plates on each side.');
  }
  if (tempo !== null) {
    badges.push(`Tempo ${tempo}`);
    help.push(`Tempo: seconds down, pause, up, pause.${tempo.includes('X') ? ' X means explosive.' : ''}`);
  }
  return { badges, help: help.length > 0 ? help.join(' ') : null };
}

/**
 * What a workout or log exercise measures: its own pick (`override`, the row's tracking_type) or else the library
 * kind. A distance exercise always keeps its kind, whatever the row says; an unknown pick reads as the library kind.
 */
export function effectiveTrackingType(override: unknown, library: unknown): TrackingType {
  const lib = toTrackingType(library ?? 'weight_reps');
  // An override this build doesn't know (a newer server's) reads as the library kind, the closest it can show.
  if (lib === 'distance' || !isTrackingType(override)) return lib;
  return override;
}

/** The workspace's last choice for an exercise (exercise_prefs): null trackingType means the library kind. */
export type ExercisePrefs = { trackingType: TrackingType | null; eachSide: boolean; weightPerSide?: boolean };

/**
 * A picked exercise with the coach's last choice for it applied: its measurements (never for a distance exercise,
 * and only a pickable type), Each side and Weight per side.
 */
export function applyExercisePrefs<P extends { trackingType: TrackingType; eachSide?: boolean; weightPerSide?: boolean }>(
  pick: P,
  prefs: ExercisePrefs | undefined,
): P {
  if (!prefs) return pick;
  const override =
    prefs.trackingType !== null && canPickMeasurements(pick.trackingType) && isTrackingType(prefs.trackingType) && canPickMeasurements(prefs.trackingType)
      ? prefs.trackingType
      : pick.trackingType;
  return { ...pick, trackingType: override, eachSide: prefs.eachSide, weightPerSide: prefs.weightPerSide === true };
}
