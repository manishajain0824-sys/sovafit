import { heavierLift } from '../awards/prs';
import type { ChartRange } from '../body/series';
import { addDays, diffDays, startOfWeek } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import { MONTHS_SHORT, formatPlainDayInYear, formatPlainDayMonthInYear } from '../dates/format';
import { formatWeight } from '../units/units';
import type { Units } from '../units/units';
import { bestE1rmOf, loadText, setText } from './heaviest';
import type { HeaviestSession, LoadStyle } from './heaviest';

/**
 * The coach site's Strength exercise chart (approved 26 Dec 2026): with a few sessions in the period every session is
 * a dot; with many, one dot for the best session of each week, month or 3 months, so the line stays readable. A dot is
 * always one real session: its own weight, reps, date and log. Pure, so the rule has one home.
 */
export type StrengthGrouping = 'session' | 'week' | 'month' | 'quarter';

/** More sessions than this in the period and the chart groups them. */
export const CHART_MANY_SESSIONS = 14;
/** "All": up to this many weeks from the first session to today is drawn per week... */
export const CHART_MAX_WEEKS = 14;
/** ...up to this many months per month, anything longer per 3 months. */
export const CHART_MAX_MONTHS = 24;

const monthIndex = (d: IsoDate) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;

/**
 * How the chart groups the period's sessions (oldest first). Weeks are Monday to Sunday and days are the plain dates
 * the sessions already carry (the client's own days), as everywhere else on the page.
 */
export function strengthGrouping(inRange: readonly { date: IsoDate }[], range: ChartRange, today: IsoDate): StrengthGrouping {
  const first = inRange[0];
  if (!first || inRange.length <= CHART_MANY_SESSIONS) return 'session';
  if (range === '3m') return 'week';
  if (range === '1y') return 'month';
  const weeks = diffDays(startOfWeek(first.date), startOfWeek(today)) / 7 + 1;
  if (weeks <= CHART_MAX_WEEKS) return 'week';
  return monthIndex(today) - monthIndex(first.date) + 1 <= CHART_MAX_MONTHS ? 'month' : 'quarter';
}

function groupKey(date: IsoDate, grouping: Exclude<StrengthGrouping, 'session'>): string {
  if (grouping === 'week') return startOfWeek(date);
  if (grouping === 'month') return date.slice(0, 7);
  return `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3)}`;
}

/**
 * One session per group, oldest first: the heaviest set (the least help for an assisted lift), on a tie the one with
 * more reps, then the later one. A week or month without a session gets nothing. Per session: every session, as given.
 */
export function bestPerGroup(inRange: readonly HeaviestSession[], grouping: StrengthGrouping, style: LoadStyle): HeaviestSession[] {
  if (grouping === 'session') return [...inRange];
  const best = new Map<string, HeaviestSession>();
  for (const s of inRange) {
    const key = groupKey(s.date, grouping);
    const held = best.get(key);
    // Sessions come oldest first, so "not beaten by the one held" lets the later session win a full tie.
    if (!held || !heavierLift(held.heaviest, s.heaviest, style)) best.set(key, s);
  }
  return [...best.values()];
}

export type StrengthChartDot = {
  key: string;
  date: IsoDate;
  /** The session's heaviest weight in stored kg (for an assisted lift, the help). */
  kg: number;
  /** Its estimated 1-rep max (the dashed line), or null when it has none. */
  e1rmKg: number | null;
  /** The bubble's first line: "100 kg × 5" ("+5 kg × 6" for added weight). */
  value: string;
  /** The bubble's second line: "Tue 17 Nov", with the year when it is not this year. */
  when: string;
  /** What a screen reader hears for the dot: the bubble's words. */
  label: string;
  /**
   * Where the dot sits along the chart, 0 (left) to 1 (right). Per session: its real day between `from` and `to`.
   * Grouped: every week, month or 3 months has an equal slot and the dot is in the middle of its slot, so dots never
   * pile up (a slot without a session stays empty).
   */
  at: number;
};

export type StrengthChartView = {
  grouping: StrengthGrouping;
  /** The card's label: "Heaviest per week", "Least help per session". */
  heading: string;
  /** The chart's name for a screen reader: "Barbell Squat, heaviest weight per week and estimated 1-rep max". */
  title: string;
  dots: StrengthChartDot[];
  /** The days the chart spans: the period's start, or the very first session when that is later, to today. */
  from: IsoDate;
  to: IsoDate;
  /** The dates written under the chart: the start, the end, and the middle of a period of 2 months or more. */
  ticks: Array<{ date: IsoDate; label: string; at: number }>;
  /** Whether any dot has an estimated 1-rep max (the dashed line and its key). */
  hasE1rm: boolean;
  /** The chart's text alternative. */
  summary: string;
};

const PER: Record<StrengthGrouping, string> = { session: 'session', week: 'week', month: 'month', quarter: '3 months' };
const COUNTED: Record<StrengthGrouping, [string, string]> = {
  session: ['session', 'sessions'],
  week: ['week', 'weeks'],
  month: ['month', 'months'],
  quarter: ['3-month period', '3-month periods'],
};

/** Up to this many days the dates under the chart are days ("26 Sep"); a longer period names months ("Jan"). */
const DAY_LABEL_MAX_DAYS = 120;
/** From this many days on there is a date in the middle too. */
const MIDDLE_TICK_MIN_DAYS = 60;

/** Which slot a day falls in, counted in weeks (Monday first), months or 3-month periods. */
function slotNumber(date: IsoDate, grouping: Exclude<StrengthGrouping, 'session'>): number {
  if (grouping === 'week') return diffDays('2000-01-03', startOfWeek(date)) / 7; // 3 Jan 2000 was a Monday
  const months = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  return grouping === 'month' ? months : Math.floor(months / 3);
}

