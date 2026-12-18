// Suggested send time for a reminder (P2a). Descriptive, not a prediction: the client's usual first-meal time minus
// 30 minutes (clamped 07:00-11:00) or usual workout completion minus 2 hours, moved out of quiet hours. All times are
// local wall-clock "HH:MM"; the caller converts them to an instant (zonedWallTimeToInstant).

import { median } from './stats';

export type SendTimeKind = 'meal' | 'workout';
export type SendTimeSource = 'first_meal' | 'workout_completion' | 'default';
export type SendTimeOpts = { quietStart: string; quietEnd: string; fallback: string };
export type SuggestedSendTime = { time: string; source: SendTimeSource; basis: { days: number; medianMinutes: number | null } };

const DAY = 1440;
const MEAL_MIN_DAYS = 3;
const MEAL_LEAD = 30;
const WORKOUT_LEAD = 120;
const WORKOUT_DEFAULT = '09:00';
/** Allowed send_minute range (06:00-21:00), same as the automation catalogue and the database check. */
export const SEND_MINUTE_MIN = 360;
export const SEND_MINUTE_MAX = 1260;
const CLAMP_LO = 7 * 60;
const CLAMP_HI = 11 * 60;

function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
}
function toTime(min: number): string {
  const m = ((Math.round(min) % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
function inQuiet(min: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? min >= start && min < end : min >= start || min < end;
}

export function suggestedSendTime(kind: SendTimeKind, localTimes: readonly string[], opts: SendTimeOpts): SuggestedSendTime {
  const qs = toMin(opts.quietStart);
  const qe = toMin(opts.quietEnd);
  const mins = localTimes.map(toMin);
  const med = median(mins);
  const days = mins.length;
  const finish = (minute: number, source: SendTimeSource, medianMinutes: number | null): SuggestedSendTime => {
    const clamp = (v: number) => Math.min(SEND_MINUTE_MAX, Math.max(SEND_MINUTE_MIN, v));
    const m = clamp(((Math.round(minute) % DAY) + DAY) % DAY);
    return { time: toTime(clamp(inQuiet(m, qs, qe) ? qe : m)), source, basis: { days, medianMinutes } };
  };

  if (kind === 'meal') {
    if (med === null || days < MEAL_MIN_DAYS) return finish(toMin(opts.fallback), 'default', med === null ? null : Math.round(med));
    return finish(Math.min(CLAMP_HI, Math.max(CLAMP_LO, med - MEAL_LEAD)), 'first_meal', Math.round(med));
  }
  if (med === null) return finish(toMin(WORKOUT_DEFAULT), 'default', null);
  return finish(med - WORKOUT_LEAD, 'workout_completion', Math.round(med));
}
