// N3 day status and the hint / praise cards (wording set B, owner 13 Dec 2026). Pure. Direction comes from the
// client's goal: lose or maintain = a little over gets an optional tweak, under is fine; gain = over is good news,
// under is the one to flag. Praise is for logged days only, has no cap and never mentions the body.

import type { GoalDirection } from '../nutrition/macro-calculator';
import { group } from './food';

/** A day is on track within this many kcal of its target, or within ON_TRACK_SHARE of it, whichever is larger. */
export const ON_TRACK_KCAL = 100;
export const ON_TRACK_SHARE = 0.05;
/** Suggestion cards (not praise) need this many logged days in the week. */
export const HINT_MIN_LOGGED_DAYS = 3;
/**
 * The "Under plan is fine" card (lose / maintain, under) needs this many logged days: one heavily under-logged day
 * must not read as a trend. Builder default 2 (owner 13 Dec to confirm); change it here only, the test follows it.
 */
export const UNDER_PLAN_MIN_LOGGED_DAYS = 2;
/** A coach's edited line: title and text length limits (database check is the same). */
export const WORDING_TITLE_MAX = 60;
export const WORDING_BODY_MAX = 280;

export type DayStatus = 'not_logged' | 'no_target' | 'on_track' | 'higher' | 'lower';
export type DayReading = {
  status: DayStatus;
  /** eaten minus target in kcal; null when not logged or no target. */
  diff: number | null;
  /** True when the goal says this day is the one to flag (lose / maintain: higher; gain: lower). */
  flagged: boolean;
};

export function onTrackWindow(target: number): number {
  return Math.max(ON_TRACK_KCAL, target * ON_TRACK_SHARE);
}

/** `eaten` null = nothing logged: "Not logged", never 0 kcal. */
export function classifyDay(eaten: number | null, target: number | null, goal: GoalDirection): DayReading {
  if (eaten === null || !Number.isFinite(eaten)) return { status: 'not_logged', diff: null, flagged: false };
  if (target === null || !Number.isFinite(target) || target <= 0) return { status: 'no_target', diff: null, flagged: false };
  const diff = eaten - target;
  if (Math.abs(diff) <= onTrackWindow(target)) return { status: 'on_track', diff, flagged: false };
  const higher = diff > 0;
  return { status: higher ? 'higher' : 'lower', diff, flagged: goal === 'gain' ? !higher : higher };
}

// ---- wording set B ----

export type FeedbackKey = 'praise_day' | 'praise_week' | 'over_lose' | 'under_lose' | 'over_gain' | 'under_gain';
/** praise = on target; reassure = good news, no action (needs Positive messages); hint = a suggestion (needs hints on). */
export type FeedbackKind = 'praise' | 'reassure' | 'hint';
export type FeedbackText = { title: string; body: string };

/** `{kcal}` = whole kcal of the gap, `{days}` = "3 days". */
export const WORDING_B: Record<FeedbackKey, FeedbackText & { kind: FeedbackKind }> = {
  praise_day: { kind: 'praise', title: 'Nailed it today', body: 'You landed within 100 kcal of your target.' },
  praise_week: { kind: 'praise', title: 'Right on plan this week', body: 'Nice consistency.' },
  over_lose: {
    kind: 'hint',
    title: 'Right on track',
    body: "{kcal} kcal above target across {days} is small. One day does not change your week. Keep following each day's target.",
  },
  under_lose: { kind: 'reassure', title: 'Under plan is fine', body: 'You are {kcal} kcal under plan on the days you logged. Nothing to change.' },
  over_gain: { kind: 'reassure', title: 'Ahead of plan, great', body: 'You are {kcal} kcal above target on the days you logged. Nothing to change.' },
  under_gain: {
    kind: 'hint',
    title: 'You have some calories left.',
    body: 'That is {kcal} kcal from earlier days. Eat your planned meals, and add a snack if you want one.',
  },
};

/** Words that never appear in nutrition copy (also used to check a coach's edited wording). */
export const BANNED_WORDS = [
  'fast',
  'fasting',
  'skip',
  'skipping',
  'skipped',
  'cheat',
  'cheating',
  'burn off',
  'earn',
  'make up for',
  'making up for',
  'compensate',
  'compensating',
  'punish',
  'punishment',
  'bad day',
  'guilt',
  'guilty',
  'restrict',
  'restricting',
  'restriction',
  'detox',
  'cleanse',
  'starve',
  'starving',
  'be good',
  'diet',
] as const;

