// New meal plan (Version 24): the calorie and day rules of the coach's plan builder, as pure functions and words.
// Every number comes from the client week plan logic in week-plan.ts and meal-plan.ts (zigzagSplit, validateWeekPlan,
// weekTargets, fitCheck); nothing is copied here. The words are the ones drawn in the picture. In words a user reads
// the 1,200 kcal rule is the "minimum", never the "floor".

import { addDays, type IsoDate } from '../dates/dates';
import type { NutritionGoal } from '../nutrition/macro-calculator';
import { group } from './food';
import { fitCheck } from './meal-plan';
import {
  DAY_FLOOR_KCAL,
  HIGHER_DAY_WARN_SHARE,
  ZIGZAG_MAX_HIGH_DAYS,
  gramsKcal,
  normalizeHighDays,
  resolveWeekPlan,
  validateWeekPlan,
  weekTargets,
  zigzagSplit,
  type FixOption,
  type WeekPlan,
  type ZigzagPlan,
} from './week-plan';

/** A client's live goal, or a template's Daily calories (kcal only, no grams). */
export type PlanBase = NutritionGoal | { calories: number };
const hasGrams = (b: PlanBase): b is NutritionGoal => 'protein' in b;

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const APOS = '’';
const MIN = group(DAY_FLOOR_KCAL);

export type PlanDayRow = {
  /** ISO weekday, Monday = 1. */
  day: number;
  kcal: number;
  /** Null for a template (it has no grams). */
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  higher: boolean;
};

/**
 * The target of each day Mon-Sun. Linear = the goal every day (no minimum lift); Zigzag = zigzagSplit; Training / rest =
 * weekTargets for the week of `weekOf` (read only, her plan). `base` null (a template with no Daily calories) = no days.
 */
export function planDayTargets(o: {
  base: PlanBase | null;
  plan: WeekPlan;
  weekOf?: IsoDate;
  trainingDays?: ReadonlySet<IsoDate>;
}): { days: PlanDayRow[] | null } {
  if (o.base === null) return { days: null };
  const b = o.base;
  const grams = hasGrams(b);
  const full: NutritionGoal = hasGrams(b) ? b : { calories: b.calories, protein: 0, carbs: 0, fat: 0 };
  const row = (day: number, g: NutritionGoal, higher: boolean): PlanDayRow => ({
    day,
    kcal: g.calories,
    protein: grams ? g.protein : null,
    carbs: grams ? g.carbs : null,
    fat: grams ? g.fat : null,
    higher,
  });
  // Higher days that follow her scheduled workouts or hand picks become that week's real weekdays (no workout = Linear).
  const plan = o.weekOf ? resolveWeekPlan(o.plan, o.weekOf, o.trainingDays ?? new Set()) : o.plan;
  // A client's goal under 1,200 keeps Zigzag, as her app shows it. A template (no grams) under 1,200 turns it off,
  // because save_meal_plan refuses that: the week is Linear (frame 17b).
  if (plan.pattern === 'zigzag' && (grams || full.calories >= DAY_FLOOR_KCAL)) {
    const high = normalizeHighDays(plan.highDays);
    const valid = high.length > 0 && high.length < 7;
    const split = zigzagSplit(full, plan.highDays, plan.extra);
    return { days: ([1, 2, 3, 4, 5, 6, 7] as const).map((d) => row(d, split[d], valid && high.includes(d))) };
  }
  if (plan.pattern === 'training_rest') {
    const w = weekTargets(full, plan, o.weekOf ?? '2024-01-01', o.trainingDays ?? new Set());
    return { days: w.days.map((d, i) => row(i + 1, d, d.kind === 'training')) };
  }
  return { days: [1, 2, 3, 4, 5, 6, 7].map((d) => row(d, full, false)) };
}

/** "Week 13,300 kcal · 2 higher days": the sum of the day targets (7 x the goal for Linear and Zigzag; Training / rest as drawn in 17c). */
export function weekTotalLine(days: readonly (Pick<PlanDayRow, 'kcal'> & { higher?: boolean })[], plan: WeekPlan): string {
  const total = `Week ${group(days.reduce((s, d) => s + d.kcal, 0))} kcal`;
  // A Zigzag turned into Linear (template under the minimum) has no higher days, so no count.
  const n = plan.pattern === 'zigzag' ? days.filter((d) => d.higher).length : 0;
  return n === 0 ? total : `${total} \u00b7 ${n} higher day${n === 1 ? '' : 's'}`;
}

