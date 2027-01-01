// "Your <year>": the client's look back at the year just ended (phone app, every January; drawing
// feedback/2027-01-01-year-recap v4, "The climb"). Pure: the phone hands in the client's own finished logs and stickers, and gets
// back only numbers that are real. No year is written in here: the year comes from the phone's local date.
import { COVERAGE_GROUP_CHIP, coverageGroupOf } from '../anatomy/exercise-muscles';
import { STICKERS } from '../awards/catalogue';
import { animalAmount } from '../awards/ladder';
import { replayRecords } from '../awards/history';
import { loadStyleOf } from '../awards/load-style';
import { beatsWeight, logBests } from '../awards/prs';
import type { PersonalRecord } from '../awards/prs';
import { weekKey } from '../awards/streak';
import { addDays, diffDays, localDateOf, startOfWeek, zonedParts } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import { MONTHS_LONG } from '../dates/format';
import { liveExercises } from '../logs/flow';
import { logDurationS } from '../logs/summary';
import type { WorkoutLogDoc } from '../logs/schema';
import type { MuscleChip } from '../exercises/search';
import { KG_PER_LB, formatTotalWeight, formatWeight, groupThousands } from '../units/units';
import type { Units } from '../units/units';
import { loadText } from './heaviest';
import { totalOf } from './recap';

/** The last day of January the recap is offered and kept on Progress. */
const LAST_DAY = 31;

/** The year to look back on, on this local date: last year, only in January; null otherwise. */
export function recapYearOn(today: IsoDate): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  if (!m) return null;
  if (Number(m[2]) !== 1 || Number(m[3]) > LAST_DAY) return null;
  return Number(m[1]) - 1;
}

/**
 * Whether to offer the recap now: in January, once a year. On 1 January it waits for the Happy New Year greeting to
 * close (the greeting plays that day only); on any later January day it is offered when the app opens.
 */
export function recapOfferDue(p: { today: IsoDate; greetingClosed: boolean; offeredYear: number | null }): boolean {
  const year = recapYearOn(p.today);
  if (year === null || p.offeredYear === year) return false;
  return p.today.endsWith('-01-01') ? p.greetingClosed : true;
}

export type RecapSticker = { key: string; shiny: boolean; firstEarnedAt: string };

export type YearRecapInput = {
  year: number;
  /** The client's zone (safeTimeZone): a workout counts in the year of its local finish day. */
  timeZone: string;
  /** The client's own finished logs: the year and everything before it (for the personal-best baselines). */
  logs: readonly WorkoutLogDoc[];
  stickers: readonly RecapSticker[];
  /** Each exercise's first primary muscle (the exercises table), for the muscle split. Missing = not counted. */
  muscles?: Readonly<Record<string, string | null>>;
};

export type RecapJump = { name: string; nowKg: number; nowReps: number; wasKg: number; wasMonth: number | null };

/** Only numbers, in kg, with no words: stored on the phone as is, and worded in the viewer's units by recapText. */
export type YearRecap = {
  year: number;
  workouts: number;
  /** Workouts per local month, January first. */
  months: number[];
  /** The month of the client's first workout ever, when it was in this year. */
  startedMonth: number | null;
  /** The local day of the first workout in the year. Shown on screen only, never on a saved picture. */
  firstDay: IsoDate;
  /** Time trained: each workout start to finish, at most 3 hours each (seconds). */
  trainedS: number;
  liftedKg: number;
  liftedByMonth: number[];
  prCount: number;
  /** Up to three, most weight added first. */
  jumps: RecapJump[];
  streak: { weeks: number; from: IsoDate; to: IsoDate } | null;
  stickers: { count: number; shiny: number; keys: string[]; first: { key: string; name: string; month: number } } | null;
  favourite: { name: string; workouts: number; runnerUp: { name: string; workouts: number } | null } | null;
  /**
   * The year week by week (Mondays from the week of 1 January to the week of 31 December): n = no workout,
   * y = trained, s = part of the longest streak.
   */
  weeks: string;
  /** Weeks from the client's first week trained in the year to the year's last (a mid-year joiner is not penalised). */
  spanWeeks: number;
  /** The top three muscle groups by share of sets (percent), or null under 30 sets with a known muscle. */
  muscles: Array<{ group: MuscleChip; pct: number }> | null;
  /** Workouts by local start time. */
  starts: { before9: number; from19: number; morning: number; afternoon: number; evening: number };
  /** A break of 6+ weeks in the year, then 10+ workouts after it. */
  comeback: boolean;
};

