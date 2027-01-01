import { formatMetricValue, metricDefinition } from './catalogue';
import type { MetricRef } from './catalogue';
import { localDateOf } from '../dates/dates';
import { formatPlainDay, formatPlainDayInYear, nearDayWord } from '../dates/format';
import type { IsoDate } from '../dates/dates';
import type { Units } from '../units/units';

/** What a coach_notifications row says (migration 20261203100300_coach_notifications.sql). */
export type CoachNotificationKind = 'metric_logged' | 'metric_changed';

/** The bell's third kind: the client asks the coach logging their workout to hand it back (20261206100000). */
export const HAND_BACK_REQUEST = 'hand_back_request';

/** "Parv wants to log on their phone — Hand back" (the line is what the coach reads; the tap opens the session). */
export function handBackRequestLine(clientFirstName: string): string {
  return `${clientFirstName.trim() || 'A client'} wants to log on their phone — Hand back`;
}

/** Where a hand-back line leads: the planned workout's logging page, else the log's live view. */
export function handBackRequestHref(clientId: string, logId: string, workoutId: string | null): string {
  return workoutId ? `/clients/${clientId}/log/${workoutId}` : `/clients/${clientId}/logs/${logId}`;
}

/** The bell's fourth kind: the client swapped a planned workout (20261208950000_workout_swap_alternates.sql). */
export const WORKOUT_SWAPPED = 'workout_swapped';

/**
 * "Client A swapped Upper B – Pull for Zone 2 Cardio", or without the planned workout's name (gone),
 * "Client A swapped today's workout for Zone 2 Cardio".
 */
export function workoutSwappedLine(clientFirstName: string, plannedName: string | null, swapName: string): string {
  const who = clientFirstName.trim() || 'A client';
  const from = plannedName?.trim() ? plannedName.trim() : 'today’s workout';
  return `${who} swapped ${from} for ${swapName.trim() || 'another workout'}`;
}

/** Where a swap line leads: the client's Training tab (its calendar shows the "Swapped" tag). */
export const workoutSwappedHref = (clientId: string): string => `/clients/${clientId}/training`;

/** The bell's fifth kind: the client trained on a lower day of their zigzag week (20261218500000_energy_loop_settings.sql). */
export const EXTRA_WORKOUT_DAY = 'extra_workout_day';

/** "Sam trained on a lower day (Thu): Upper body". `onDate` is the client's local day. Neutral: no judgement words. */
export function extraWorkoutDayLine(clientFirstName: string, onDate: IsoDate, workoutName: string | null): string {
  const who = clientFirstName.trim() || 'A client';
  const day = formatPlainDay(onDate).split(' ')[0];
  const name = workoutName?.trim();
  return `${who} trained on a lower day (${day})${name ? `: ${name}` : ''}`;
}

/** Where the line leads: the client's Nutrition tab (the week plan, "Open energy week"). */
export const extraWorkoutDayHref = (clientId: string): string => `/clients/${clientId}/nutrition`;

/** The bell's sixth and seventh kinds (20261218700000_energy_day_alerts.sql): a client moved a higher day / had nothing logged on one. */
export const HIGH_DAY_MOVED = 'high_day_moved';
export const HIGH_DAY_MISSED = 'high_day_missed';

/** The bell's meal kind: the client swapped or picked a meal in their plan (n4_meal_plans migration). */
export const MEAL_PLAN_SWAPPED = 'meal_plan_swapped';

/** The bell's food notes kinds (20270101020100_food_notes_alert.sql): a client sent their food notes, or changed them. */
export const FOOD_NOTES_SENT = 'food_notes_sent';
export const FOOD_NOTES_CHANGED = 'food_notes_changed';

/** "Maya sent food notes". No diet or allergy answer is ever part of the line. */
export function foodNotesLine(clientFirstName: string, kind: typeof FOOD_NOTES_SENT | typeof FOOD_NOTES_CHANGED): string {
  const who = clientFirstName.trim() || 'A client';
  return kind === FOOD_NOTES_SENT ? `${who} sent food notes` : `${who} changed their food notes`;
}

