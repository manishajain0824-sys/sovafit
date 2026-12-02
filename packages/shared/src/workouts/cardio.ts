// Cardio logging (treadmill, bike, rower...): one session of time and distance, plus incline % on the machines that
// have one. Pure. The tracking types are in exercises/tracking.ts (CARDIO_TRACKING_TYPES); the speed caption, the
// incline box and how many rows a newly added exercise starts with live here.
import { isCardio } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import { M_PER_MILE, distanceUnitFor } from '../units/units';
import type { UnitsLike } from '../units/units';

/** The steepest incline a set can hold (%), as the database allows. Treadmills go to 15-40 %. */
export const MAX_INCLINE_PCT = 40;

/** Incline is kept to one decimal (the database column is numeric(3,1)). */
export function roundIncline(pct: number): number {
  return Math.round(pct * 10) / 10;
}

/** "5%", "2.5%", "0%". */
export function formatIncline(pct: number): string {
  return `${roundIncline(pct)}%`;
}

/**
 * A typed incline: blank is null (no value), and anything that isn't a number from 0 to MAX_INCLINE_PCT is NaN (shown
 * as invalid, never saved). A comma works as the decimal mark ("2,5"). Rounded to one decimal.
 */
export function parseIncline(text: string): number | null {
  const t = text.trim().replace(',', '.').replace(/%$/, '').trim();
  if (t === '') return null;
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return NaN;
  const n = Number(t);
  return n >= 0 && n <= MAX_INCLINE_PCT ? roundIncline(n) : NaN;
}

/** The highest machine level a set can hold (bike resistance, rower damper, stair level), as the database allows. */
export const MAX_LEVEL = 100;

/** A typed level: blank is null, a whole number from 0 to MAX_LEVEL is the level, anything else NaN (never saved). */
export function parseLevel(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d+$/.test(t)) return NaN;
  const n = Number(t);
  return n <= MAX_LEVEL ? n : NaN;
}

/** "Level 8". */
export function formatLevel(level: number): string {
  return `Level ${Math.round(level)}`;
}

/** What a level box shows for a stored value: '' for none. */
export function levelInput(level: number | null | undefined): string {
  return level === null || level === undefined ? '' : String(Math.round(level));
}

/** What an incline box shows for a stored value: '' for none. */
export function inclineInput(pct: number | null | undefined): string {
  return pct === null || pct === undefined ? '' : String(roundIncline(pct));
}

export type CardioSpeed = {
  /** "6.4 km/h" or "4 mph", one decimal (none when whole). */
  speed: string;
  /** "9:22 /km" or "15:00 /mi": minutes per km or mile. */
  pace: string;
  /** "6.4 km/h · 9:22 /km", the caption under a cardio row. */
  text: string;
  /** For screen readers: "6.4 kilometres per hour, 9 minutes 22 seconds per kilometre". */
  spoken: string;
};

const oneDecimal = (n: number): string => String(Math.round(n * 10) / 10);

/**
 * The average speed and pace of a session, in the user's distance unit, or null until both time and distance are
 * filled (and above zero). Read-only: speed is never stored, it is always worked out from time and distance.
 */
export function cardioSpeed(
  durationS: number | null | undefined,
  distanceM: number | null | undefined,
  units: UnitsLike,
): CardioSpeed | null {
  if (!durationS || !distanceM || durationS <= 0 || distanceM <= 0) return null;
  if (!Number.isFinite(durationS) || !Number.isFinite(distanceM)) return null;
  const unit = distanceUnitFor(units);
  const dist = unit === 'km' ? distanceM / 1000 : distanceM / M_PER_MILE;
  const perHour = dist / (durationS / 3600);
  const paceS = Math.round(durationS / dist);
  const speedLabel = unit === 'km' ? 'km/h' : 'mph';
  const speed = `${oneDecimal(perHour)} ${speedLabel}`;
  const paceH = Math.floor(paceS / 3600);
  const paceM = Math.floor((paceS % 3600) / 60);
  const paceSec = paceS % 60;
  const clock =
    paceH > 0 ? `${paceH}:${String(paceM).padStart(2, '0')}:${String(paceSec).padStart(2, '0')}` : `${paceM}:${String(paceSec).padStart(2, '0')}`;
  const pace = `${clock} /${unit}`;
  const unitWord = unit === 'km' ? 'kilometre' : 'mile';
  const spokenPace = [
    paceH > 0 ? `${paceH} hour${paceH === 1 ? '' : 's'}` : '',
    paceM > 0 ? `${paceM} minute${paceM === 1 ? '' : 's'}` : '',
    paceSec > 0 || (paceH === 0 && paceM === 0) ? `${paceSec} second${paceSec === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return {
    speed,
    pace,
    text: `${speed} · ${pace}`,
    spoken: `${oneDecimal(perHour)} ${unit === 'km' ? 'kilometres per hour' : 'miles per hour'}, ${spokenPace} per ${unitWord}`,
  };
}

/**
 * How many rows a newly added exercise starts with: the library's own number when it has one (exercises.default_rows:
 * 1 for cardio, holds and warm-up drills, 3 for lifts), else one for cardio (a session; "+ Add interval" adds more)
 * and `requested` for anything else (the usual 3 sets). Never more than `requested`: the coach builder asks for 1 and
 * "+ Set" copies it.
 */
export function startingRows(trackingType: TrackingType, requested: number, libraryDefault?: number | null): number {
  const own = typeof libraryDefault === 'number' && libraryDefault >= 1 ? Math.round(libraryDefault) : null;
  return Math.min(requested, own ?? (isCardio(trackingType) ? 1 : requested));
}

/** The words a set table uses: "Session" / "+ Add interval" for cardio, "Sets" / "+ Add set" for everything else. */
export function rowWords(trackingType: TrackingType): { heading: string; add: string; one: string; many: string } {
  return isCardio(trackingType)
    ? { heading: 'Session', add: '+ Add interval', one: 'interval', many: 'intervals' }
    : { heading: 'Sets', add: '+ Add set', one: 'set', many: 'sets' };
}