const MIN_STREAK_WEEKS = 2;
const MIN_FAVOURITE_WORKOUTS = 3;
const MAX_JUMPS = 3;

/** A workout left open longer than this counts as this long. */
const MAX_WORKOUT_S = 3 * 3600;

const finishedMs = (l: WorkoutLogDoc) => Date.parse(l.finishedAt ?? '');

export function yearRecap(input: YearRecapInput): YearRecap | null {
  const { year, timeZone } = input;
  const y = String(year);
  const dayOf = (iso: string) => localDateOf(iso, timeZone);
  const done = input.logs
    .filter((l) => l.status === 'completed' && l.finishedAt !== null && Number.isFinite(finishedMs(l)))
    .sort((a, b) => finishedMs(a) - finishedMs(b) || a.id.localeCompare(b.id));
  // A workout belongs to the year (and month) of its local start day.
  const before = done.filter((l) => dayOf(l.startedAt).slice(0, 4) < y);
  const inYear = done.filter((l) => dayOf(l.startedAt).slice(0, 4) === y);
  if (inYear.length === 0) return null;
  const monthOf = (iso: string) => Number(dayOf(iso).slice(5, 7)) - 1;
  const firstStart = inYear.reduce((min, l) => (Date.parse(l.startedAt) < Date.parse(min) ? l.startedAt : min), inYear[0]?.startedAt ?? '');

  const months = new Array<number>(12).fill(0);
  const liftedByMonth = new Array<number>(12).fill(0);
  let liftedKg = 0;
  for (const l of inYear) {
    const m = monthOf(l.startedAt);
    const kg = totalOf(l, 'load');
    months[m] = (months[m] ?? 0) + 1;
    liftedByMonth[m] = (liftedByMonth[m] ?? 0) + kg;
    liftedKg += kg;
  }

  // Personal bests: replayed over the whole history up to the year's end, the same way the awards count them.
  const upToEnd = [...before, ...inYear];
  const { records: endRecords, prs } = replayRecords(upToEnd);
  const prCount = inYear.reduce((n, l) => n + (prs.get(l.id)?.length ?? 0), 0);
  const startRecords = replayRecords(before).records;

  return {
    year,
    workouts: inYear.length,
    months,
    startedMonth: before.length === 0 ? monthOf(firstStart) : null,
    firstDay: dayOf(firstStart),
    trainedS: inYear.reduce((n, l) => n + Math.min(MAX_WORKOUT_S, logDurationS(l)), 0),
    liftedKg,
    liftedByMonth,
    prCount,
    jumps: biggestJumps(inYear, startRecords, endRecords, monthOf),
    streak: longestStreak(inYear, timeZone),
    stickers: yearStickers(input.stickers, y, dayOf, monthOf),
    favourite: favouriteExercise(inYear),
    ...weekGrid(year, inYear, timeZone),
    starts: startTimes(inYear, timeZone),
    comeback: cameBack(inYear, dayOf),
    muscles: muscleSplit(inYear, input.muscles ?? {}),
  };
}

const COMEBACK_GAP_DAYS = 42;
const COMEBACK_AFTER = 10;

function weekGrid(year: number, inYear: readonly WorkoutLogDoc[], timeZone: string): Pick<YearRecap, 'weeks' | 'spanWeeks'> {
  const first = startOfWeek(`${year}-01-01`);
  const last = startOfWeek(`${year}-12-31`);
  const trained = new Set(inYear.flatMap((l) => [weekKey(l.startedAt, timeZone), weekKey(l.finishedAt as string, timeZone)]));
  const streak = longestStreak(inYear, timeZone);
  const inStreak = (w: IsoDate) => streak !== null && w >= startOfWeek(streak.from) && w <= startOfWeek(streak.to);
  let weeks = '';
  let firstTrained = -1;
  for (let w = first, i = 0; w <= last; w = addDays(w, 7), i += 1) {
    const t = trained.has(w);
    if (t && firstTrained < 0) firstTrained = i;
    weeks += inStreak(w) ? 's' : t ? 'y' : 'n';
  }
  const from = Math.max(0, firstTrained);
  return { weeks, spanWeeks: weeks.length - from };
}

function startTimes(inYear: readonly WorkoutLogDoc[], timeZone: string): YearRecap['starts'] {
  const out = { before9: 0, from19: 0, morning: 0, afternoon: 0, evening: 0 };
  for (const l of inYear) {
    const h = zonedParts(l.startedAt, timeZone).hour;
    if (h < 9) out.before9 += 1;
    if (h >= 19) out.from19 += 1;
    if (h < 12) out.morning += 1;
    else if (h < 17) out.afternoon += 1;
    else out.evening += 1;
  }
  return out;
}