/** The Day total mark: "Fits", "Under 30%" or "Over 15%"; null for a free day, no target, or while the minimum box is open. */
export function dayTotalMark(plannedKcal: number | null, targetKcal: number | null, o: { belowMinimumOpen?: boolean } = {}): string | null {
  if (o.belowMinimumOpen || plannedKcal === null || targetKcal === null) return null;
  const f = fitCheck(plannedKcal, targetKcal);
  if (f.kind === 'fits') return 'Fits';
  if (f.kind === 'under') return `Under ${f.pct}%`;
  if (f.kind === 'over') return `Over ${f.pct}%`;
  return null;
}

export type BelowMinimumWords = { headline: string; reason: string; fixes: string[] };
export type PlanIssueWords = {
  /** Errors that block Save. */
  errors: string[];
  /** Warnings; Save stays on. */
  warnings: string[];
  /** The below-the-minimum box (Save stays on, meals only); null when not open. */
  belowMinimum: BelowMinimumWords | null;
  /** A template's Daily calories under the minimum: Zigzag is off (Linear still works). */
  zigzagOff: string | null;
  /** True when any error blocks Save, even one with no own words (see the note in planIssueWords). */
  blocksSave: boolean;
};

const fixWords = (f: FixOption, o: { clientName?: string; phone?: boolean; extraKcal: number }): string | null => {
  if (f.kind === 'reduce_extra') return `Keep the extra at ${group(f.maxExtraKcal)} kcal or less (now ${group(o.extraKcal)})`;
  if (f.kind === 'fewer_high_days') return `Use ${f.maxHighDays} higher day${f.maxHighDays === 1 ? '' : 's'}`;
  if (f.kind === 'raise_base') {
    if (!o.clientName) return `Raise Daily calories to ${group(f.minBaseKcal)} kcal or more`;
    const where = o.phone ? 'Edit calories above' : `Edit ${o.clientName}${APOS}s calories above`;
    return `Raise ${o.clientName}${APOS}s goal to ${group(f.minBaseKcal)} kcal or more (${where})`;
  }
  return null;
};

/**
 * Words for validateWeekPlan on this plan. A template (`clientName` unset, base without grams) skips the below 0 g
 * check. Phone changes the wording of "3 higher days is the most" and of the raise-goal fix.
 */
export function planIssueWords(base: PlanBase, plan: WeekPlan, o: { clientName?: string; phone?: boolean } = {}): PlanIssueWords {
  const out: PlanIssueWords = { errors: [], warnings: [], belowMinimum: null, zigzagOff: null, blocksSave: false };
  const grams = hasGrams(base);
  const full: NutritionGoal = grams ? base : { calories: base.calories, protein: 0, carbs: 0, fat: 0 };
  // Training / rest is read only here: a day under 1,200 prints as its number only (that check lives on the Nutrition tab).
  if (plan.pattern === 'training_rest') return out;
  // Under 1,200 a client's plan is still a Zigzag (recommended lowest, not a limit): check everything but the minimum.
  const v = validateWeekPlan(full, plan, grams && full.calories < DAY_FLOOR_KCAL ? 0 : DAY_FLOOR_KCAL);
  const zig = plan.pattern === 'zigzag' ? (plan) : null;
  const extraKcal = zig ? gramsKcal(zig.extra) : 0;
  for (const e of v.errors) {
    if (e.code === 'bad_high_days') {
      const many = (zig?.highDays.length ?? 0) > ZIGZAG_MAX_HIGH_DAYS;
      out.errors.push(
        many
          ? `${ZIGZAG_MAX_HIGH_DAYS} higher days is the most. ${o.phone ? 'Switch another day off first.' : 'Tap a higher day to make it a lower day first.'}`
          : 'Pick at least 1 higher day, or switch to Linear.',
      );
    } else if (e.code === 'bad_grams') {
      out.errors.push(e.gramsProblem === 'all_zero' ? 'Add an extra to protein, carbs or fat.' : '0 to 300 g');
    } else if (e.code === 'macro_below_zero') {
      if (!grams) continue; // a template has no base grams
      for (const m of e.macros ?? []) out.errors.push(`Lower days would go below 0 g of ${m}. Lower the ${m} extra.`);
    } else if (e.code === 'floor_day' && full.calories < DAY_FLOOR_KCAL) {
      out.zigzagOff = `Zigzag is off: Daily calories is below the ${MIN} kcal minimum, so a lower day could not stay at ${MIN} or more. Raise Daily calories`;
    } else if (e.code === 'floor_week_total') {
      const keeps = o.clientName ? ` Until then ${o.clientName} keeps her own weekly plan.` : '';
      out.belowMinimum = {
        headline: 'Meals will be saved. The day goals will not be saved until this is fixed.',
        reason: `Lower days would be ${group(e.lowestKcal ?? 0)} kcal, below the ${MIN} kcal minimum.${keeps}`,
        fixes: e.options.map((f) => fixWords(f, { ...o, extraKcal })).filter((x): x is string => x !== null),
      };
    }
    else if (e.code === 'bad_number') out.errors.push('0 to 300 g'); // anything but a whole number 0-300 in an extra field
  }
  // Zigzag off (Daily calories under the minimum) keeps Save on: the plan is saved as Linear. A template has no base grams, so the
  // below 0 g check says nothing about it (skipped above) and must not block Save either.
  out.blocksSave = v.errors.some((e) => e.code !== 'floor_week_total' && !(e.code === 'floor_day' && out.zigzagOff) && !(e.code === 'macro_below_zero' && !grams));
  for (const w of v.warnings) {
    if (w.code === 'higher_day_large') {
      out.warnings.push(`The higher day is ${group(w.kcal)} kcal, more than ${Math.round(HIGHER_DAY_WARN_SHARE * 100)}% above the goal. You can still save.`);
    }
  }
  return out;
}

