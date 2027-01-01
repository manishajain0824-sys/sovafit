import { addDays, diffDays, startOfWeek, type IsoDate } from '../dates/dates';
import type { MacroTargets } from '../food/food';
import { tempGoalOn, TEMP_GOAL_MAX_DAYS, type TempGoal } from '../food/temp-goal';
import { validateWeekPlan, weekTargets, type WeekPlan, type WeekTargets } from '../food/week-plan';
import { clientFloorKcal, planOn, type WeekPlanRecord } from '../food/week-view';
import { mealDate, mealRange } from './meal-draft';
import { draftDayName, resolveDay } from './workout-draft';

// Sova's settings cards (design spec, section 2 item 20): what a change would do to this client, in words and numbers,
// worked out by code from the client's own data. Nothing here goes to the model, and nothing here writes.

/** A drop of this share or more in one step needs the coach's tick. The same number as in assistant_settings_*. */
export const SETTINGS_BIG_DROP = 0.25;

/** The change the coach asked for, with every date and number settled. */
export type SettingsAsk =
  | { kind: 'calories'; calories: number }
  | { kind: 'temporary'; calories: number; start: IsoDate; end: IsoDate }
  | { kind: 'week'; highDays: number[]; extra: number; start: IsoDate };

/** What the card needs to know about one client, on their own calendar. */
export type SettingsFacts = {
  today: IsoDate;
  target: MacroTargets | null;
  minCalories: number | null;
  /** The week plan in force and the ones still to come. */
  plans: WeekPlanRecord[];
  /** Temporary goals that are not over. */
  temps: TempGoal[];
  trainingDays: IsoDate[];
  /** The meal plan running now, and its calories on an average day. */
  meal: { name: string; average: number } | null;
  /** Changes when the target, the lowest calories, a week plan or a temporary goal does. */
  mark: string;
};

export type SettingsCard = {
  ask: SettingsAsk;
  mark: string;
  /** The client's calories when the card was drawn. */
  calories: number | null;
  label: string;
  /** Said above the card; null for a card that opens with its warning. */
  lead: string | null;
  sub: string;
  note: string | null;
  tint: string | null;
  was: { label: string; text: string }[] | null;
  days: { day: string; text: string }[] | null;
  total: string | null;
  /** Needs a tick before Confirm. */
  warning: string | null;
  confirm: string;
  after: string;
};
export type SettingsStop = { ok: false; why: 'same' | 'past' | 'overlap' | 'no_target'; say: string };

const CHECK = 'Check it, then press Confirm.';
const count = (n: number) => n.toLocaleString('en-US');
const kcal = (n: number) => `${count(n)} kcal`;
const first = (name: string) => name.split(' ')[0] || name;
const NUMBER = ['', 'one', 'two', 'three', 'four', 'five', 'six'];

/** "from 11 to 17 January", "on 11 January". */
function span(start: IsoDate, end: IsoDate): string {
  if (start === end) return `on ${mealDate(start)}`;
  return `from ${start.slice(0, 7) === end.slice(0, 7) ? Number(start.slice(8)) : mealDate(start)} to ${mealDate(end)}`;
}
const oneDay = (d: IsoDate) => mealRange(d, d).split(' to ')[1]!;

/** Two days as the coach said them. Passed days are fine here: the card says so. */
export function settingsDates(start: string, end: string, today: IsoDate): { ok: true; start: IsoDate; end: IsoDate } | { ok: false; problem: string } {
  const from = resolveDay(start, start < today ? start : today);
  if (!from.ok) return from;
  // "Monday to Sunday": the Sunday after that Monday.
  const to = resolveDay(end, /^\d/.test(end) ? (end < today ? end : today) : end === 'today' || end === 'tomorrow' ? today : from.date!);
  if (!to.ok) return to;
  const [a, b] = [from.date!, to.date!];
  if (b < a) return { ok: false, problem: 'end must not be before start' };
  if (diffDays(a, b) >= TEMP_GOAL_MAX_DAYS) return { ok: false, problem: `a temporary goal can be at most ${TEMP_GOAL_MAX_DAYS} days; ask the coach for shorter dates` };
  if (diffDays(today, a) > 365) return { ok: false, problem: 'start must be within a year' };
  return { ok: true, start: a, end: b };
}

/** The next Monday a week plan can start on: today if it is one. */
export const settingsWeekStart = (today: IsoDate): IsoDate => (startOfWeek(today) === today ? today : addDays(startOfWeek(today), 7));

/** The higher days as the week plan saves them: the extra calories are carbs. */
export const settingsWeekPlan = (a: Extract<SettingsAsk, { kind: 'week' }>) =>
  ({ pattern: 'zigzag', highDays: a.highDays, extra: { protein: 0, carbs: Math.round(a.extra / 4), fat: 0 } }) as const satisfies WeekPlan;

