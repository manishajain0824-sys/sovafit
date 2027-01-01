// "Your <year>": the client's look back at the year just ended (phone app, every January; drawing
// feedback/2027-01-01-year-recap v1). Pure: the phone hands in the client's own finished logs and stickers, and gets
// back only numbers that are real. No year is written in here: the year comes from the phone's local date.
import { STICKERS } from '../awards/catalogue';
import { replayRecords } from '../awards/history';
import { loadStyleOf } from '../awards/load-style';
import { beatsWeight, logBests } from '../awards/prs';
import type { PersonalRecord } from '../awards/prs';
import { weekKey } from '../awards/streak';
import { addDays, diffDays, localDateOf, startOfWeek, zonedParts } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import { MONTHS_LONG } from '../dates/format';
import { liveExercises } from '../logs/flow';
import type { WorkoutLogDoc } from '../logs/schema';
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
  /** Weeks from the first week trained in the year (or the year's first week, for a client who trained before it). */
  spanWeeks: number;
  /** Workouts by local start time. */
  starts: { before9: number; from19: number; morning: number; afternoon: number; evening: number };
  /** A break of 6+ weeks in the year, then 10+ workouts after it. */
  comeback: boolean;
};

const MIN_STREAK_WEEKS = 2;
const MIN_FAVOURITE_WORKOUTS = 3;
const MAX_JUMPS = 3;

const finishedMs = (l: WorkoutLogDoc) => Date.parse(l.finishedAt ?? '');

export function yearRecap(input: YearRecapInput): YearRecap | null {
  const { year, timeZone } = input;
  const y = String(year);
  const dayOf = (iso: string) => localDateOf(iso, timeZone);
  const done = input.logs
    .filter((l) => l.status === 'completed' && l.finishedAt !== null && Number.isFinite(finishedMs(l)))
    .sort((a, b) => finishedMs(a) - finishedMs(b) || a.id.localeCompare(b.id));
  const before = done.filter((l) => dayOf(l.finishedAt as string).slice(0, 4) < y);
  const inYear = done.filter((l) => dayOf(l.finishedAt as string).slice(0, 4) === y);
  if (inYear.length === 0) return null;
  const monthOf = (iso: string) => Number(dayOf(iso).slice(5, 7)) - 1;

  const months = new Array<number>(12).fill(0);
  const liftedByMonth = new Array<number>(12).fill(0);
  let liftedKg = 0;
  for (const l of inYear) {
    const m = monthOf(l.finishedAt as string);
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
    startedMonth: before.length === 0 ? monthOf(inYear[0]?.finishedAt as string) : null,
    liftedKg,
    liftedByMonth,
    prCount,
    jumps: biggestJumps(inYear, startRecords, endRecords, monthOf),
    streak: longestStreak(inYear, timeZone),
    stickers: yearStickers(input.stickers, y, dayOf, monthOf),
    favourite: favouriteExercise(inYear),
    ...weekGrid(year, inYear, timeZone, before.length > 0),
    starts: startTimes(inYear, timeZone),
    comeback: cameBack(inYear, dayOf),
  };
}

const COMEBACK_GAP_DAYS = 42;
const COMEBACK_AFTER = 10;