function cameBack(inYear: readonly WorkoutLogDoc[], dayOf: (iso: string) => IsoDate): boolean {
  const days = inYear.map((l) => dayOf(l.startedAt));
  for (let i = 1; i < days.length; i += 1) {
    if (diffDays(days[i - 1] as IsoDate, days[i] as IsoDate) >= COMEBACK_GAP_DAYS && days.length - i >= COMEBACK_AFTER) return true;
  }
  return false;
}

/** The muscle split needs this many sets with a known muscle. */
const MIN_MUSCLE_SETS = 30;

const doneSets = (e: { sets: ReadonlyArray<{ completedAt: string | null; setType: string }> }) => e.sets.filter((s) => s.completedAt !== null && s.setType !== 'warmup').length;

function muscleSplit(inYear: readonly WorkoutLogDoc[], muscles: Readonly<Record<string, string | null>>): YearRecap['muscles'] {
  const tally = new Map<MuscleChip, number>();
  let total = 0;
  for (const l of inYear) {
    for (const b of l.blocks) {
      for (const { exercise: e } of liveExercises(b)) {
        const m = muscles[e.exerciseId];
        const g = m ? coverageGroupOf(m) : null;
        const n = doneSets(e);
        if (!g || n === 0) continue;
        const chip = COVERAGE_GROUP_CHIP[g];
        tally.set(chip, (tally.get(chip) ?? 0) + n);
        total += n;
      }
    }
  }
  if (total < MIN_MUSCLE_SETS) return null;
  return [...tally]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([group, n]) => ({ group, pct: Math.round((n / total) * 100) }));
}

const heaviestBy = (records: readonly PersonalRecord[]) => new Map(records.filter((r) => r.kind === 'heaviest').map((r) => [r.exerciseId, r]));

/** The latest name each exercise was logged under. */
function latestNames(logs: readonly WorkoutLogDoc[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const l of logs) for (const b of l.blocks) for (const { exercise: e } of liveExercises(b)) names.set(e.exerciseId, e.exerciseName);
  return names;
}

/**
 * Best weight at the year's end against the best before the year. An exercise first done this year compares with
 * its first logged weight (and says which month). Assisted lifts have no heaviest record, so never show here.
 */
function biggestJumps(
  inYear: readonly WorkoutLogDoc[],
  start: readonly PersonalRecord[],
  end: readonly PersonalRecord[],
  monthOf: (iso: string) => number,
): RecapJump[] {
  const was = heaviestBy(start);
  const firstInYear = new Map<string, { kg: number; month: number }>();
  for (const l of inYear) {
    for (const r of logBests(l)) {
      if (r.kind === 'heaviest' && !firstInYear.has(r.exerciseId)) firstInYear.set(r.exerciseId, { kg: r.valueKg, month: monthOf(l.startedAt) });
    }
  }
  const names = latestNames(inYear);
  const out: Array<RecapJump & { gain: number }> = [];
  for (const [id, now] of heaviestBy(end)) {
    const name = names.get(id);
    if (!name || now.reps === null) continue;
    const old = was.get(id);
    const first = firstInYear.get(id);
    const base = old ? { kg: old.valueKg, month: null } : first ? { kg: first.kg, month: first.month } : null;
    if (!base || !beatsWeight(now.valueKg, base.kg)) continue;
    out.push({ name, nowKg: now.valueKg, nowReps: now.reps, wasKg: base.kg, wasMonth: base.month, gain: now.valueKg - base.kg });
  }
  return out
    .sort((a, b) => b.gain - a.gain || a.name.localeCompare(b.name))
    .slice(0, MAX_JUMPS)
    .map((j): RecapJump => ({ name: j.name, nowKg: j.nowKg, nowReps: j.nowReps, wasKg: j.wasKg, wasMonth: j.wasMonth }));
}

/**
 * Longest run of weeks in a row with a workout, counted like the streak on Today (a workout counts for the week it
 * started and the week it finished), using only the year's workouts. From its first workout day to its last.
 */
