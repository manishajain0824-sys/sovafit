// What a workout exercise measures (Weight / Reps / Time / Distance), its set columns, and the Each side / Tempo
// badges. Pure.
//
// A workout exercise's measurements are stored as a tracking type: the library exercise's own kind unless the coach
// picked others for this workout (workout_exercises.tracking_type). Every pick of Weight / Reps / Time is one type,
// and Distance goes with Weight only (distance, weight_distance), so everything that reads a tracking type
// (validation, logging, formatting) follows the pick with no other change. Distance exercises can be changed too
// (head coach, 8 Dec 2026: Suitcase Carry with Time instead of Distance); cardio exercises keep their kind.
import { FALLBACK_TRACKING_TYPE, isCardio, isTrackingType, toTrackingType } from '../exercises/tracking';
import type { PerSide } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import { distanceUnitFor, weightUnitLabel, weightUnitOf } from '../units/units';
import type { UnitsLike } from '../units/units';
import { targetFieldsFor } from './targets';
import { validTempo } from './tempo';

export const MEASUREMENTS = ['weight', 'reps', 'time', 'distance'] as const;
export type Measurement = (typeof MEASUREMENTS)[number];

export const MEASUREMENT_NAMES: Record<Measurement, string> = { weight: 'Weight', reps: 'Reps', time: 'Time', distance: 'Distance' };

const BY_TYPE: Partial<Record<TrackingType, readonly Measurement[]>> = {
  weight_reps: ['weight', 'reps'],
  reps: ['reps'],
  time: ['time'],
  weight_time: ['weight', 'time'],
  weight: ['weight'],
  reps_time: ['reps', 'time'],
  weight_reps_time: ['weight', 'reps', 'time'],
  distance: ['distance'],
  weight_distance: ['weight', 'distance'],
};

/** The measurements a type stands for, in menu order; null for cardio (nothing to pick). */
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

/**
 * One chip in the menu: the type with `m` turned on or off. Unticking the last one changes nothing. Distance goes with
 * Weight only, so turning Distance on turns Reps and Time off, and turning Reps or Time on turns Distance off.
 */
export function toggleMeasurement(trackingType: TrackingType, m: Measurement): TrackingType {
  const ms = measurementsOf(trackingType);
  if (!ms) return trackingType;
  if (ms.includes(m)) return trackingTypeOf(ms.filter((x) => x !== m)) ?? trackingType;
  const kept = m === 'distance' ? ms.filter((x) => x === 'weight') : m === 'weight' ? ms : ms.filter((x) => x !== 'distance');
  return trackingTypeOf([...kept, m]) ?? trackingType;
}

/** The chip's hint when turning `m` on would turn another off ("Replaces Distance"), else null. */
export function measurementSwapHint(trackingType: TrackingType, m: Measurement): string | null {
  const ms = measurementsOf(trackingType);
  if (!ms || ms.includes(m)) return null;
  const dropped = m === 'distance' ? ms.filter((x) => x === 'reps' || x === 'time') : ms.filter((x) => x === 'distance');
  return dropped.length > 0 ? `Replaces ${dropped.map((x) => MEASUREMENT_NAMES[x]).join(' and ')}` : null;
}

/** "Weight · Reps": the pill's text. Distance reads "Distance", cardio "Time · Distance" (· "Incline"). */
export function measurementsLabel(trackingType: TrackingType): string {
  const ms = measurementsOf(trackingType);
  if (trackingType === 'cardio') return 'Time · Distance';
  if (trackingType === 'cardio_incline') return 'Time · Distance · Incline';
  if (trackingType === 'cardio_level') return 'Time · Distance · Level';
  if (!ms) return MEASUREMENT_NAMES.reps;
  return ms.map((m) => MEASUREMENT_NAMES[m]).join(' · ');
}

export type SetColumnField = 'weight' | 'reps' | 'duration' | 'distance' | 'incline' | 'level';
export type SetColumn = { field: SetColumnField; heading: string };