const whole = (t: MacroTargets | null) => (t && t.calories !== null && t.protein !== null && t.carbs !== null && t.fat !== null ? { calories: t.calories, protein: t.protein, carbs: t.carbs, fat: t.fat } : null);
const live = (f: SettingsFacts): WeekPlan[] => [planOn(f.plans, f.today), ...f.plans.filter((p) => p.effectiveFrom > f.today).map((p) => p.plan)].filter((p) => p.pattern !== 'linear');

/** Whether the week plans stay with new calories: the rule of private.week_plan_revalidate_after_goal. */
function plansStay(f: SettingsFacts, calories: number): boolean {
  const floor = clientFloorKcal(f.minCalories);
  const old = whole(f.target);
  const next = old && { ...old, calories };
  const fits = (g: typeof old, p: WeekPlan, min: number) => g !== null && validateWeekPlan(g, p, min).errors.length === 0;
  // A plan the coach saved below the floor is only held to the hard rules.
  return live(f).every((p) => fits(next, p, !fits(old, p, floor) && fits(old, p, 0) ? 0 : floor));
}

const bigDrop = (from: number | null, to: number) => (from !== null && from > 0 && to <= from * (1 - SETTINGS_BIG_DROP) ? `${count(from)} to ${count(to)} is ${Math.round((1 - to / from) * 100)}% lower in one step.` : null);

function caloriesCard(a: Extract<SettingsAsk, { kind: 'calories' }>, f: SettingsFacts, who: string): Parts | SettingsStop {
  const now = f.target?.calories ?? null;
  if (now === a.calories) return { ok: false, why: 'same', say: `${who}’s daily target is already ${kcal(now)}.` };
  const floor = clientFloorKcal(f.minCalories);
  const low = a.calories < floor;
  const drop = low ? null : bigDrop(now, a.calories);
  const running = tempGoalOn(f.temps, f.today);
  const grams = f.target && (f.target.protein ?? f.target.carbs ?? f.target.fat) !== null ? ['Protein, carbs and fat grams stay the same.'] : [];
  const week = live(f).length === 0 ? [] : [plansStay(f, a.calories) ? 'The week plan builds on the new number.' : 'The week plan doesn’t fit the new number, so every day goes back to the same calories.'];
  return {
    label: low ? 'Very low calories' : drop ? 'Big drop' : 'Change a nutrition target',
    sub: running ? `Daily calories, from ${mealDate(addDays(running.endsOn, 1))}, after the temporary goal` : 'Daily calories, from today',
    note: (low || drop) && week.length === 0 ? null : [...grams, ...week].join(' ') || null,
    tint: f.meal && !low && !drop ? `${who}’s meal plan “${f.meal.name}” averages ${count(f.meal.average)}.` : null,
    was: [{ label: 'Now', text: now === null ? 'Not set' : kcal(now) }, { label: 'New', text: kcal(a.calories) }],
    warning: low ? `${kcal(a.calories)} is below the lowest recommended for ${who}, ${count(floor)}.` : drop,
    confirm: low ? `Yes, set ${kcal(a.calories)}` : 'Confirm',
    after: low ? 'The button stays off until you tick. Sova never suggests going lower.' : `${who} will see the new target.`,
  };
}

function temporaryCard(a: Extract<SettingsAsk, { kind: 'temporary' }>, f: SettingsFacts, who: string): Parts | SettingsStop {
  if (a.start < f.today) return { ok: false, why: 'past', say: `${a.end < f.today ? 'Those dates have' : 'That start date has'} passed. Pick dates from today.` };
  const clash = f.temps.find((t) => t.startsOn <= a.end && t.endsOn >= a.start);
  if (clash?.startsOn === a.start && clash.endsOn === a.end && clash.targets.calories === a.calories && clash.plan.pattern === 'linear') {
    return { ok: false, why: 'same', say: `${who} already has ${kcal(a.calories)} ${span(a.start, a.end)}.` };
  }
  if (clash) return { ok: false, why: 'overlap', say: `${who} already has a temporary goal, ${span(clash.startsOn, clash.endsOn).replace(/^(from|on) /, '')}. Pick other dates, or change that one in nutrition.` };
  const usual = f.target?.calories ?? null;
  if (usual === null) return { ok: false, why: 'no_target', say: `${who} has no daily target yet. Set that first.` };
  const floor = clientFloorKcal(f.minCalories);
  const low = a.calories < floor;
  const drop = low ? null : bigDrop(usual, a.calories);
  const days = diffDays(a.start, a.end) + 1;
  const replaces = planOn(f.plans, a.start).pattern !== 'linear' || planOn(f.plans, a.end).pattern !== 'linear' ? 'week plan' : 'usual target';
  return {
    label: low ? 'Temporary goal too low' : drop ? 'Big drop' : 'Set a temporary goal',
    sub: days === 1 ? oneDay(a.start) : mealRange(a.start, a.end).replace(/^(\w+ \d+) to/, '$1 to'),
    note: null,
    tint: `Replaces the ${replaces} ${span(a.start, a.end)}. It comes back on ${mealDate(addDays(a.end, 1))}.`,
    was: [{ label: 'Usual', text: kcal(usual) }, { label: days === 7 ? 'That week' : days === 1 ? 'That day' : 'Those days', text: kcal(a.calories) }],
    warning: low ? `${kcal(a.calories)} ${span(a.start, a.end)} is below ${who}’s recommended ${count(floor)}.` : drop,
    confirm: 'Confirm',
    after: `${who} will see it.`,
  };
}