function longestStreak(inYear: readonly WorkoutLogDoc[], timeZone: string): YearRecap['streak'] {
  const days = new Map<IsoDate, IsoDate[]>();
  for (const l of inYear) {
    for (const at of [l.startedAt, l.finishedAt as string]) {
      const w = weekKey(at, timeZone);
      days.set(w, [...(days.get(w) ?? []), localDateOf(at, timeZone)]);
    }
  }
  let best: { weeks: number; first: IsoDate; last: IsoDate } | null = null;
  for (const w of [...days.keys()].sort()) {
    if (days.has(addDays(w, -7))) continue;
    let n = 0;
    let last = w;
    for (let d = w; days.has(d); d = addDays(d, 7)) {
      n += 1;
      last = d;
    }
    if (!best || n > best.weeks) best = { weeks: n, first: w, last };
  }
  if (!best || best.weeks < MIN_STREAK_WEEKS) return null;
  const firstDays = (days.get(best.first) ?? []).sort();
  const lastDays = (days.get(best.last) ?? []).sort();
  return { weeks: best.weeks, from: firstDays[0] ?? best.first, to: lastDays[lastDays.length - 1] ?? best.last };
}

function yearStickers(stickers: readonly RecapSticker[], y: string, dayOf: (iso: string) => IsoDate, monthOf: (iso: string) => number): YearRecap['stickers'] {
  const earned = stickers
    .filter((s) => Number.isFinite(Date.parse(s.firstEarnedAt)) && dayOf(s.firstEarnedAt).slice(0, 4) === y)
    .sort((a, b) => Date.parse(a.firstEarnedAt) - Date.parse(b.firstEarnedAt) || a.key.localeCompare(b.key));
  const first = earned[0];
  if (!first) return null;
  return {
    count: earned.length,
    shiny: earned.filter((s) => s.shiny).length,
    keys: earned.map((s) => s.key),
    first: { key: first.key, name: STICKERS.find((d) => d.key === first.key)?.name ?? 'sticker', month: monthOf(first.firstEarnedAt) },
  };
}

/** Most workouts with at least one ticked set of it; a tie goes to more sets, then the name. */
function favouriteExercise(inYear: readonly WorkoutLogDoc[]): YearRecap['favourite'] {
  const tally = new Map<string, { workouts: number; sets: number }>();
  for (const l of inYear) {
    const sets = new Map<string, number>();
    for (const b of l.blocks) {
      for (const { exercise: e } of liveExercises(b)) {
        const n = doneSets(e);
        if (n > 0) sets.set(e.exerciseId, (sets.get(e.exerciseId) ?? 0) + n);
      }
    }
    for (const [id, n] of sets) {
      const t = tally.get(id) ?? { workouts: 0, sets: 0 };
      tally.set(id, { workouts: t.workouts + 1, sets: t.sets + n });
    }
  }
  const names = latestNames(inYear);
  const ranked = [...tally]
    .map(([id, t]) => ({ name: names.get(id) ?? '', ...t }))
    .filter((t) => t.name.trim() !== '')
    .sort((a, b) => b.workouts - a.workouts || b.sets - a.sets || a.name.localeCompare(b.name));
  const [top, next] = ranked;
  if (!top || top.workouts < MIN_FAVOURITE_WORKOUTS) return null;
  return { name: top.name, workouts: top.workouts, runnerUp: next ? { name: next.name, workouts: next.workouts } : null };
}

export type RecapStage = 'base' | 'trail' | 'streak' | 'hours' | 'carried' | 'bests' | 'goto' | 'strong' | 'finds' | 'goal' | 'summit' | 'animal' | 'card';

const STAGE_TITLES: Record<RecapStage, string> = {
  base: 'Base camp',
  trail: 'The trail',
  streak: 'Steady pace',
  hours: 'Time on the mountain',
  carried: 'What you carried',
  bests: 'New heights',
  goto: 'Your go-to',
  strong: 'Your strong side',
  finds: 'Trail finds',
  goal: 'Next peak',
  summit: 'The summit',
  animal: 'Your trail animal',
  card: 'Your trail card',
};

/** The hours stage needs at least this many hours. */
const MIN_HOURS = 5;
const hoursOf = (r: YearRecap) => Math.round(r.trainedS / 3600);

/**
 * The story in order (drawing v3): only stages with a real number (no zero stages), then the goal, then the summit
 * and the trail animal (10+ workouts), then the trail card. The story waits on the goal and the trail card.
 */
export function recapStages(r: YearRecap): RecapStage[] {
  const out: RecapStage[] = ['base', 'trail'];
  if (r.streak) out.push('streak');
  if (hoursOf(r) >= MIN_HOURS) out.push('hours');
  if (hasLifted(r)) out.push('carried');
  if (r.prCount > 0) out.push('bests');
  if (r.favourite) out.push('goto');
  if (r.muscles) out.push('strong');
  if (r.stickers) out.push('finds');
  out.push('goal');
  if (trailAnimal(r)) out.push('summit', 'animal');
  out.push('card');
  return out;
}