const COLUMN_ORDER: readonly SetColumnField[] = ['weight', 'reps', 'duration', 'distance', 'incline', 'level'];

/**
 * A set table's value columns, weight first ("LB | REPS | TIME"). For an each-side exercise weight and reps say
 * EACH ("LB EACH"); for a Weight per side exercise the weight says "LB / SIDE" (whatever Each side says); time is
 * unchanged. An unknown type (a newer server's) reads as the fallback.
 */
export function setColumns(
  trackingType: TrackingType,
  prefs: UnitsLike,
  opts: { eachSide?: boolean | undefined; weightPerSide?: boolean | undefined; perSide?: PerSide | null | undefined } = {},
): SetColumn[] {
  const units = weightUnitOf(prefs);
  const known = isTrackingType(trackingType) ? trackingType : FALLBACK_TRACKING_TYPE;
  const fields = targetFieldsFor(known);
  const each = opts.eachSide === true ? ' EACH' : '';
  // The library's per-side wording ("REPS / LEG") wins over Each side's "EACH" on reps and time.
  const side = opts.perSide ? ` / ${opts.perSide.toUpperCase()}` : null;
  return COLUMN_ORDER.filter((f) => fields.includes(f)).map((field) => {
    switch (field) {
      case 'weight':
        return {
          field,
          heading: opts.weightPerSide === true ? weightUnitLabel(units, true).toUpperCase() : `${units.toUpperCase()}${each}`,
        };
      case 'reps':
        return { field, heading: `REPS${side ?? each}` };
      case 'duration':
        return { field, heading: `TIME${side !== null && !fields.includes('reps') ? side : ''}` };
      case 'distance':
        // Cardio rows have three columns, so the distance says what it is: "DIST (KM)".
        return { field, heading: isCardio(known) ? `DIST (${distanceUnitFor(prefs).toUpperCase()})` : distanceUnitFor(prefs).toUpperCase() };
      case 'incline':
        return { field, heading: 'INCLINE %' };
      case 'level':
        return { field, heading: 'LEVEL' };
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
  // With weight_per_side the weight already reads "lb each".
  if (fields.includes('weight') && !weightPerSide) parts.push('the weight is per hand');
  if (fields.includes('reps')) parts.push('the reps are per side');
  if (parts.length === 0) parts.push('the time is per side');
  return `Each side: ${parts.join(' and ')}.`;
}

/**
 * The client's badges for an exercise ("Each side", "Tempo 3-1-1-0") and the one line explaining them, or no badges and
 * null. A tempo that isn't valid is left out. No "Weight per side" badge (build 13): its weights already read "lb each".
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
  if (tempo !== null) {
    badges.push(`Tempo ${tempo}`);
    help.push(`Tempo: seconds down, pause, up, pause.${tempo.includes('X') ? ' X means explosive.' : ''}`);
  }
  return { badges, help: help.length > 0 ? help.join(' ') : null };
}

/**
 * What a workout or log exercise measures: its own pick (`override`, the row's tracking_type) or else the library
 * kind. A cardio exercise always keeps its kind, whatever the row says, and a cardio type is never a pick; an unknown
 * pick reads as the library kind. `library` is the library kind as libraryKind reads it (its V2 type when it has one).
 */
export function effectiveTrackingType(override: unknown, library: unknown): TrackingType {
  const lib = toTrackingType(library ?? 'weight_reps');
  // An override this build doesn't know (a newer server's) reads as the library kind, the closest it can show.
  if (isCardio(lib) || !isTrackingType(override) || !canPickMeasurements(override)) return lib;
  return override;
}

/** The workspace's last choice for an exercise (exercise_prefs): null trackingType means the library kind. */
export type ExercisePrefs = { trackingType: TrackingType | null; eachSide: boolean; weightPerSide?: boolean };

/**
 * A picked exercise with the coach's last choice for it applied: its measurements (never for a cardio exercise, and
 * only a pickable type), Each side and Weight per side.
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
