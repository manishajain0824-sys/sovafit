/**
 * weight_time is for loaded carries and holds: a weight held for a time. weight, reps_time and weight_reps_time exist
 * only as a workout exercise's own choice of measurements (see workouts/measurements). The V2 types (cardio, and weight
 * and distance) exist only as a library exercise's tracking_type_v2 (see V2_TRACKING_TYPES): a library exercise's
 * tracking_type is always one of LIBRARY_TRACKING_TYPES.
 */
export type TrackingType =
  | 'weight_reps'
  | 'reps'
  | 'time'
  | 'distance'
  | 'weight_time'
  | 'weight'
  | 'reps_time'
  | 'weight_reps_time'
  | 'cardio'
  | 'cardio_incline'
  | 'cardio_level'
  | 'weight_distance';

/** The kinds a library exercise's tracking_type can have (the exercise form and filters offer these). */
export const LIBRARY_TRACKING_TYPES = ['weight_reps', 'reps', 'time', 'distance', 'weight_time'] as const;
export type LibraryTrackingType = (typeof LIBRARY_TRACKING_TYPES)[number];

/**
 * Cardio (owner, 2 Dec 2026): one session of time and distance (cardio), plus incline % on treadmills
 * (cardio_incline) or the machine's level / resistance / damper on bikes, ellipticals, rowers and stair machines
 * (cardio_level).
 */
export const CARDIO_TRACKING_TYPES = ['cardio', 'cardio_incline', 'cardio_level'] as const;
export type CardioTrackingType = (typeof CARDIO_TRACKING_TYPES)[number];

/**
 * The types only newer builds know, stored on the library exercise as exercises.tracking_type_v2 next to a
 * tracking_type that stays the closest kind older builds know ('distance', 'time' or 'weight_time'), so a phone or
 * web tab from before them keeps showing what it showed. weight_distance is a load moved over a distance (sled push,
 * yoke walk): "60 lb × 40 m". Read a library row's kind with libraryKind. Never a coach's pick of measurements.
 */
export const V2_TRACKING_TYPES = [...CARDIO_TRACKING_TYPES, 'weight_distance'] as const;
export type V2TrackingType = (typeof V2_TRACKING_TYPES)[number];

/** Every type this build knows, library kinds first. */
export const TRACKING_TYPES: readonly TrackingType[] = [
  ...LIBRARY_TRACKING_TYPES,
  'weight',
  'reps_time',
  'weight_reps_time',
  ...V2_TRACKING_TYPES,
];

export function isCardio(trackingType: unknown): trackingType is CardioTrackingType {
  return (CARDIO_TRACKING_TYPES as readonly unknown[]).includes(trackingType);
}

export function isV2TrackingType(trackingType: unknown): trackingType is V2TrackingType {
  return (V2_TRACKING_TYPES as readonly unknown[]).includes(trackingType);
}

/**
 * A library exercise's kind as this build tracks it: its tracking_type_v2 when that is a type this build knows, else
 * its tracking_type (an unknown one as the fallback). `trackingTypeV2` is undefined for rows selected without it.
 */
export function libraryKind(trackingType: unknown, trackingTypeV2?: unknown): TrackingType {
  return isV2TrackingType(trackingTypeV2) ? trackingTypeV2 : toTrackingType(trackingType);
}

/** How a per-side exercise's reps and time read: "REPS / LEG" for lunges and other single-leg moves, else "/ SIDE". */
export type PerSide = 'side' | 'leg';

export function toPerSide(v: unknown): PerSide | null {
  return v === 'side' || v === 'leg' ? v : null;
}

/**
 * What a build reads a tracking type it doesn't know as. A newer server can send a type this build has never heard
 * of (an older phone seeing a type added later), so every read from the server or the phone's own storage goes
 * through toTrackingType, and every lookup by type falls back here too, instead of crashing. Writes stay strict.
 */
export const FALLBACK_TRACKING_TYPE: TrackingType = 'reps';

export function isTrackingType(v: unknown): v is TrackingType {
  return typeof v === 'string' && (TRACKING_TYPES as readonly string[]).includes(v);
}

/** A known tracking type as it is; anything else (an unknown string, null, a number) as FALLBACK_TRACKING_TYPE. */
export function toTrackingType(v: unknown): TrackingType {
  return isTrackingType(v) ? v : FALLBACK_TRACKING_TYPE;
}

/** A library exercise's kind as a library type (the database allows no other); anything else reads as weight and reps. */
export function toLibraryTrackingType(v: unknown): LibraryTrackingType {
  return (LIBRARY_TRACKING_TYPES as readonly unknown[]).includes(v) ? (v as LibraryTrackingType) : 'weight_reps';
}

/** Best-guess tracking type from free-exercise-db metadata; per-exercise overrides win over this. */
export function inferTrackingType(e: { category: string; equipment: string | null }): LibraryTrackingType {
  if (e.category === 'cardio') return 'distance';
  if (e.category === 'stretching') return 'time';
  if (e.equipment === null || e.equipment === 'body only') return 'reps';
  return 'weight_reps';
}