/** The stages the trail bar counts: the trail card is a stage of its own only when there is no animal before it. */
export function barStages(stages: readonly RecapStage[]): RecapStage[] {
  return stages.filter((s) => s !== 'card' || !stages.includes('animal'));
}

export type TrailAnimalKey = 'record' | 'steady' | 'early' | 'night' | 'comeback' | 'allround';
/** `mascot` names the picture (the app's one lookup table, components/year-recap/mascots.ts). */
export type TrailAnimal = { key: TrailAnimalKey; name: string; short: string; style: string; mascot: string; why: string };

// Sova's six friends (owner-approved mascots, 1 Jan 2027), one per training style. Never a sticker.
const ANIMALS: Record<TrailAnimalKey, { short: string; style: string; mascot: string }> = {
  record: { short: 'Boulder', style: 'the Heavy Lifter', mascot: 'heavy-lifter' },
  steady: { short: 'Tally', style: 'the Streak Keeper', mascot: 'streak-keeper' },
  early: { short: 'Pip', style: 'the Early Bird', mascot: 'early-bird' },
  night: { short: 'Nox', style: 'the Night Trainer', mascot: 'night-trainer' },
  comeback: { short: 'Rally', style: 'the Comeback', mascot: 'comeback' },
  allround: { short: 'Kit', style: 'the All-rounder', mascot: 'all-rounder' },
};

/** Needs this many workouts in the year; under it the trail card is "First Steps" with the owl. */
export const ANIMAL_MIN_WORKOUTS = 10;

const pct = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** The first rule that matches (drawing v3 notes), worked out on the phone; null under 10 workouts. */
export function trailAnimal(r: YearRecap): TrailAnimal | null {
  const w = r.workouts;
  if (w < ANIMAL_MIN_WORKOUTS) return null;
  const trained = trainedWeeks(r);
  const key: TrailAnimalKey =
    r.prCount * 5 >= w
      ? 'record'
      : r.spanWeeks > 0 && trained >= 0.75 * r.spanWeeks
        ? 'steady'
        : r.starts.before9 * 2 >= w
          ? 'early'
          : r.starts.from19 * 2 >= w
            ? 'night'
            : r.comeback
              ? 'comeback'
              : 'allround';
  const why: Record<TrailAnimalKey, string> = {
    record: `${groupInt(r.prCount)} personal bests in ${groupInt(w)} workouts. Always raising the bar.`,
    steady: `${trained} of ${r.spanWeeks} weeks on the trail. A new mark, week after week.`,
    early: `${pct(r.starts.before9, w)} of your workouts started before 9:00. Up with the sun.`,
    night: `${pct(r.starts.from19, w)} of your workouts started from 19:00 on. The evening trail is yours.`,
    comeback: 'After a long break, you came back and kept climbing.',
    allround: 'A bit of everything, all year. At home on any trail.',
  };
  const a = ANIMALS[key];
  return { key, name: `${a.short} ${a.style}`, ...a, why: why[key] };
}

const trainedWeeks = (r: YearRecap) => [...r.weeks].filter((c) => c !== 'n').length;

/** The comparison: the hippo of the lift ladder (awards/catalogue.ts), with its weight written on the stage. */
export const HIPPO = { kg: STICKERS.find((d) => d.key === 'hippo')?.weightKg ?? 1500, sticker: 'hippo' } as const;

/** Lifted, in hippos as the lift ladder words them ("123", "2.4"), or null under 2: the comparison is left out. */
export function hipposLifted(r: YearRecap): string | null {
  const multiple = r.liftedKg / HIPPO.kg;
  return multiple >= 2 ? animalAmount(multiple, 'Hippo').count : null;
}

/** Next year's suggested goal: 5% more, rounded up to 10, at least 12 (one a month). */
export function suggestedGoal(lastYear: number): number {
  return Math.max(12, Math.ceil((lastYear * 1.05) / 10) * 10);
}

/** What − and + change the goal by: 2 under 20, else 10. Never below 2. */
export function stepGoal(goal: number, dir: 1 | -1): number {
  const step = goal < 20 || (dir === -1 && goal <= 20) ? 2 : 10;
  return Math.min(999, Math.max(2, goal + dir * step));
}

export function goalLine(goal: number, lastYear: number): string {
  if (goal === 12 && lastYear < 12) return 'One a month. A good next step.';
  const pace = goal >= 52 ? `About ${Math.round(goal / 52)} a week.` : goal === 12 ? 'One a month.' : `About ${Math.round((goal / 12) * 10) / 10} a month.`;
  const than = goal > lastYear ? `A little above this year’s ${groupInt(lastYear)}. ` : goal === lastYear ? 'The same as this year. ' : '';
  return `${than}${pace}`;
}