const higherDaysOf = (p: ZigzagPlan) => normalizeHighDays(p.highDays);
const keyOf = (plan: WeekPlan): string => {
  if (plan.pattern === 'zigzag') {
    return JSON.stringify({
      p: 'zigzag',
      d: higherDaysOf(plan),
      e: [plan.extra.protein, plan.extra.carbs, plan.extra.fat],
      f: plan.highDaysFrom ?? 'weekdays',
      m: [...(plan.manualHighDates ?? [])].sort(),
    });
  }
  return JSON.stringify(plan);
};

/** True when two week plans give the same days (same pattern, higher days and extras). Decides the Differs box. */
export function sameWeekPlan(plan: WeekPlan, hers: WeekPlan): boolean {
  return keyOf(plan) === keyOf(hers);
}

const describePlan = (plan: WeekPlan, withKcal: boolean): string => {
  if (plan.pattern === 'linear') return 'Linear, every day is the goal';
  if (plan.pattern === 'training_rest') return 'Training / rest';
  const days = higherDaysOf(plan).map((d) => DAY_NAMES[d - 1]).join(' + ');
  return `${days} higher${withKcal ? ` (+${group(gramsKcal(plan.extra))} kcal on each higher day)` : ''}`;
};

export type DiffersBox = { title: string; body: string; goBack: string; makeHers: string; note: string };

/** The "Different from Priya's weekly plan" box, or null when the plans are the same (or hers is read only Training / rest). */
export function differsBox(plan: WeekPlan, hers: WeekPlan, clientName: string, o: { belowMinimumOpen?: boolean } = {}): DiffersBox | null {
  if (o.belowMinimumOpen || plan.pattern === 'training_rest' || hers.pattern === 'training_rest' || sameWeekPlan(plan, hers)) return null;
  const her = `${clientName}${APOS}s`;
  return {
    title: `Different from ${her} weekly plan`,
    body: `Hers: ${describePlan(hers, false)}. This plan: ${describePlan(plan, true)}.`,
    goBack: `Go back to ${her} weekly plan`,
    makeHers: `Make this ${her} weekly plan`,
    note: 'Neither changes anything until you Save.',
  };
}

/** Footer under the plan: which goals Save never changes. */
export function planFooterLine(o: { clients: readonly string[] }): string {
  if (o.clients.length === 0) return `Only for checking this plan. It never changes a client${APOS}s calories.`;
  if (o.clients.length === 1) return `Saving does not change ${o.clients[0]}${APOS}s goal.`;
  return `Saving does not change any client${APOS}s goal.`;
}

/**
 * Under the For field: who has another plan that assigning this one would end (Addendum 3, f1 to f3 and the "coming up" words).
 * `startsOn` null = that plan is running now; a date = it has not started yet. null when nobody is affected.
 */
