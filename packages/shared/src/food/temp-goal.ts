// Temporary calorie weeks (nutrition_temp_goals): the coach gives a client other calories from one date to another, and
// the normal goal is back the day after. Pure. The goal of a day is worked out in one place, week-view.ts dayTargetView.

import type { IsoDate } from '../dates/dates';
import { formatPlainDayMonth } from '../dates/format';
import type { MacroTargets } from './food';
import type { WeekPlan } from './week-plan';

/** One stretch, both dates included. `targets` = its calories and the grams of the normal goal when it was saved. */
export type TempGoal = {
  startsOn: IsoDate;
  endsOn: IsoDate;
  /** The coach's word for it ("Holiday"); the client sees it. */
  label: string | null;
  targets: MacroTargets;
  plan: WeekPlan;
};

type Num = number | string | null;
/** The nutrition_temp_goals columns a reader needs (numeric columns may arrive as strings; insights gets no label). */
export type TempGoalDbRow = {
  starts_on: string;
  ends_on: string;
  label?: string | null;
  calories: Num;
  protein_g: Num;
  carbs_g: Num;
  fat_g: Num;
  pattern: string;
  high_days: number[] | null;
  high_days_from: string | null;
  extra_protein_g: Num;
  extra_carbs_g: Num;
  extra_fat_g: Num;
};

export const TEMP_GOAL_DB_COLUMNS =
  'starts_on, ends_on, label, calories, protein_g, carbs_g, fat_g, pattern, high_days, high_days_from, extra_protein_g, extra_carbs_g, extra_fat_g';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const n = (v: Num | undefined): number | null => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** A saved row as a stretch; null when it cannot be read (the caller then ignores it). */
export function tempGoalOf(r: TempGoalDbRow): TempGoal | null {
  const calories = n(r.calories);
  if (!ISO.test(r.starts_on) || !ISO.test(r.ends_on) || r.ends_on < r.starts_on || calories === null) return null;
  const at = (plan: WeekPlan): TempGoal => ({
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    label: r.label?.trim() ? r.label.trim() : null,
    targets: { calories, protein: n(r.protein_g), carbs: n(r.carbs_g), fat: n(r.fat_g) },
    plan,
  });
  if (r.pattern === 'linear') return at({ pattern: 'linear' });
  const [protein, carbs, fat] = [n(r.extra_protein_g), n(r.extra_carbs_g), n(r.extra_fat_g)];
  if (r.pattern !== 'zigzag' || !Array.isArray(r.high_days) || r.high_days.length === 0 || protein === null || carbs === null || fat === null) return null;
  const highDays = r.high_days.map(Number);
  const extra = { protein, carbs, fat };
  return at(r.high_days_from === 'scheduled' ? { pattern: 'zigzag', highDays, extra, highDaysFrom: 'scheduled' } : { pattern: 'zigzag', highDays, extra });
}

/** The longest stretch the database takes, both dates counted. */
export const TEMP_GOAL_MAX_DAYS = 28;
/** The longest label. */
export const TEMP_GOAL_LABEL_MAX = 30;

/** The stretch `day` is in, or null. The database never lets two share a day. */
export function tempGoalOn(temps: readonly TempGoal[], day: IsoDate): TempGoal | null {
  return temps.find((t) => t.startsOn <= day && day <= t.endsOn) ?? null;
}

/** The tag on a day inside a stretch, for client and coach: "Holiday · until 6 Jan", or "Until 6 Jan" without a label. */
export function stretchTag(stretch: Pick<TempGoal, 'label' | 'endsOn'> | null | undefined): string | null {
  if (!stretch) return null;
  const until = `ntil ${formatPlainDayMonth(stretch.endsOn)}`;
  return stretch.label ? `${stretch.label} · u${until}` : `U${until}`;
}
