import type { ImageSourcePropType } from 'react-native';
import photo1 from '../../assets/images/workouts/photo-1.webp';
import photo2 from '../../assets/images/workouts/photo-2.webp';
import photo3 from '../../assets/images/workouts/photo-3.webp';
import photo4 from '../../assets/images/workouts/photo-4.webp';
import photo5 from '../../assets/images/workouts/photo-5.webp';
import photo6 from '../../assets/images/workouts/photo-6.webp';
import light1 from '../../assets/images/workouts/light-1.webp';
import light2 from '../../assets/images/workouts/light-2.webp';
import light3 from '../../assets/images/workouts/light-3.webp';
import light4 from '../../assets/images/workouts/light-4.webp';
import light5 from '../../assets/images/workouts/light-5.webp';
import light6 from '../../assets/images/workouts/light-6.webp';
import light7 from '../../assets/images/workouts/light-7.webp';

// The head coach's gym photos behind the workout cards (Workouts' day card, its "Not on the plan" card, Today's workout
// card and done row), v2, 4 Dec 2026: WebP, 1200 px on the long side. Each fills the whole card (cover), placed so its
// subject sits right of the text and above the buttons (originals: sovafit-ops/feedback/2026-12-04-workout-photos-v2,
// contrast model: reviews/2026-12-04-workout-photos-v2/model.py).

/** A photo: its file, its size in pixels, and where its subject is (`x`, `y`: 0–1 across and down; `zoom` ≥ 1). */
export type WorkoutPhoto = {
  source: ImageSourcePropType;
  width: number;
  height: number;
  focus: { x: number; y: number; zoom: number };
};

/** The photos, in the head coach's order: 30 lb dumbbell, dumbbells, medicine ball, battle ropes, kettlebell, plate. */
export const WORKOUT_PHOTOS: readonly WorkoutPhoto[] = [
  { source: photo1, width: 1200, height: 801, focus: { x: 0.66, y: 0.5, zoom: 1 } },
  { source: photo2, width: 900, height: 1200, focus: { x: 0.55, y: 0.45, zoom: 1 } },
  { source: photo3, width: 1200, height: 677, focus: { x: 0.72, y: 0.55, zoom: 1 } },
  { source: photo4, width: 1200, height: 676, focus: { x: 0.62, y: 0.55, zoom: 1 } },
  { source: photo5, width: 1200, height: 800, focus: { x: 0.56, y: 0.6, zoom: 1 } },
  { source: photo6, width: 1200, height: 800, focus: { x: 0.62, y: 0.45, zoom: 1 } },
];

/**
 * The Light theme's photos (owner 21 Dec 2026: sovafit-ops/feedback/2026-12-21-hero-light-photos, WebP at 1200 px like the
 * Dark set): plate 45 lb, kettlebell 24 kg, battle rope, medicine ball 16 lb, dumbbell rack, barbell (no logo), kettlebell 24 kg.
 * The files keep the source numbers (the first light-6, a barbell with a brand name on its plates, was rejected). To add one, put its WebP in
 * assets/images/workouts, import it above and add a line here: the rotation, tests and cards take any count. Used in
 * Light only (photosFor); Dark keeps WORKOUT_PHOTOS.
 */
export const LIGHT_WORKOUT_PHOTOS: readonly WorkoutPhoto[] = [
  { source: light1, width: 1200, height: 800, focus: { x: 0.48, y: 0.46, zoom: 1 } },
  { source: light2, width: 1200, height: 800, focus: { x: 0.64, y: 0.45, zoom: 1 } },
  { source: light3, width: 1200, height: 676, focus: { x: 0.7, y: 0.5, zoom: 1 } },
  { source: light4, width: 1200, height: 800, focus: { x: 0.68, y: 0.5, zoom: 1 } },
  { source: light5, width: 1200, height: 800, focus: { x: 0.6, y: 0.6, zoom: 1 } },
  { source: light6, width: 1200, height: 800, focus: { x: 0.7, y: 0.5, zoom: 1 } },
  { source: light7, width: 1200, height: 800, focus: { x: 0.67, y: 0.5, zoom: 1 } },
];

/** The photo set for a theme: Light has its own; Dark (and an unknown theme) keep the current photos. */
export function photosFor(scheme: 'light' | 'dark' | undefined): readonly WorkoutPhoto[] {
  return scheme === 'light' ? LIGHT_WORKOUT_PHOTOS : WORKOUT_PHOTOS;
}

