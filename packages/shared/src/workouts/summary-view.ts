import type { WorkoutLogDoc } from '../logs/schema';
import { loadStyleOf } from '../awards/load-style';
import { bestText, exerciseTallies, previousComparableLog, type ExerciseTally } from '../progress/recap';
import type { UnitsLike } from '../units/units';
import { compareWithLastSession, type CompareOptions, type CompareStatus, type LastSessionCompare, type SessionTotalCompare } from './session-compare';

// The Workout Summary's view model (painter P6): every number comes from the shared compareWithLastSession; this file only
// picks the headline variant, the words and the bar sizes. Pure, so it is unit tested.

export type SummaryTone = 'stronger' | 'steady';

export type SummaryHeroView = {
  tone: SummaryTone;
  /** "Stronger session" or "Steady session". */
  headline: string;
  sentence: string;
  /** "6/8" in the ring and the ring's fill, 0 to 1. */
  ringText: string;
  ringFraction: number;
};

export type StatsView = { label: string; value: string; changeText: string; changeTone: 'up' | 'down' | 'same' | 'none' };

/** The Total load compare card: left value, right two bars (heights in px, This time the tallest or equal). */
export type CompareBar = { label: 'Last time' | 'This time'; valueText: string; height: number; stub: boolean };
export type CompareCardView = {
  title: string;
  valueText: string;
  percentText: string | null;
  bars: [CompareBar, CompareBar];
  firstTimeNote: string | null;
};

export type ExerciseRowView = {
  exerciseId: string;
  name: string;
  /** "Last 71 lb × 8" (compared) or "Best 35 lb × 10" (first time). */
  detail: string;
  status: CompareStatus;
  pill: string;
  /** This time as a share of the larger of the two, 0 to 1 (a first time fills the bar). */
  fill: number;
  heaviestYet: boolean;
  /** The tag's words when they are not "Heaviest yet": an assisted exercise's best is the least help ("Least help yet"). */
  yetText?: string;
};

/** A first time (no past workout to compare): the total as the screen's main number, in place of the comparison cards. */
export type BigTotalView = { valueText: string; caption: 'total weight lifted' | 'total reps' };

export type SummaryView = {
  /** False while the earlier workouts are unknown (loading, no signal): nothing is compared and no "First time" is claimed. */
  known: boolean;
  hero: SummaryHeroView | null;
  stats: StatsView | null;
  compare: CompareCardView | null;
  rows: ExerciseRowView[];
  /** Set only for a known first time with a total. A shared workout's view sets it like the author's; the community card still draws the comparison cards. */
  firstTotal?: BigTotalView | null;
};

export const BAR_MAX_HEIGHT = 80;
const BAR_MIN_HEIGHT = 6;

/** Stronger: at least half of the measured exercises went up, none of it bought with a lower total. Everything else is Steady. */
export function summaryTone(c: LastSessionCompare): SummaryTone {
  const { count, total } = c.improved;
  if (!c.hasPrevious || total === 0 || count === 0) return 'steady';
  if (c.total?.tone === 'down') return 'steady';
  return count * 2 >= total ? 'stronger' : 'steady';
}

const measureWord = (t: SessionTotalCompare | null): string => (t?.metric === 'reps' ? 'total reps' : 'total volume');

/** The plain sentence under the headline; positive and neutral in every variant. */
export function summarySentence(c: LastSessionCompare, tone: SummaryTone): string {
  if (!c.hasPrevious) return 'This is your first time doing this workout. Next time you’ll see how it compares.';
  if (tone === 'steady') {
    const same = c.exercises.filter((e) => e.status === 'same').length;
    return same * 2 >= c.improved.total ? 'You matched last time on most exercises. Steady work builds strength.' : 'Steady work builds strength.';
  }
  const { count, total } = c.improved;
  const up =
    c.total?.tone === 'up' && c.total.percentText ? ` and increased ${measureWord(c.total)} by ${c.total.percentText.replace(/^\+/, '')}` : '';
  return `You improved ${count} of ${total} exercises${up}.`;
}

export function summaryHero(c: LastSessionCompare): SummaryHeroView | null {
  if (c.improved.total === 0) return null;
  const tone = summaryTone(c);
  return {
    tone,
    headline: tone === 'stronger' ? 'Stronger session' : 'Steady session',
    sentence: summarySentence(c, tone),
    // Nothing to compare with the first time: no "0/8 improved".
    ringText: c.hasPrevious ? c.improved.text : '—',
    ringFraction: c.hasPrevious ? c.improved.count / c.improved.total : 0,
  };
}