/** The goal row on Progress: "2027 goal: 150 workouts", "6 done", and how full the bar is (0–1). */
export function goalProgress(goal: { year: number; workouts: number }, done: number) {
  return {
    title: `${goal.year} goal: ${count(goal.workouts, 'workout', 'workouts')}`,
    sub: `${groupInt(done)} done · on this phone only`,
    fraction: goal.workouts > 0 ? Math.min(1, done / goal.workouts) : 0,
  };
}

/** A saved goal, or null when it is not one. */
export function parseRecapGoal(raw: unknown): { year: number; workouts: number } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const g = raw as { year?: unknown; workouts?: unknown };
  return typeof g.year === 'number' && Number.isInteger(g.workouts) && (g.workouts as number) > 0 ? { year: g.year, workouts: g.workouts as number } : null;
}

const hasLifted = (r: YearRecap) => Math.round(r.liftedKg) > 0;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const count = (n: number, one: string, many: string) => `${groupInt(n)} ${plural(n, one, many)}`;
const groupInt = (n: number) => groupThousands(String(Math.round(n)));
const month = (i: number) => MONTHS_LONG[i] ?? '';
/** The first month with the most, so a tie reads the earlier one. */
const topMonth = (vals: readonly number[]) => vals.reduce((best, v, i) => (v > (vals[best] ?? 0) ? i : best), 0);
const dayMonth = (d: IsoDate) => `${Number(d.slice(8, 10))} ${month(Number(d.slice(5, 7)) - 1)}`;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekday = (d: IsoDate) => WEEKDAYS[new Date(`${d}T12:00:00Z`).getUTCDay()] ?? '';
const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const spelled = (n: number) => WORDS[n] ?? groupInt(n);
/** A weight's number as shown ("120", "187.5"), so differences add up on screen. */
const shownNumber = (kg: number, units: Units) => Number(formatWeight(kg, units).replace(/[^\d.]/g, ''));
/** The hippo's weight, rounded to 100 ("1,500 kg", "3,300 lb"). */
const hippoWeight = (units: Units) => `${groupInt(Math.round((units === 'lb' ? HIPPO.kg / KG_PER_LB : HIPPO.kg) / 100) * 100)} ${units}`;
/** The stage marker: altitude while climbing, "Next peak" for a short year's goal, "Summit" at the end. */
const ALT_STEP_M = 400;
/** Two parts of a name: all but the last word, and the last word (copper in the drawing). */
export type RecapWords = ReturnType<typeof recapWords>;

/**
 * Every stage's words, in the viewer's units (kg or lb, rounded as the app rounds). A heading is two parts:
 * `heading` and the `accent` after it (copper in the drawing). `saved…` replace words with a date on saved pictures.
 */