/** Where a photo's subject lands on a card (0–1 across and down): right of the text column, above the buttons. */
export const PHOTO_TARGET = { x: 0.78, y: 0.42 } as const;

/**
 * The photo's frame inside a `w` × `h` card (pt): cover-fitted (times its zoom), then moved so its subject sits as near
 * PHOTO_TARGET as it can without uncovering an edge.
 */
export function photoFrame(photo: WorkoutPhoto, w: number, h: number): { width: number; height: number; left: number; top: number } {
  const s = Math.max(w / photo.width, h / photo.height) * Math.max(1, photo.focus.zoom);
  const width = photo.width * s;
  const height = photo.height * s;
  const clamp = (v: number, min: number) => Math.min(0, Math.max(min, v));
  return {
    width,
    height,
    left: clamp(PHOTO_TARGET.x * w - photo.focus.x * width, w - width),
    top: clamp(PHOTO_TARGET.y * h - photo.focus.y * height, h - height),
  };
}

const DAY_MS = 86_400_000;
/**
 * The first photo of each day, over a 6-day cycle. A plain step can't do it with six photos: a step coprime with 6 is
 * 1 or 5, and either puts a day's second workout (+1) on the next or the previous day's first photo. In this order
 * neighbouring days are always 2 or 3 photos apart, so a run of one-workout days walks through all six before one
 * repeats, and a day's first two workouts never share a photo with the day before or after (a third may, when the
 * gap is 2: six photos can't keep five cards apart).
 */
const DAY_ORDER = [0, 2, 5, 3, 1, 4] as const;

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * How far the first photo moves from one day to the next for a set that is not six photos: the largest step up to half
 * the set that shares no factor with it (7 photos: 3), so neighbouring days are far apart and a day's first workouts
 * (+1, +2) never reach the next day's first photo, and every photo is reached.
 */
function dayStep(count: number): number {
  for (let s = Math.max(1, Math.floor(count / 2)); s > 1; s--) if (gcd(s, count) === 1) return s;
  return 1;
}

/** The first photo of a day (days since 1970). */
function dayStart(day: number, count: number): number {
  if (count === DAY_ORDER.length) return DAY_ORDER[mod(day, DAY_ORDER.length)];
  return mod(day * dayStep(count), count);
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
 * - planned for a day: (the day's first photo, DAY_ORDER, + its place among that day's workouts) mod 6. The place is
 *   by id, so Today and Workouts agree whatever order they list the day in;
 * - no day (a workout logged that isn't on the plan): its id's hash mod 6.
 */
export function workoutPhotoIndex(id: string, scheduledOn: string | null | undefined, dayIds: readonly string[] = [id], count = WORKOUT_PHOTOS.length): number {
  const day = epochDay(scheduledOn);
  if (day === null) return mod(hashId(id), count);
  const place = Math.max(0, [...new Set(dayIds)].sort().indexOf(id));
  return mod(dayStart(day, count) + place, count);
}

/**
 * A workout logged that isn't on the plan, on the day it finished: it carries on that day's rotation after the planned
 * workouts (so a day's cards never repeat each other or the next day's); no day: its id's hash, as workoutPhotoIndex.
 */
export function extraPhotoIndex(id: string, day: string | null | undefined, plannedIds: readonly string[], extraIds: readonly string[] = [id], count = WORKOUT_PHOTOS.length): number {
  const d = epochDay(day);
  if (d === null) return mod(hashId(id), count);
  const place = new Set(plannedIds).size + Math.max(0, [...new Set(extraIds)].sort().indexOf(id));
  return mod(dayStart(d, count) + place, count);
}

/** The photo for a workout (workoutPhotoIndex). */
export function workoutPhoto(id: string, scheduledOn: string | null | undefined, dayIds?: readonly string[], scheme?: 'light' | 'dark'): WorkoutPhoto {
  const set = photosFor(scheme);
  return set[workoutPhotoIndex(id, scheduledOn, dayIds, set.length)];
}

/** The photo for a workout that isn't on the plan (extraPhotoIndex). */
export function extraPhoto(id: string, day: string | null | undefined, plannedIds: readonly string[], extraIds?: readonly string[], scheme?: 'light' | 'dark'): WorkoutPhoto {
  const set = photosFor(scheme);
  return set[extraPhotoIndex(id, day, plannedIds, extraIds, set.length)];
}
