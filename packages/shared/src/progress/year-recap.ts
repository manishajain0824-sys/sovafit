// "Your <year>": the client's look back at the year just ended (phone app, every January; drawing
// feedback/2027-01-01-year-recap v1). Pure: the phone hands in the client's own finished logs and stickers, and gets
// back only numbers that are real. No year is written in here: the year comes from the phone's local date.
import { STICKERS } from '../awards/catalogue';
import { replayRecords } from '../awards/history';
import { loadStyleOf } from '../awards/load-style';
import { beatsWeight, logBests } from '../awards/prs';
import type { PersonalRecord } from '../awards/prs';
import { weekKey } from '../awards/streak';
import { addDays, localDateOf } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import { MONTHS_LONG } from '../dates/format';
import { liveExercises } from '../logs/flow';
import type { WorkoutLogDoc } from '../logs/schema';
import { formatTotalWeight } from '../units/units';
import type { Units } from '../units/units';
import { loadText, setText } from './heaviest';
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
    months[m] += 1;
    liftedByMonth[m] += kg;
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
    startedMonth: before.length === 0 ? monthOf(inYear[0].finishedAt as string) : null,
    liftedKg,
    liftedByMonth,
    prCount,
    jumps: biggestJumps(inYear, startRecords, endRecords, monthOf),
    streak: longestStreak(inYear, timeZone),
    stickers: yearStickers(input.stickers, y, dayOf, monthOf),
    favourite: favouriteExercise(inYear),
  };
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
    .map(({ gain: _gain, ...j }) => j);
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
  return { weeks: best.weeks, from: firstDays[0], to: lastDays[lastDays.length - 1] };
}