/** Total volume (or reps) and its change since last time; "Same" for 0%. */
export function summaryStats(c: LastSessionCompare, known: boolean): StatsView | null {
  const t = c.total;
  if (!t) return null;
  const label = t.metric === 'reps' ? 'Total reps' : 'Total volume';
  if (!known || t.percentText === null || t.tone === null) return { label, value: t.thisTime.text, changeText: '—', changeTone: 'none' };
  return { label, value: t.thisTime.text, changeText: t.tone === 'same' ? 'Same' : t.percentText, changeTone: t.tone };
}

export function compareCard(c: LastSessionCompare, known: boolean): CompareCardView | null {
  const t = c.total;
  if (!t) return null;
  const max = Math.max(t.current, t.previous ?? 0);
  const px = (v: number) => Math.max(BAR_MIN_HEIGHT, Math.round((v / max) * BAR_MAX_HEIGHT));
  const last: CompareBar =
    known && t.previous !== null && t.lastTime
      ? { label: 'Last time', valueText: t.lastTime.text, height: px(t.previous), stub: false }
      : { label: 'Last time', valueText: '—', height: BAR_MIN_HEIGHT, stub: true };
  return {
    title: t.metric === 'reps' ? 'Total reps' : 'Total load',
    valueText: t.thisTime.text,
    percentText: known && t.tone === 'up' ? t.percentText : null,
    bars: [last, { label: 'This time', valueText: t.thisTime.text, height: px(t.current), stub: false }],
    firstTimeNote: known && !c.hasPrevious ? 'First time · next time you’ll see the change' : null,
  };
}

export function exerciseRows(
  c: LastSessionCompare,
  log: WorkoutLogDoc,
  last: WorkoutLogDoc | null,
  units: UnitsLike,
  known: boolean,
): ExerciseRowView[] {
  return exerciseRowsFromTallies(c, exerciseTallies(log), last ? exerciseTallies(last) : new Map(), units, known);
}

/** The rows from the two sides' tallies (a shared workout card stores those instead of the logs). */
export function exerciseRowsFromTallies(
  c: LastSessionCompare,
  now: ReadonlyMap<string, ExerciseTally>,
  before: ReadonlyMap<string, ExerciseTally>,
  units: UnitsLike,
  known: boolean,
): ExerciseRowView[] {
  return c.exercises.map((e) => {
    const prevTally = before.get(e.exerciseId);
    const curTally = now.get(e.exerciseId);
    const detail =
      known && e.status !== 'first' && prevTally ? `Last ${bestText(prevTally, units)}` : curTally ? `Best ${bestText(curTally, units)}` : '';
    const max = Math.max(e.current, e.previous ?? 0);
    return {
      exerciseId: e.exerciseId,
      name: e.name,
      detail,
      status: e.status,
      pill: known ? e.text : '',
      fill: known && e.previous !== null && max > 0 ? e.current / max : 1,
      heaviestYet: e.heaviestYet,
      ...(e.heaviestYet && loadStyleOf(e.name) === 'assisted' ? { yetText: 'Least help yet' } : {}),
    };
  });
}

export function firstTotal(c: LastSessionCompare, known: boolean): BigTotalView | null {
  const t = c.total;
  if (!known || c.hasPrevious || !t) return null;
  return { valueText: t.thisTime.text, caption: t.metric === 'reps' ? 'total reps' : 'total weight lifted' };
}

/**
 * The whole summary from a finished log and the client's earlier finished logs (null: not known yet). The earlier log is the
 * last time this workout was done (previousComparableLog).
 */
export function buildSummaryView(
  log: WorkoutLogDoc,
  earlier: readonly WorkoutLogDoc[] | null,
  units: UnitsLike,
  options: CompareOptions = {},
): SummaryView {
  const known = earlier !== null;
  const last = earlier ? previousComparableLog(log, earlier) : null;
  const compare = compareWithLastSession(log, last, units, options);
  return {
    known,
    hero: known ? summaryHero(compare) : null,
    stats: summaryStats(compare, known),
    compare: compareCard(compare, known),
    rows: exerciseRows(compare, log, last, units, known),
    firstTotal: firstTotal(compare, known),
  };
}
