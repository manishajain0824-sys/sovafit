import type { ImageSourcePropType } from 'react-native';
import photo1 from '../../assets/images/workouts/photo-1.webp';
import photo2 from '../../assets/images/workouts/photo-2.webp';
import photo3 from '../../assets/images/workouts/photo-3.webp';
import photo4 from '../../assets/images/workouts/photo-4.webp';
import photo5 from '../../assets/images/workouts/photo-5.webp';
import photo6 from '../../assets/images/workouts/photo-6.webp';
import photo7 from '../../assets/images/workouts/photo-7.webp';
import photo8 from '../../assets/images/workouts/photo-8.webp';

// The head coach's gym photos behind the workout cards (Workouts' day card, Today's workout card), Dec 2026. Each is
// a 4:5 crop, 960 × 1200 px, WebP, framed so its subject sits about 60% across and 40% down, clear of the buttons
// (originals and the crop table: sovafit-ops/feedback/2026-12-04-workout-photos, reviews/2026-12-04-workout-photos).

/** A photo, and how strongly it shows on a dark card: the pale ones (1, 2, 4, 7) are toned down so they don't glare. */
export type WorkoutPhoto = {
  source: ImageSourcePropType;
  darkOpacity: number;
  /** On a small card (Today's done row, PhotoLook.compact) in Dark, when it differs: photo-8's bright plate rim. */
  compactDarkOpacity?: number;
};

/** The photos, in the head coach's order. */
export const WORKOUT_PHOTOS: readonly WorkoutPhoto[] = [
  { source: photo1, darkOpacity: 0.6 },
  { source: photo2, darkOpacity: 0.55 },
  { source: photo3, darkOpacity: 1 },
  { source: photo4, darkOpacity: 0.65 },
  { source: photo5, darkOpacity: 1 },
  { source: photo6, darkOpacity: 1 },
  { source: photo7, darkOpacity: 0.75 },
  { source: photo8, darkOpacity: 1, compactDarkOpacity: 0.8 },
];

/** How strongly a photo shows on a dark card; `compact`: on a small card (Today's done row), where set. */
export function darkTone(photo: WorkoutPhoto, compact = false): number {
  return (compact ? photo.compactDarkOpacity : undefined) ?? photo.darkOpacity;
}

const DAY_MS = 86_400_000;
/**
 * Days are spread 3 photos apart: 3 shares no factor with 8, so a run of one-workout days walks through all eight
 * photos before one repeats, and a second or third workout on a day (+1, +2) never matches the day before or after.
 */
const DAY_STEP = 3;

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** Days since 1 Jan 1970 of a 'YYYY-MM-DD' date (a calendar day, no time zone); null when it isn't one. */
export function epochDay(date: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(ms) ? null : Math.round(ms / DAY_MS);
}

/** A small stable hash of an id (FNV-1a, 32 bit): the same id gives the same number on every phone. */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Which photo a workout gets (0-based), the same on every screen and phone:
 * - planned for a day: (3 × days since 1970 + its place among that day's workouts) mod 8. The place is by id, so
 *   Today and Workouts agree whatever order they list the day in;
 * - no day (a workout logged that isn't on the plan): its id's hash mod 8.
 */
export function workoutPhotoIndex(id: string, scheduledOn: string | null | undefined, dayIds: readonly string[] = [id], count = WORKOUT_PHOTOS.length): number {
  const day = epochDay(scheduledOn);
  if (day === null) return mod(hashId(id), count);
  const place = Math.max(0, [...new Set(dayIds)].sort().indexOf(id));
  return mod(DAY_STEP * day + place, count);
}

/**
 * A workout logged that isn't on the plan, on the day it finished: it carries on that day's rotation after the planned
 * workouts (so a day's cards never repeat each other or the next day's); no day: its id's hash, as workoutPhotoIndex.
 */
export function extraPhotoIndex(id: string, day: string | null | undefined, plannedIds: readonly string[], extraIds: readonly string[] = [id], count = WORKOUT_PHOTOS.length): number {
  const d = epochDay(day);
  if (d === null) return mod(hashId(id), count);
  const place = new Set(plannedIds).size + Math.max(0, [...new Set(extraIds)].sort().indexOf(id));
  return mod(DAY_STEP * d + place, count);
}

/** The photo for a workout (workoutPhotoIndex). */
export function workoutPhoto(id: string, scheduledOn: string | null | undefined, dayIds?: readonly string[]): WorkoutPhoto {
  return WORKOUT_PHOTOS[workoutPhotoIndex(id, scheduledOn, dayIds)];
}

/** The photo for a workout that isn't on the plan (extraPhotoIndex). */
export function extraPhoto(id: string, day: string | null | undefined, plannedIds: readonly string[], extraIds?: readonly string[]): WorkoutPhoto {
  return WORKOUT_PHOTOS[extraPhotoIndex(id, day, plannedIds, extraIds)];
}