export function recapWords(r: YearRecap, units: Units) {
  const y = r.year;
  const w = r.workouts;
  const few = w < ANIMAL_MIN_WORKOUTS;
  const busiest = topMonth(r.months);
  const lifted = formatTotalWeight(r.liftedKg, units);
  const hippos = hipposLifted(r);
  const animal = trailAnimal(r);
  const hours = hoursOf(r);
  const days = Math.floor(hours / 24);
  const week = Math.floor(diffDays(startOfWeek(`${y}-01-01`), startOfWeek(r.firstDay)) / 7) + 1;
  const trained = trainedWeeks(r);
  const stages = recapStages(r);
  const marker = (stage: RecapStage) => {
    if (stage === 'summit' || stage === 'animal' || stage === 'card') return 'Summit';
    if (stage === 'goal' && few) return 'Next peak';
    return `${groupInt(ALT_STEP_M * (stages.indexOf(stage) + 1))} m`;
  };
  const stickers = r.stickers;
  const fav = r.favourite;
  const perWorkout = Math.round(r.trainedS / 60 / w);
  const summitParts = [count(w, 'workout', 'workouts'), hours >= MIN_HOURS ? `${groupInt(hours)} hours` : null, r.prCount > 0 ? count(r.prCount, 'new height', 'new heights') : null];
  return {
    title: `Your ${y}`,
    stage: STAGE_TITLES,
    marker,
    base: {
      kicker: `Your first workout of ${y}:`,
      heading: weekday(r.firstDay),
      accent: dayMonth(r.firstDay),
      line: week === 1 ? 'Boots on, first week. You planted the flag early.' : r.startedMonth !== null ? 'Your very first workout. The climb began.' : 'Boots on. The climb began.',
      // The saved picture has no date: the week of the year instead.
      saved: { kicker: 'The climb began in', heading: `Week ${week}`, accent: `of ${y}`, line: 'Boots on. Base camp reached.' },
    },
    trail: {
      heading: !few ? 'You built a whole' : r.startedMonth !== null ? 'You reached the trail' : 'You kept a foot',
      accent: !few ? 'mountain range.' : r.startedMonth !== null ? `in ${month(r.startedMonth)}.` : 'on the trail.',
      big: groupInt(w),
      unit: plural(w, 'workout', 'workouts'),
      line: !few ? `${month(busiest)} was your highest peak:` : null,
      bold: !few ? String(r.months[busiest] ?? 0) : null,
      months: r.months,
      top: busiest,
    },
    streak: r.streak
      ? {
          heading: 'You kept showing up.',
          big: groupInt(trained),
          unit: `of ${r.spanWeeks} weeks`,
          line: trained === r.spanWeeks ? 'Every single week since your first workout.' : trained >= 0.75 * r.spanWeeks ? 'Every week since your first workout, nearly.' : 'Week after week, since your first workout.',
          chip: `Longest run: ${count(r.streak.weeks, 'week', 'weeks')} in a row`,
          stones: r.streak.weeks,
        }
      : null,
    hours: {
      heading: days >= 1 ? 'That’s about' : 'Hours on',
      accent: days >= 1 ? count(days, 'full day', 'full days') : 'the mountain.',
      after: days >= 1 ? ' on the mountain.' : '',
      days,
      big: groupInt(hours),
      unit: plural(hours, 'hour', 'hours'),
      line: `About ${perWorkout} minutes a workout.`,
      bold: `${perWorkout} minutes`,
    },
    carried: {
      // With 2+ hippos the hippo count is the hero; otherwise the weight itself.
      heading: hippos ? 'You carried about' : 'Quite a backpack',
      accent: hippos ? 'hippos.' : 'you carried.',
      big: hippos ?? lifted.replace(/ (kg|lb)$/, ''),
      unit: hippos ? null : units,
      sticker: hippos ? HIPPO.sticker : null,
      line: hippos ? `${lifted} lifted in all. One hippo = ${hippoWeight(units)}, like the hippo in your lift ladder.` : 'All your weight × reps, added up.',
    },
    bests: {
      heading: 'You kept finding',
      accent: 'new heights.',
      big: groupInt(r.prCount),
      unit: plural(r.prCount, 'personal best', 'personal bests'),
      rows: r.jumps.slice(0, 2).map((j) => {
        const style = loadStyleOf(j.name);
        const gain = shownNumber(j.nowKg, units) - shownNumber(j.wasKg, units);
        return {
          name: j.name,
          gain: `+${formatWeight(gain * (units === 'lb' ? KG_PER_LB : 1), units)}`,
          fromTo: `${loadText(j.wasKg, units, style).replace(/ (kg|lb)$/, '')} → ${loadText(j.nowKg, units, style)}`,
        };
      }),
    },
    goto: fav
      ? {
          kicker: `Your go-to, in ${count(fav.workouts, 'workout', 'workouts')}:`,
          name: fav.name,
          line: fav.runnerUp ? `Runner-up: ${fav.runnerUp.name}, ${groupInt(fav.runnerUp.workouts)}.` : null,
        }
      : null,
    strong: r.muscles
      ? {
          heading: `${r.muscles[0]?.group ?? ''} did the`,
          accent: 'heavy climbing.',
          rows: r.muscles,
          line: 'Share of all your sets, by muscle group.',
        }
      : null,
    finds: {
      heading: 'Friends you met',
      accent: 'on the way.',
      big: groupInt(stickers?.count ?? 0),
      unit: plural(stickers?.count ?? 0, 'sticker', 'stickers'),
      keys: stickers?.keys.slice(0, 5) ?? [],
      line: !stickers
        ? ''
        : stickers.count === 1
          ? `${stickers.first.name}, in ${month(stickers.first.month)}.`
          : `${stickers.shiny > 0 ? `${groupInt(stickers.shiny)} of them shiny. ` : ''}The first: ${stickers.first.name}, in ${month(stickers.first.month)}.`,
    },
    goal: {
      heading: 'Pick your next peak',
      accent: `for ${y + 1}.`,
      nextYear: y + 1,
      suggested: suggestedGoal(w),
      unit: `workouts in ${y + 1}`,
      set: 'Set my goal',
      skip: 'Not now',
      fine: 'Saved on this phone only and shown in Progress. Your coach doesn’t see it. The story waits here.',
    },
    summit: {
      heading: 'Summit reached.',
      accent: `${y}, done.`,
      line: `${summitParts.filter(Boolean).join(', ')}.`,
      next: 'Meet your trail animal',
    },
    animal: animal
      ? {
          kicker: 'On the mountain, you are…',
          heading: `${animal.short},`,
          accent: `${animal.style}.`,
          mascot: animal.mascot,
          line: animal.why,
          locked: '? ? ?',
          lockedLine: 'Reveal in a moment',
          fine: 'Just for this story. It isn’t a sticker and doesn’t go in your zoo.',
        }
      : null,
  };
}