/** Where the line leads: the client's Nutrition tab, whose first card is Food notes. */
export const foodNotesHref = (clientId: string): string => `/clients/${clientId}/nutrition`;

/** Every kind the bell's list can show; the badge counts only these so it never counts a line nobody can see. */
export const BELL_KINDS = [
  'metric_logged',
  'metric_changed',
  'nutrition_goal_changed',
  HAND_BACK_REQUEST,
  WORKOUT_SWAPPED,
  EXTRA_WORKOUT_DAY,
  HIGH_DAY_MOVED,
  HIGH_DAY_MISSED,
  MEAL_PLAN_SWAPPED,
  FOOD_NOTES_SENT,
  FOOD_NOTES_CHANGED,
] as const;

/** "Sam moved a higher day from Mon 14 Dec to Wed 16 Dec". Neutral. */
export function highDayMovedLine(clientFirstName: string, fromDate: IsoDate, onDate: IsoDate): string {
  const who = clientFirstName.trim() || 'A client';
  return `${who} moved a higher day from ${formatPlainDay(fromDate)} to ${formatPlainDay(onDate)}`;
}

/** "Sam had a higher day on Wed 16 Dec with nothing logged". "Not logged" wording, no blame. */
export function highDayMissedLine(clientFirstName: string, onDate: IsoDate): string {
  const who = clientFirstName.trim() || 'A client';
  return `${who} had a higher day on ${formatPlainDay(onDate)} with nothing logged`;
}

/** Where both lines lead: the client's Nutrition tab (the week plan). */
export const highDayHref = (clientId: string): string => `/clients/${clientId}/nutrition`;

/** "Client A swapped Lunch: Chicken bowl" (`swapName` is stored as "Slot: meal chosen"). */
export function mealPlanSwappedLine(clientFirstName: string, swapName: string): string {
  return `${clientFirstName.trim() || 'A client'} swapped ${swapName.trim() || 'a meal'}`;
}

/** Where a meal swap line leads: the client's Nutrition tab. */
export const mealPlanSwappedHref = (clientId: string): string => `/clients/${clientId}/nutrition`;

/**
 * One bell line: "Maya logged Hips 38.2 in" or "Maya changed Hips to 38.4 in". `value` is in stored units (cm, kg, %,
 * own label) and shows in the viewer's units.
 */
export function coachNotificationLine(
  n: { kind: CoachNotificationKind; clientFirstName: string; metric: MetricRef; value: number },
  units: Units,
): string {
  const who = n.clientFirstName.trim() || 'A client';
  const label = metricDefinition(n.metric).label;
  const value = formatMetricValue(n.metric, n.value, units);
  return n.kind === 'metric_changed' ? `${who} changed ${label} to ${value}` : `${who} logged ${label} ${value}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "1 minute ago", "5 minutes ago", "2 hours ago" (no abbreviations, rule 22). */
function agoWords(n: number, unit: 'minute' | 'hour'): string {
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}

/**
 * When a notification came in: "Just now" (under a minute), "5 minutes ago", "2 hours ago" (under a day), "Yesterday" (the
 * previous calendar day in `timeZone`), else that day ("Fri 27 Nov", with the year when it isn't this year). An
 * invalid time gives "". `timeZone` defaults to the viewer's own; pass the viewer's zone on a server.
 */
export function notificationWhen(createdAt: string, now: Date, timeZone?: string): string {
  const at = Date.parse(createdAt);
  if (Number.isNaN(at)) return '';
  const ms = Math.max(0, now.getTime() - at);
  if (ms < MINUTE) return 'Just now';
  if (ms < HOUR) return agoWords(Math.floor(ms / MINUTE), 'minute');
  if (ms < DAY) return agoWords(Math.floor(ms / HOUR), 'hour');
  const day = localDateOf(createdAt, timeZone);
  const today = localDateOf(now, timeZone);
  const near = nearDayWord(day, today);
  if (near === 'yesterday') return 'Yesterday';
  // A day or more ago yet still today only on a day the clocks go back.
  if (near === 'today') return agoWords(Math.floor(ms / HOUR), 'hour');
  return formatPlainDayInYear(day, today);
}