function yearStickers(stickers: readonly RecapSticker[], y: string, dayOf: (iso: string) => IsoDate, monthOf: (iso: string) => number): YearRecap['stickers'] {
  const earned = stickers
    .filter((s) => Number.isFinite(Date.parse(s.firstEarnedAt)) && dayOf(s.firstEarnedAt).slice(0, 4) === y)
    .sort((a, b) => Date.parse(a.firstEarnedAt) - Date.parse(b.firstEarnedAt) || a.key.localeCompare(b.key));
  if (earned.length === 0) return null;
  const first = earned[0];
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

export type RecapCard = 'workouts' | 'lifted' | 'prs' | 'streak' | 'stickers' | 'favourite' | 'share';

/** The cards in order: only those with a real number (no zero cards), then the share card. */
export function recapCards(r: YearRecap): RecapCard[] {
  const out: RecapCard[] = ['workouts'];
  if (hasLifted(r)) out.push('lifted');
  if (r.prCount > 0) out.push('prs');
  if (r.streak) out.push('streak');
  if (r.stickers) out.push('stickers');
  if (r.favourite) out.push('favourite');
  out.push('share');
  return out;
}

const hasLifted = (r: YearRecap) => Math.round(r.liftedKg) > 0;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const count = (n: number, one: string, many: string) => `${groupInt(n)} ${plural(n, one, many)}`;
const groupInt = (n: number) => formatTotalWeight(n, 'kg').replace(/ kg$/, '');
const month = (i: number) => MONTHS_LONG[i] ?? '';
/** The first month with the most, so a tie reads the earlier one. */
const topMonth = (vals: readonly number[]) => vals.reduce((best, v, i) => (v > vals[best] ? i : best), 0);
const dayMonth = (d: IsoDate) => `${Number(d.slice(8, 10))} ${month(Number(d.slice(5, 7)) - 1)}`;
const JUMP_LINES = ['', 'Your biggest jump:', 'Your two biggest jumps:', 'Your three biggest jumps:'];

export type RecapText = ReturnType<typeof recapText>;

/** Every card's words, in the viewer's units (kg or lb, rounded as the app rounds). */
export function recapText(r: YearRecap, units: Units) {
  const y = r.year;
  const active = r.months.filter((n) => n > 0).length;
  const busiest = topMonth(r.months);
  const workoutsLine =
    r.startedMonth !== null && r.workouts < 5
      ? `You started in ${month(r.startedMonth)}. A good start.`
      : r.workouts === 1
        ? `It was in ${month(busiest)}.`
        : active === 1
          ? `All of them in ${month(busiest)}.`
          : `Your busiest month was ${month(busiest)}, with ${r.months[busiest]}.`;
  const lifted = formatTotalWeight(r.liftedKg, units);
  const bigMonth = topMonth(r.liftedByMonth);
  const s = r.stickers;
  const f = r.favourite;
  return {
    title: `Your ${y}`,
    workouts: { big: groupInt(r.workouts), heading: `${plural(r.workouts, 'workout', 'workouts')} finished in ${y}`, line: workoutsLine },
    lifted: {
      value: lifted.replace(/ (kg|lb)$/, ''),
      unit: units,
      heading: `lifted in ${y}`,
      line: 'Every weight × reps you logged this year, added up.',
      month: month(bigMonth),
      monthValue: formatTotalWeight(r.liftedByMonth[bigMonth] ?? 0, units),
    },
    prs: {
      big: groupInt(r.prCount),
      heading: `${plural(r.prCount, 'personal best', 'personal bests')} in ${y}`,
      line: r.jumps.length > 0 ? JUMP_LINES[r.jumps.length] : null,
      rows: r.jumps.map((j) => {
        const style = loadStyleOf(j.name);
        return {
          name: j.name,
          value: setText({ weightKg: j.nowKg, reps: j.nowReps }, units, style),
          was: `Up from ${loadText(j.wasKg, units, style)}${j.wasMonth === null ? '' : ` in ${month(j.wasMonth)}`}`,
        };
      }),
    },
    streak: r.streak
      ? {
          big: String(r.streak.weeks),
          unit: 'weeks',
          heading: 'in a row with a workout',
          line: `From ${dayMonth(r.streak.from)} to ${dayMonth(r.streak.to)}.`,
          note: 'Counted the same way as the streak on Today.',
        }
      : null,
    stickers: s
      ? {
          big: groupInt(s.count),
          heading: `${plural(s.count, 'sticker', 'stickers')} earned in ${y}`,
          line:
            s.count === 1
              ? `It was the ${s.first.name}, in ${month(s.first.month)}.`
              : `${s.shiny > 0 ? `${s.shiny} of them shiny. ` : ''}Your first was the ${s.first.name}, in ${month(s.first.month)}.`,
        }
      : null,
    favourite: f
      ? {
          name: f.name,
          line: `You did it in ${count(f.workouts, 'workout', 'workouts')}${f.runnerUp && f.runnerUp.workouts >= f.workouts ? '' : ', more than any other'}.`,
          runnerUp: f.runnerUp ? `${f.runnerUp.name} · ${count(f.runnerUp.workouts, 'workout', 'workouts')}` : null,
        }
      : null,
  };
}

/** The one line on the offer and on the Progress card. */
export function recapSummary(r: YearRecap, units: Units): { offer: string; progress: string } {
  const parts = [count(r.workouts, 'workout', 'workouts')];
  if (r.prCount > 0) parts.push(count(r.prCount, 'personal best', 'personal bests'));
  if (r.stickers) parts.push(count(r.stickers.count, 'sticker', 'stickers'));
  if (parts.length === 1 && hasLifted(r)) parts.push(`${formatTotalWeight(r.liftedKg, units)} lifted`);
  const andList = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  const progress = parts.length > 2 ? `${parts.join(', ')}.` : `${andList}.`;
  return { offer: `${andList}. Take a look back at your year.`, progress };
}

/**
 * The picture "Save image" makes. Only the year's counts: never a name, photo, coach, body numbers, food, dates,
 * messages or place.
 */
export function recapShareCard(r: YearRecap, units: Units) {
  const cells = [{ value: groupInt(r.workouts), label: plural(r.workouts, 'workout', 'workouts') }];
  if (hasLifted(r)) cells.push({ value: formatTotalWeight(r.liftedKg, units), label: 'lifted' });
  if (r.streak) cells.push({ value: `${r.streak.weeks} weeks`, label: 'longest streak' });
  if (r.prCount > 0) cells.push({ value: groupInt(r.prCount), label: plural(r.prCount, 'personal best', 'personal bests') });
  return {
    title: `My ${r.year}`,
    pill: r.stickers ? count(r.stickers.count, 'sticker', 'stickers') : count(r.workouts, 'workout', 'workouts'),
    cells,
    favourite: r.favourite ? { name: r.favourite.name, times: r.favourite.workouts } : null,
    footer: r.favourite ? null : `Here’s to more in ${r.year + 1}.`,
    stickerKeys: r.stickers ? r.stickers.keys.slice(0, 2) : [],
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
  if (!Array.isArray(r.jumps) || r.startedMonth === undefined || r.streak === undefined || r.stickers === undefined || r.favourite === undefined) return null;
  return r as YearRecap;
}