function weekGrid(year: number, inYear: readonly WorkoutLogDoc[], timeZone: string, trainedBefore: boolean): Pick<YearRecap, 'weeks' | 'spanWeeks'> {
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
  const from = trainedBefore || firstTrained < 0 ? 0 : firstTrained;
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
  const days = inYear.map((l) => dayOf(l.finishedAt as string));
  for (let i = 1; i < days.length; i += 1) {
    if (diffDays(days[i - 1] as IsoDate, days[i] as IsoDate) >= COMEBACK_GAP_DAYS && days.length - i >= COMEBACK_AFTER) return true;
  }
  return false;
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
      if (r.kind === 'heaviest' && !firstInYear.has(r.exerciseId)) firstInYear.set(r.exerciseId, { kg: r.valueKg, month: monthOf(l.finishedAt as string) });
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
        const n = e.sets.filter((s) => s.completedAt !== null && s.setType !== 'warmup').length;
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

export type RecapCard = 'intro' | 'workouts' | 'lifted' | 'prs' | 'streak' | 'stickers' | 'favourite' | 'personality' | 'goal' | 'share';

/** The cards in order: only those with a real number (no zero cards). The goal and the share card close every recap. */
export function recapCards(r: YearRecap): RecapCard[] {
  const out: RecapCard[] = ['intro', 'workouts'];
  if (hasLifted(r)) out.push('lifted');
  if (r.prCount > 0) out.push('prs');
  if (r.streak) out.push('streak');
  if (r.stickers) out.push('stickers');
  if (r.favourite) out.push('favourite');
  if (trainingPersonality(r)) out.push('personality');
  out.push('goal', 'share');
  return out;
}

export type PersonalityKey = 'record' | 'steady' | 'early' | 'night' | 'comeback' | 'allround';
export type Personality = { key: PersonalityKey; name: string; sticker: string };

const PERSONALITIES: Record<PersonalityKey, Omit<Personality, 'key'>> = {
  record: { name: 'Record Breaker', sticker: 'lion' },
  steady: { name: 'Steady One', sticker: 'giant-tortoise' },
  early: { name: 'Early Bird', sticker: 'hummingbird' },
  night: { name: 'Night Owl', sticker: 'red-fox' },
  comeback: { name: 'Comeback', sticker: 'phoenix' },
  allround: { name: 'All-Rounder', sticker: 'bull' },
};

/** Needs this many workouts in the year, or the personality card is left out. */
export const PERSONALITY_MIN_WORKOUTS = 10;

/** The first rule that matches (drawing v2 notes), worked out on the phone; null under 10 workouts. */
export function trainingPersonality(r: YearRecap): Personality | null {
  const w = r.workouts;
  if (w < PERSONALITY_MIN_WORKOUTS) return null;
  const key: PersonalityKey =
    r.prCount * 5 >= w
      ? 'record'
      : r.spanWeeks > 0 && trainedWeeks(r) >= 0.75 * r.spanWeeks
        ? 'steady'
        : r.starts.before9 * 2 >= w
          ? 'early'
          : r.starts.from19 * 2 >= w
            ? 'night'
            : r.comeback
              ? 'comeback'
              : 'allround';
  return { key, ...PERSONALITIES[key] };
}

const trainedWeeks = (r: YearRecap) => [...r.weeks].filter((c) => c !== 'n').length;

/** One family car, for the comparison (kg and lb each a round number, written on the card). */
export const CAR = { kg: 1500, lb: 3300 } as const;

/** Lifted, in cars (rounded), or null under 2 cars: the comparison is left out. */
export function recapCars(r: YearRecap, units: Units): number | null {
  const n = Math.round(units === 'lb' ? r.liftedKg / KG_PER_LB / CAR.lb : r.liftedKg / CAR.kg);
  return n >= 2 ? n : null;
}

/** Workouts a week, to 1 decimal, over the weeks since the client started in the year. */
export function perWeek(r: YearRecap): number {
  return r.spanWeeks > 0 ? Math.round((r.workouts / r.spanWeeks) * 10) / 10 : r.workouts;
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
  const pace = goal >= 52 ? `About ${Math.round(goal / 52)} a week.` : goal === 12 ? 'One a month.' : `About ${Math.round((goal / 12) * 10) / 10} a month.`;
  if (goal === 12 && lastYear < 12) return 'One a month. Build from here.';
  const than = goal > lastYear ? `A bit more than this year’s ${groupInt(lastYear)}. ` : goal === lastYear ? 'The same as this year. ' : '';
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
const JUMP_LINES = ['', 'Your biggest jump:', 'Your two biggest jumps:', 'Your three biggest jumps:'];
/** A weight's number as shown ("120", "187.5"), so differences add up on screen. */
const shownNumber = (kg: number, units: Units) => Number(formatWeight(kg, units).replace(/[^\d.]/g, ''));
const TIME_OF_DAY = { morning: 'Mostly mornings', afternoon: 'Mostly afternoons', evening: 'Mostly evenings' } as const;

export type RecapText = ReturnType<typeof recapText>;

/**
 * Every card's words, in the viewer's units (kg or lb, rounded as the app rounds). A heading is two parts: `heading`
 * and the `accent` after it (copper in the drawing).
 */
export function recapText(r: YearRecap, units: Units) {
  const y = r.year;
  const active = r.months.filter((n) => n > 0).length;
  const busiest = topMonth(r.months);
  const lifted = formatTotalWeight(r.liftedKg, units);
  const cars = recapCars(r, units);
  const s = r.stickers;
  const f = r.favourite;
  const pers = trainingPersonality(r);
  const pw = perWeek(r);
  const trained = trainedWeeks(r);
  const goal = suggestedGoal(r.workouts);
  const tod = (['morning', 'afternoon', 'evening'] as const).reduce((a, b) => (r.starts[b] > r.starts[a] ? b : a));
  const personalityLine: Record<PersonalityKey, string> = {
    record: `${count(r.prCount, 'personal best', 'personal bests')} in ${count(r.workouts, 'workout', 'workouts')}. You keep raising the bar.`,
    steady: `You showed up in ${trained} of ${r.spanWeeks} weeks. Slow and steady gets strong.`,
    early: `${r.starts.before9} of your ${r.workouts} workouts started before 9:00. First thing, done.`,
    night: `${r.starts.from19} of your ${r.workouts} workouts started after 19:00. The evening is yours.`,
    comeback: 'You took a break, then came back for 10 or more workouts. That’s the hard part.',
    allround: 'A bit of everything, all year. Balance is a strength.',
  };
  return {
    title: `Your ${y}`,
    intro: {
      kicker: 'Your year in Sovafit',
      year: String(y),
      line: s && r.workouts >= PERSONALITY_MIN_WORKOUTS
        ? `${count(r.workouts, 'workout', 'workouts')}, ${count(s.count, 'sticker', 'stickers')} and one new you.`
        : r.workouts < PERSONALITY_MIN_WORKOUTS
          ? `${count(r.workouts, 'workout', 'workouts')}. A real start.`
          : `${count(r.workouts, 'workout', 'workouts')} and one new you.`,
      note: 'Only you see this. Worked out on your phone.',
    },
    workouts: {
      kicker: 'Workouts',
      big: groupInt(r.workouts),
      heading: `${plural(r.workouts, 'workout', 'workouts')} finished.`,
      accent: r.workouts >= PERSONALITY_MIN_WORKOUTS ? `That’s ${pw} a week.` : 'Every one counts.',
      line:
        r.startedMonth !== null && r.workouts < 5
          ? `You started in ${month(r.startedMonth)}.`
          : r.workouts === 1
            ? `It was in ${month(busiest)}.`
            : active === 1
              ? `All of them in ${month(busiest)}.`
              : `${month(busiest)} was your biggest month: ${r.months[busiest]}.`,
      months: r.months,
      topMonth: busiest,
    },
    lifted: {
      kicker: 'Total lifted',
      value: lifted.replace(/ (kg|lb)$/, ''),
      unit: units,
      heading: cars ? 'That’s about' : r.startedMonth !== null ? 'lifted in your first weeks.' : `lifted in ${y}.`,
      accent: cars ? `${groupInt(cars)} cars.` : null,
      line: cars
        ? `One car = ${formatTotalWeight(units === 'lb' ? CAR.lb * KG_PER_LB : CAR.kg, units)}, a typical family car. Every weight × rep you logged, added up.`
        : 'Every weight × rep you logged, added up.',
      cars,
    },
    prs: {
      kicker: 'Personal bests',
      big: groupInt(r.prCount),
      heading: r.prCount === 1 ? 'time you beat' : 'times you beat',
      accent: 'your old self.',
      line: r.jumps.length > 0 ? JUMP_LINES[r.jumps.length] : null,
      rows: r.jumps.map((j) => {
        const style = loadStyleOf(j.name);
        const gain = shownNumber(j.nowKg, units) - shownNumber(j.wasKg, units);
        return {
          name: j.name,
          gain: `+${formatWeight(gain * (units === 'lb' ? KG_PER_LB : 1), units)}`,
          fromTo: `${loadText(j.wasKg, units, style).replace(/ (kg|lb)$/, '')} → ${loadText(j.nowKg, units, style)}`,
        };
      }),
    },
    streak: r.streak
      ? {
          kicker: 'Longest streak',
          big: String(r.streak.weeks),
          unit: 'weeks',
          heading: 'in a row, with a workout',
          accent: 'every week.',
          line: `${dayMonth(r.streak.from)} to ${dayMonth(r.streak.to)}. You trained in ${trained} of ${r.weeks.length} weeks.`,
          legend: ['a week you trained', 'your streak'] as const,
          weeks: r.weeks,
        }
      : null,
    stickers: s
      ? {
          kicker: 'Stickers',
          big: groupInt(s.count),
          heading: s.shiny > 0 ? `${plural(s.count, 'sticker', 'stickers')} for your zoo,` : `${plural(s.count, 'sticker', 'stickers')} for your zoo.`,
          accent: s.shiny > 0 ? (s.count === 1 ? 'and it’s shiny.' : `${s.shiny} of them shiny.`) : null,
          line: s.count === 1 ? `It’s the ${s.first.name}, from ${month(s.first.month)}.` : `The first one: ${s.first.name}, in ${month(s.first.month)}.`,
          keys: s.keys.slice(0, 5),
        }
      : null,
    favourite: f
      ? {
          kicker: 'Your favourite',
          big: groupInt(f.workouts),
          unit: 'times',
          name: f.name,
          line: `${f.runnerUp && f.runnerUp.workouts >= f.workouts ? 'In as many workouts as anything else.' : 'In more workouts than anything else.'}${f.runnerUp ? ` Runner-up: ${f.runnerUp.name}, ${groupInt(f.runnerUp.workouts)}.` : ''}`,
        }
      : null,
    personality: pers
      ? {
          kicker: 'Your training personality',
          heading: 'The',
          accent: pers.name,
          line: personalityLine[pers.key],
          chips: [TIME_OF_DAY[tod], `${pw} a week`],
          sticker: pers.sticker,
        }
      : null,
    goal: {
      kicker: `Next up: ${y + 1}`,
      heading: 'Set yourself',
      accent: 'a goal?',
      suggested: goal,
      unit: `workouts in ${y + 1}`,
      save: 'Set my goal',
      skip: 'Not now',
      fine: 'Saved on this phone only. It shows in Progress; your coach doesn’t see it.',
    },
    share: {
      kicker: 'That was your year',
      save: 'Save image',
      fine: 'No name, photos, body numbers or dates on it. It goes to Photos; share it from there.',
    },
  };
}

/** The offer sheet and the Progress card. */
export function recapSummary(r: YearRecap, units: Units) {
  const pers = trainingPersonality(r);
  const cars = recapCars(r, units);
  const cards = recapCards(r).length;
  const offerParts = [count(r.workouts, 'workout', 'workouts')];
  if (r.prCount > 0) offerParts.push(count(r.prCount, 'personal best', 'personal bests'));
  if (pers) offerParts.push('one training personality');
  const lifted = cars ? `${groupInt(cars)} cars lifted` : hasLifted(r) ? `${formatTotalWeight(r.liftedKg, units)} lifted` : null;
  const progress = pers
    ? [count(r.workouts, 'workout', 'workouts'), lifted, `The ${pers.name}`].filter(Boolean).join(' · ')
    : `${[count(r.workouts, 'workout', 'workouts'), lifted].filter(Boolean).join(', ')}.`;
  return {
    offer: {
      kicker: 'Ready for you',
      heading: `Your ${r.year},`,
      accent: `in ${cards} cards.`,
      line: `${offerParts.join(', ')}. About a minute.`,
      watch: 'Watch my year',
      later: 'Later',
      fine: 'Only you see it. It stays in Progress until 31 January.',
    },
    progress: { kicker: 'Until 31 January', title: `Your ${r.year}`, line: progress, watch: 'Watch my year' },
    /** The sticker on the offer and the Progress card: the personality's, else the year's first, else none. */
    sticker: pers?.sticker ?? r.stickers?.first.key ?? null,
  };
}

/**
 * The poster "Save image" makes (1080 × 1350, one look in Light and Dark). Only the year's counts: never a name,
 * photo, coach, body numbers, food, dates, messages or place.
 */
export function recapShareCard(r: YearRecap, units: Units) {
  const pers = trainingPersonality(r);
  const cars = recapCars(r, units);
  const cells: Array<{ value: string; label: string }> = [];
  if (hasLifted(r)) cells.push({ value: formatTotalWeight(r.liftedKg, units), label: cars ? `lifted · about ${groupInt(cars)} cars` : 'lifted' });
  if (r.streak) cells.push({ value: `${r.streak.weeks} weeks`, label: 'longest streak' });
  if (r.prCount > 0) cells.push({ value: groupInt(r.prCount), label: plural(r.prCount, 'personal best', 'personal bests') });
  if (r.stickers) cells.push({ value: groupInt(r.stickers.count), label: plural(r.stickers.count, 'sticker', 'stickers') });
  const fav = r.favourite ? `${r.favourite.name} ×${r.favourite.workouts}` : null;
  const pill = [pers ? `The ${pers.name}` : null, fav].filter(Boolean).join(' · ') || `Here’s to more in ${r.year + 1}`;
  return {
    brand: 'Sovafit',
    title: `MY ${r.year}`,
    big: groupInt(r.workouts),
    bigLabel: plural(r.workouts, 'workout', 'workouts'),
    cells,
    pill,
    weeks: r.weeks,
    stickerKeys: [pers?.sticker, r.stickers?.first.key].filter((k): k is string => !!k).slice(0, 2),
  };
}

export type RecapShareCard = ReturnType<typeof recapShareCard>;

/** The saved copy, or null when it is not a recap (an old shape or a broken write). */
export function parseYearRecap(raw: unknown): YearRecap | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Partial<YearRecap>;
  const nums = (a: unknown) => Array.isArray(a) && a.length === 12 && a.every((n) => typeof n === 'number');
  if (typeof r.year !== 'number' || typeof r.workouts !== 'number' || r.workouts < 1) return null;
  if (!nums(r.months) || !nums(r.liftedByMonth) || typeof r.liftedKg !== 'number' || typeof r.prCount !== 'number') return null;
  if (typeof r.weeks !== 'string' || typeof r.spanWeeks !== 'number' || typeof r.starts !== 'object' || typeof r.comeback !== 'boolean') return null;
  if (!Array.isArray(r.jumps) || r.startedMonth === undefined || r.streak === undefined || r.stickers === undefined || r.favourite === undefined) return null;
  return r as YearRecap;
}
