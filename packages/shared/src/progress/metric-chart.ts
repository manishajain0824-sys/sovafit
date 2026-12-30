import { formatShortDate, type ChartRange } from '../body/series';
import { addDays, diffDays, startOfWeek } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import { MONTHS_SHORT, formatPlainDayInYear, formatPlainDayMonthInYear } from '../dates/format';
import { strengthGrouping } from './strength-chart';
import { placeOf, slotNumber, type SlotGrouping } from './time-slots';

/**
 * The coach site's body metric charts (approved 30 Dec 2026): with up to 14 days of readings in the period every day
 * is a dot; with more, one dot for the AVERAGE of each week, month or 3 months (the same split as the Strength chart).
 * Pure, so the metric page and the Overview card share one rule.
 */
export type MetricChartGrouping = 'each' | SlotGrouping;

/** `value` in stored units; `note` is the bubble's second line when the dot is this one reading. */
export type MetricReading = { date: IsoDate; value: number; note: string };

export type MetricChartDot = {
  key: string;
  /** The first day in the dot. */
  date: IsoDate;
  /** The average, in stored units. */
  value: number;
  count: number;
  valueText: string;
  when: string;
  /** For a spoken "went from ... to ...": "for Jul" when the dot is a period's average, else "on 27 Jul". */
  said: string;
  /** What a screen reader hears: the bubble's words. */
  label: string;
  /** Where the dot sits along the chart, 0 (left) to 1 (right). */
  at: number;
};

export type MetricChartView = {
  grouping: MetricChartGrouping;
  heading: string;
  dots: MetricChartDot[];
  /** Indexes i where dot i to dot i+1 spans 2 or more empty periods (drawn dotted, no fill). */
  gaps: number[];
  ticks: Array<{ date: IsoDate; label: string; at: number }>;
  /** The ticks are one per month (or 3 months): a narrow chart writes every second or third. */
  months: boolean;
  from: IsoDate;
  to: IsoDate;
};

const HEADING: Record<MetricChartGrouping, string> = {
  each: 'Each reading',
  week: 'Average per week',
  month: 'Average per month',
  quarter: 'Average per 3 months',
};

const monthName = (d: IsoDate) => MONTHS_SHORT[Number(d.slice(5, 7)) - 1] ?? '';
const yearIfOther = (d: IsoDate, today: IsoDate) => (d.slice(0, 4) === today.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`);

/** "23 to 29 Nov", "30 Nov to 6 Dec", "Jul", "Oct to Dec 2025". */
function periodName(date: IsoDate, grouping: SlotGrouping, today: IsoDate): string {
  if (grouping === 'month') return `${monthName(date)}${yearIfOther(date, today)}`;
  if (grouping === 'quarter') {
    const first = Math.floor((Number(date.slice(5, 7)) - 1) / 3) * 3;
    return `${MONTHS_SHORT[first]} to ${MONTHS_SHORT[first + 2]}${yearIfOther(date, today)}`;
  }
  const start = startOfWeek(date);
  const end = addDays(start, 6);
  const from = start.slice(5, 7) === end.slice(5, 7) ? String(Number(start.slice(8))) : `${Number(start.slice(8))} ${monthName(start)}`;
  return `${from} to ${Number(end.slice(8))} ${monthName(end)}${yearIfOther(end, today)}`;
}

/** The first day of every month (or 3 months) from `from` to `to`. */
function periodStarts(from: IsoDate, to: IsoDate, grouping: 'month' | 'quarter'): IsoDate[] {
  const size = grouping === 'month' ? 1 : 3;
  const out: IsoDate[] = [];
  for (let n = slotNumber(from, grouping); n <= slotNumber(to, grouping); n++) {
    const month = n * size;
    out.push(`${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-01`);
  }
  return out;
}

export function metricChartView(input: {
  /** Every reading of the metric, any order. */
  readings: readonly MetricReading[];
  range: ChartRange;
  /** The period's length (null: all time). */
  days: number | null;
  today: IsoDate;
  format: (stored: number) => string;
  /** The Overview card's small chart: always first, middle and last date, and "Today". */
  compact?: boolean;
}): MetricChartView {
  const { readings, range, days, today, format, compact = false } = input;
  const all = [...readings].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const windowStart = days === null ? null : addDays(today, -days);
  const inRange = windowStart === null ? all : all.filter((r) => r.date >= windowStart);
  const readingDays = [...new Set(inRange.map((r) => r.date))].map((date) => ({ date }));
  const split = strengthGrouping(readingDays, range, today);
  const grouping: MetricChartGrouping = split === 'session' ? 'each' : split;
  const slots = grouping === 'each' ? null : grouping;

  const firstEver = all[0]?.date ?? today;
  const start = windowStart === null || firstEver > windowStart ? firstEver : windowStart;
  const from = start > today ? today : start;
  const last = inRange.at(-1)?.date;
  const to = last && last > today ? last : today;
  const place = placeOf(slots, from, to);

  const groups = new Map<string | number, MetricReading[]>();
  for (const r of inRange) {
    const key = slots ? slotNumber(r.date, slots) : r.date;
    const held = groups.get(key);
    if (held) held.push(r);
    else groups.set(key, [r]);
  }
  const dots = [...groups.values()].map<MetricChartDot>((group) => {
    const head = group[0]!;
    const count = group.length;
    const value = group.reduce((sum, r) => sum + r.value, 0) / count;
    const valueText = format(value);
    const period = slots && count > 1 ? periodName(head.date, slots, today) : null;
    const when = count === 1 ? head.note : `${period ?? formatPlainDayMonthInYear(head.date, today)} · average of ${count}`;
    const said = period ? `for ${period}` : `on ${formatShortDate(head.date, today)}`;
    return { key: `${grouping}-${head.date}`, date: head.date, value, count, valueText, when, said, label: `${valueText}, ${when}`, at: place(head.date) };
  });
  const gaps = slots ? dots.flatMap((d, i) => (i < dots.length - 1 && slotNumber(dots[i + 1]!.date, slots) - slotNumber(d.date, slots) > 2 ? [i] : [])) : [];

  const months = grouping === 'month' || grouping === 'quarter';
  let ticks: MetricChartView['ticks'];
  if (months) {
    const long = diffDays(from, to) > 366;
    ticks = periodStarts(from, to, grouping).map((date) => ({ date, label: `${monthName(date)}${long ? yearIfOther(date, today) : ''}`, at: place(date) }));
  } else {
    const span = diffDays(from, to);
    const three = compact || grouping === 'week';
    const picked = span === 0 ? [from] : three && span > 1 ? [from, addDays(from, Math.round(span / 2)), to] : [from, to];
    const word = (d: IsoDate) => (compact && d === today ? 'Today' : formatPlainDayMonthInYear(d, today));
    ticks = picked.map((date, i) => ({ date, label: word(date), at: picked.length === 1 ? 0.5 : i / (picked.length - 1) }));
  }
  return { grouping, heading: HEADING[grouping], dots: inRange.length ? dots : [], gaps, ticks: inRange.length ? ticks : [], months, from, to };
}

/** A grid label's number: "150", "8k", "8.025k". */
export function metricAxisNumber(v: number): string {
  return Math.abs(v) >= 1000 ? `${Math.round(v) / 1000}k` : String(v);
}

/** "Wed 16 Dec" ("Today" for today): the Overview card's bubble line for one reading. */
export function metricDayNote(date: IsoDate, today: IsoDate): string {
  return date === today ? 'Today' : formatPlainDayInYear(date, today);
}