function weekCard(a: Extract<SettingsAsk, { kind: 'week' }>, f: SettingsFacts, who: string): Parts | SettingsStop {
  if (a.start < f.today) return { ok: false, why: 'past', say: 'That start date has passed. Pick dates from today.' };
  const base = whole(f.target);
  if (!base) return { ok: false, why: 'no_target', say: `${who} needs daily calories, protein, carbs and fat before I can change single days. Add them in nutrition.` };
  const plan = settingsWeekPlan(a);
  if (validateWeekPlan(base, plan, 0).errors.length > 0) return { ok: false, why: 'no_target', say: `${who}’s daily carbs are too low to move that much between days. Change the grams in nutrition.` };
  const training = new Set(f.trainingDays);
  const before = weekTargets(base, planOn(f.plans, a.start), a.start, training);
  const after: WeekTargets = weekTargets(base, plan, a.start, training);
  if (after.days.every((d, i) => d.calories === before.days[i]!.calories)) return { ok: false, why: 'same', say: `${who}’s week plan is already like that.` };
  const floor = clientFloorKcal(f.minCalories);
  const lowest = Math.min(...after.days.map((d) => d.calories));
  const others = 7 - a.highDays.length;
  const moved = (plan.extra.carbs * 4 * a.highDays.length) / others;
  const same = before.totalCalories === after.totalCalories;
  const temp = f.temps.find((t) => t.startsOn <= addDays(a.start, 6) && t.endsOn >= a.start);
  return {
    label: lowest < floor ? 'Low days' : 'Change the week plan',
    lead: same
      ? `I moved ${Number.isInteger(moved) ? '' : 'about '}${count(Math.round(moved))} kcal each from the other ${NUMBER[others]} days, so the week stays the same.`
      : `The other ${NUMBER[others]} days share the difference. This replaces the week plan they have now.`,
    sub: `Calories for each day, starting ${draftDayName(a.start)}`,
    note: null,
    tint: temp ? `The temporary goal ${span(temp.startsOn, temp.endsOn)} still wins on its days.` : null,
    was: null,
    days: after.days.map((d, i) => {
      const old = before.days[i]!.calories;
      return { day: draftDayName(d.date).split(' ')[0]!, text: old === d.calories ? count(old) : `${count(old)} → ${count(d.calories)}` };
    }),
    total: `${count(before.totalCalories)} → ${count(after.totalCalories)}`,
    warning: lowest < floor ? `${same ? 'The week total is unchanged, but the' : 'The'} other days drop to ${count(lowest)}, below ${who}’s recommended ${count(floor)}.` : null,
    confirm: 'Confirm',
    after: `${who} will see it. Nothing changes until you press Confirm.`,
  };
}

type Parts = Omit<SettingsCard, 'ask' | 'mark' | 'calories' | 'lead' | 'days' | 'total'> & Partial<Pick<SettingsCard, 'lead' | 'days' | 'total'>>;

/** The card for one change, or why there is none. */
export function settingsCard(ask: SettingsAsk, facts: SettingsFacts, name: string): { ok: true; card: SettingsCard } | SettingsStop {
  const who = first(name);
  const p = ask.kind === 'calories' ? caloriesCard(ask, facts, who) : ask.kind === 'temporary' ? temporaryCard(ask, facts, who) : weekCard(ask, facts, who);
  if ('ok' in p) return p;
  return { ok: true, card: { days: null, total: null, ...p, lead: p.warning ? null : (p.lead ?? CHECK), ask, mark: facts.mark, calories: facts.target?.calories ?? null } };
}

/** Said above a fresh card when the client changed between the card and Confirm. */
export const settingsChanged = (name: string, before: number | null, now: number | null): string =>
  before !== now && now !== null ? `${first(name)}’s target changed to ${count(now)} since I drafted this. Check again.` : `${first(name)}’s nutrition changed since I drafted this. Check again.`;