export function onOtherPlanLine(clients: readonly { firstName: string; planName: string; startsOn: IsoDate | null; both?: boolean }[]): string | null {
  const [a, b] = clients;
  if (!a) return null;
  const allNow = clients.every((c) => c.startsOn === null && !c.both);
  if (!b && a.both) return `${a.firstName} has other plans, now or coming up. Assigning replaces them.`;
  if (!b) return a.startsOn === null ? `${a.firstName} is on ${a.planName} now. Assigning ends it.` : `${a.firstName} starts ${a.planName} on ${dayMonth(a.startsOn)}. Assigning replaces it.`;
  if (clients.length === 2) return allNow ? `${a.firstName} and ${b.firstName} are on other plans now. Assigning ends them.` : `${a.firstName} and ${b.firstName} have other plans, now or coming up. Assigning replaces them.`;
  return allNow ? `${clients.length} clients are on other plans now. Assigning ends them.` : `${clients.length} clients have other plans, now or coming up. Assigning replaces them.`;
}

/**
 * The other plan assigning would end for one client, or null. Same rule as assign_meal_plan: a run of another plan is ended when
 * it ends on or after Starts and starts on or before the new run's last day (Starts + weeks x 7 - 1). A plan that is running
 * wins over one that has not started; `startsOn` is null for a running plan, its start date otherwise.
 */
export function otherPlanEntry(
  runs: readonly { planId: string; name: string; startsOn: IsoDate; endsOn: IsoDate }[],
  o: { thisPlanId: string | null; starts: IsoDate; weeks: number; today: IsoDate },
): { planName: string; startsOn: IsoDate | null; both?: true } | null {
  const last = addDays(o.starts, o.weeks * 7 - 1);
  const hit = runs
    .filter((r) => r.planId !== o.thisPlanId && r.endsOn >= o.starts && r.startsOn <= last)
    .sort((x, y) => x.startsOn.localeCompare(y.startsOn));
  const running = hit.find((r) => r.startsOn <= o.today);
  const r = running ?? hit[0];
  // A running plan AND one that has not started: both are replaced, so the line must say so (both: true).
  const upcoming = hit.some((x) => x.startsOn > o.today);
  return r ? { planName: r.name, startsOn: running ? null : r.startsOn, ...(running && upcoming ? { both: true as const } : {}) } : null;
}

const dayMonth = (d: IsoDate) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/** Fixed lines of the New meal plan, quoted from the picture. `today` is always today, never the Starts date. */
export const PLAN_DAY_WORDS = {
  linearNote: 'Linear: every day is the goal. Switch to Zigzag for higher days.',
  readOnlyMany: (name: string) => `Read only with 2 clients. Showing ${name}${APOS}s weekly plan.`,
  noGoal: (name: string) => `${name} has no goal yet. Set a goal to see day targets.`,
  trainingRest: (name: string) => `Read only · ${name} uses Training / rest. Change it on the Nutrition tab`,
  infoIpad: 'Tap a day target to make it a higher day, tap again to undo. You can pick 1 to 3.',
  infoPhone: 'Open a day and switch on Higher day.',
  drawerRecalc: (name: string) => `Changing the goal recalculates every day of ${name}${APOS}s week from the new goal. Her higher days stay.`,
  goalSaved: (kcal: number) => `Goal saved: ${group(kcal)} kcal. Every day was recalculated. Higher days stay.`,
  /** The goal fell below what zigzag needs and her own weekly plan went back to Linear (item 12), confirmed by reading it again. */
  goalSavedReset: (kcal: number, name: string) => `Goal saved: ${group(kcal)} kcal. Every day was recalculated. ${name}${APOS}s own weekly plan is back to Linear.`,
  /** The saved goal's line when we could not check what happened to her weekly plan: it claims nothing about it. */
  goalSavedPlain: (kcal: number) => `Goal saved: ${group(kcal)} kcal. Every day was recalculated.`,
  followsSchedule: (name: string) => `Read only · ${name}${APOS}s higher days follow her scheduled workouts. Change it on the Nutrition tab`,
  followsManual: (name: string) => `Read only · ${name}${APOS}s higher days are picked week by week. Change it on the Nutrition tab`,
  savingChangesHers: (name: string, today: IsoDate) => `Saving also changes ${name}${APOS}s weekly plan in their app from today (${dayMonth(today)}).`,
} as const;