/**
 * The trail card (the last screen and its saved picture): the year, the real numbers, the animal and the Sovafit
 * logo. Never a name, photos, coach, body numbers, food, dates or place.
 */
export function recapTrailCard(r: YearRecap, units: Units) {
  const animal = trailAnimal(r);
  const hippos = hipposLifted(r);
  const hours = hoursOf(r);
  const cells: Array<{ value: string; label: string }> = [{ value: groupInt(r.workouts), label: 'WORKOUTS' }];
  if (r.streak) cells.push({ value: `${trainedWeeks(r)} of ${r.spanWeeks}`, label: 'WEEKS TRAINED' });
  if (hasLifted(r)) cells.push({ value: formatTotalWeight(r.liftedKg, units), label: hippos ? `LIFTED · ≈ ${hippos} HIPPOS` : 'LIFTED' });
  if (r.prCount > 0) cells.push({ value: groupInt(r.prCount), label: plural(r.prCount, 'PERSONAL BEST', 'PERSONAL BESTS') });
  if (hours >= MIN_HOURS) cells.push({ value: `${groupInt(hours)} h`, label: 'ON THE MOUNTAIN' });
  if (r.stickers) cells.push({ value: groupInt(r.stickers.count), label: plural(r.stickers.count, 'STICKER', 'STICKERS') });
  return {
    kicker: `${animal ? 'My trail animal' : 'Trail starter'} · ${r.year}`,
    name: animal?.name ?? 'First Steps',
    about: animal?.why ?? `${spelled(r.workouts)} ${plural(r.workouts, 'workout', 'workouts')} in. The owl saves you a spot at base camp.`,
    mascot: animal?.mascot ?? null,
    cells,
    brand: 'Sovafit',
    footer: `MY ${r.year} CLIMB`,
    savedNote: animal ? 'A look-alike for my year, not a sticker.' : null,
    site: 'sovafit.app',
  };
}

export type RecapTrailCard = ReturnType<typeof recapTrailCard>;

/** The offer after the New Year greeting, the story's intro and the Progress card (January only). */
export function recapSummary(r: YearRecap) {
  const y = r.year;
  const animal = trailAnimal(r);
  return {
    offer: {
      heading: `Your ${y} climb`,
      accent: 'is ready.',
      line: 'A one-minute story of your year, told by your coach owl.',
      start: 'Start the climb',
      later: 'Later',
      fine: 'Only you see it. It stays in Progress until 31 January.',
    },
    intro: {
      chip: String(y),
      chipText: 'Your year in Sovafit',
      heading: 'The climb',
      accent: 'you made.',
      line: 'Your coach owl walks you through it. About a minute.',
      start: 'Start the climb',
    },
    progress: {
      chip: 'Until 31 Jan',
      chipText: 'Replay',
      title: `Your ${y} climb`,
      line: `${animal?.name ?? 'First Steps'} · ${count(r.workouts, 'workout', 'workouts')}`,
      watch: 'Watch again',
    },
  };
}

/** The saved copy, or null when it is not a recap (an old shape or a broken write). */
export function parseYearRecap(raw: unknown): YearRecap | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Partial<YearRecap>;
  const nums = (a: unknown) => Array.isArray(a) && a.length === 12 && a.every((n) => typeof n === 'number');
  if (typeof r.year !== 'number' || typeof r.workouts !== 'number' || r.workouts < 1) return null;
  if (typeof r.firstDay !== 'string' || typeof r.trainedS !== 'number' || r.muscles === undefined) return null;
  if (!nums(r.months) || !nums(r.liftedByMonth) || typeof r.liftedKg !== 'number' || typeof r.prCount !== 'number') return null;
  if (typeof r.weeks !== 'string' || typeof r.spanWeeks !== 'number' || typeof r.starts !== 'object' || typeof r.comeback !== 'boolean') return null;
  if (!Array.isArray(r.jumps) || r.startedMonth === undefined || r.streak === undefined || r.stickers === undefined || r.favourite === undefined) return null;
  return r as YearRecap;
}