/** The first banned word found in `text` (whole words, any case), or null. */
export function findBannedWord(text: string): string | null {
  const lower = text.toLowerCase().replace(/[’']/g, "'");
  for (const w of BANNED_WORDS) {
    if (new RegExp(`(^|[^a-z])${w.replaceAll(' ', '\\s+')}($|[^a-z])`).test(lower)) return w;
  }
  return null;
}

export type FeedbackDay = { eaten: number | null; target: number | null };
export type Feedback = FeedbackText & { key: FeedbackKey; kind: FeedbackKind };
/** A coach's per-client edits: any subset of the six lines. A missing line = wording B. */
export type FeedbackWording = Partial<Record<FeedbackKey, FeedbackText>>;
export type FeedbackOptions = {
  /** The coach's edited lines for this client, already checked (see validateWording). */
  wording?: FeedbackWording;
  /** Per-client "Positive messages" switch (default on). */
  positiveOn: boolean;
  /** Per-client "Show week hints" switch (default off). */
  hintsOn: boolean;
};

const fill = (t: string, kcal: number, days: number) =>
  t.replaceAll('{kcal}', group(Math.round(kcal))).replaceAll('{days}', `${days} ${days === 1 ? 'day' : 'days'}`);

/**
 * The card to show, or null. 'day' = one day (praise only: one day does not change the week); 'week' = the days
 * so far. Only logged days count. Not-logged days are never praised or hinted; a week needs HINT_MIN_LOGGED_DAYS
 * logged days for a suggestion.
 */
export function selectFeedback(scope: 'day' | 'week', days: readonly FeedbackDay[], goal: GoalDirection, opts: FeedbackOptions): Feedback | null {
  let eaten = 0;
  let target = 0;
  let logged = 0;
  for (const d of days) {
    if (d.eaten === null || d.target === null || !(d.target > 0)) continue;
    eaten += d.eaten;
    target += d.target;
    logged += 1;
  }
  if (logged === 0) return null;
  const reading = classifyDay(eaten, target, goal);
  let key: FeedbackKey | null = null;
  if (reading.status === 'on_track') key = scope === 'day' ? 'praise_day' : 'praise_week';
  else if (scope === 'week' && reading.diff !== null) {
    const over = reading.diff > 0;
    key = goal === 'gain' ? (over ? 'over_gain' : 'under_gain') : over ? 'over_lose' : 'under_lose';
  }
  if (key === null) return null;
  const w = WORDING_B[key];
  if (w.kind === 'hint' && (!opts.hintsOn || logged < HINT_MIN_LOGGED_DAYS)) return null;
  if (w.kind !== 'hint' && !opts.positiveOn) return null;
  if (key === 'under_lose' && logged < UNDER_PLAN_MIN_LOGGED_DAYS) return null;
  const gap = Math.abs(reading.diff ?? 0);
  // An edit that no longer passes the check (e.g. saved before the banned list grew) falls back to wording B.
  const edit = opts.wording?.[key];
  const t = edit && validateLine(edit) === null ? edit : w;
  return { key, kind: w.kind, title: t.title, body: fill(t.body, gap, logged) };
}

export const FEEDBACK_KEYS = Object.keys(WORDING_B) as FeedbackKey[];
export type WordingIssue = 'empty_title' | 'empty_body' | 'title_long' | 'body_long' | 'banned';

/** Trims space, tab, CR, LF, FF and VT only: exactly what the database's save_nutrition_wording trims. */
export const trimLine = (s: string): string => {
  const ws = ' \t\r\n\f\v';
  let a = 0;
  let b = s.length;
  while (a < b && ws.includes(s[a]!)) a++;
  while (b > a && ws.includes(s[b - 1]!)) b--;
  return s.slice(a, b);
};

/** Why a line cannot be saved (null = fine). Banned words are checked in the title and the text. */
export function validateLine(t: FeedbackText): { issue: WordingIssue; word?: string } | null {
  const title = trimLine(t.title);
  const body = trimLine(t.body);
  if (title === '') return { issue: 'empty_title' };
  if (body === '') return { issue: 'empty_body' };
  // Code points, like the database's char_length.
  if ([...title].length > WORDING_TITLE_MAX) return { issue: 'title_long' };
  if ([...body].length > WORDING_BODY_MAX) return { issue: 'body_long' };
  const word = findBannedWord(`${title} ${body}`);
  return word ? { issue: 'banned', word } : null;
}

/** Checks every edited line; returns the first problem per key. Unknown keys are dropped by `cleanWording`. */
export function validateWording(w: FeedbackWording): Partial<Record<FeedbackKey, { issue: WordingIssue; word?: string }>> {
  const out: Partial<Record<FeedbackKey, { issue: WordingIssue; word?: string }>> = {};
  for (const k of FEEDBACK_KEYS) {
    const t = w[k];
    const bad = t ? validateLine(t) : null;
    if (bad) out[k] = bad;
  }
  return out;
}

/** Parses a stored / sent wording object: known keys with string title and body only, trimmed. Never throws. */
export function cleanWording(raw: unknown): FeedbackWording {
  const out: FeedbackWording = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const k of FEEDBACK_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v !== 'object' || v === null) continue;
    const { title, body } = v as Record<string, unknown>;
    if (typeof title === 'string' && typeof body === 'string') out[k] = { title: trimLine(title), body: trimLine(body) };
  }
  return out;
}

/** Every text a client can see from this module, for the banned-word test. */
export function allFeedbackTexts(): string[] {
  return Object.values(WORDING_B).flatMap((w) => [w.title, w.body]);
}