/** The place (0 to 1) of a day along a chart from `from` to `to`: its real day, or the middle of its slot when grouped. */
function placeOf(grouping: StrengthGrouping, from: IsoDate, to: IsoDate): (date: IsoDate) => number {
  if (grouping === 'session') {
    const span = diffDays(from, to);
    return (date) => (span <= 0 ? 0.5 : Math.min(1, Math.max(0, diffDays(from, date) / span)));
  }
  const first = slotNumber(from, grouping);
  const slots = slotNumber(to, grouping) - first + 1;
  return (date) => (Math.min(slots - 1, Math.max(0, slotNumber(date, grouping) - first)) + 0.5) / slots;
}

function axisTicks(from: IsoDate, to: IsoDate, today: IsoDate, at: (date: IsoDate) => number): StrengthChartView['ticks'] {
  const span = diffDays(from, to);
  const label = (d: IsoDate) => {
    if (span <= DAY_LABEL_MAX_DAYS) return formatPlainDayMonthInYear(d, today);
    const month = MONTHS_SHORT[Number(d.slice(5, 7)) - 1] ?? '';
    return d.slice(0, 4) === today.slice(0, 4) ? month : `${month} ${d.slice(0, 4)}`;
  };
  const days = span === 0 ? [from] : span >= MIDDLE_TICK_MIN_DAYS ? [from, addDays(from, Math.round(span / 2)), to] : [from, to];
  // The ends first, so a middle date that shares a slot with one of them is the one dropped.
  const ticks: StrengthChartView['ticks'] = [];
  for (const date of [days[0]!, days.at(-1)!, ...days.slice(1, -1)]) {
    const place = at(date);
    if (!ticks.some((t) => t.at === place)) ticks.push({ date, label: label(date), at: place });
  }
  return ticks.sort((a, b) => a.at - b.at);
}

/** The bubble shows the weight plainly; the card's label already says "Least help". Added weight keeps its plus. */
const bubbleValue = (s: HeaviestSession, units: Units, style: LoadStyle) =>
  style === 'added' ? setText(s.heaviest, units, style) : `${formatWeight(s.heaviest.weightKg, units)} × ${s.heaviest.reps}`;

/**
 * Everything the chart draws for a period. `all` is the exercise's whole history (oldest first), `inRange` the
 * period's sessions, `days` the period's length (null: all time).
 */
export function strengthChartView(input: {
  name: string;
  all: readonly HeaviestSession[];
  inRange: readonly HeaviestSession[];
  range: ChartRange;
  days: number | null;
  units: Units;
  style: LoadStyle;
  today: IsoDate;
}): StrengthChartView {
  const { name, all, inRange, range, days, units, style, today } = input;
  const grouping = strengthGrouping(inRange, range, today);
  const shown = bestPerGroup(inRange, grouping, style);
  const heading = `${style === 'assisted' ? 'Least help' : 'Heaviest'} per ${PER[grouping]}`;
  const firstEver = all[0]?.date ?? inRange[0]?.date ?? today;
  const windowStart = days === null ? firstEver : addDays(today, -days);
  const from = firstEver > windowStart ? firstEver : windowStart;
  const last = shown.at(-1);
  const start = from > today ? today : from;
  const end = last && last.date > today ? last.date : today;
  const place = placeOf(grouping, start, end);
  const dots = shown.map<StrengthChartDot>((s, i) => {
    const value = bubbleValue(s, units, style);
    const when = formatPlainDayInYear(s.date, today);
    return { key: s.logId ?? `${s.date}-${i}`, date: s.date, kg: s.heaviest.weightKg, e1rmKg: s.e1rm?.kg ?? null, value, when, label: `${value}, ${when}`, at: place(s.date) };
  });
  // A dashed line needs two points: one session draws one dot, with no line and no key.
  const hasE1rm = dots.filter((d) => d.e1rmKg !== null).length > 1;
  // The words the page has always used for the chart's name ("heaviest weight per session").
  const lead = `${name}, ${style === 'assisted' ? 'least help' : 'heaviest weight'} per ${PER[grouping]}`;
  const view = {
    grouping,
    heading,
    title: `${lead}${hasE1rm ? ' and estimated 1-rep max' : ''}`,
    dots,
    from: start,
    to: end,
    ticks: axisTicks(start, end, today, place),
    hasE1rm,
  };

  const first = shown[0];
  if (!first || !last) return { ...view, summary: `${name}: no workouts in this range.` };
  const day = (d: IsoDate) => formatPlainDayMonthInYear(d, today);
  const load = (s: HeaviestSession) => loadText(s.heaviest.weightKg, units, style);
  const count = `${shown.length} ${COUNTED[grouping][shown.length === 1 ? 0 : 1]}`;
  if (shown.length === 1) return { ...view, summary: `${lead}: ${count}, ${load(first)} on ${day(first.date)}.` };
  let best = first;
  for (const s of shown) if (!heavierLift(best.heaviest, s.heaviest, style)) best = s;
  const top = bestE1rmOf(shown);
  const dashed = top?.e1rm ? ` The dashed line is the estimated 1-rep max, best ${formatWeight(top.e1rm.kg, units)} on ${day(top.date)}.` : '';
  return {
    ...view,
    summary: `${lead}: ${count}, from ${load(first)} on ${day(first.date)} to ${load(last)} on ${day(last.date)}. ${style === 'assisted' ? 'Least help' : 'Heaviest'} ${load(best)} on ${day(best.date)}.${dashed}`,
  };
}
