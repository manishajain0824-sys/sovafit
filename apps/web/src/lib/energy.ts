import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BASE_FACTOR_MAX,
  BASE_FACTOR_MIN,
  DEFAULT_BASE_FACTOR,
  addDays,
  bmrForDay,
  dayBurn,
  dayExpenditure,
  dayTargetView,
  isCardio,
  localDateOf,
  localToday,
  plannedVsDone,
  sessionBurn,
  startOfWeek,
  tempGoalOn,
  weekEnergy,
  weekTargets,
  type BmrProfile,
  type BmrResult,
  type BmrScan,
  type Database,
  type DayKind,
  type EnergyFlag,
  type EnergyLog,
  type EnergySet,
  type EnergyWeighIn,
  type IsoDate,
  type NutritionGoal,
  type Sex,
  type TempGoalDbRow,
  type Units,
  type WeekPlan,
  type WeekPlannedDone,
} from '@caltracker/shared';
import { validTimeZone } from '@/app/(coach)/clients/[clientId]/food-tab/week';
import { TEMP_ROW_COLUMNS, tableMissing, tempRowOf, type TempGoalRow } from '@/lib/temp-goals';

// Energy loop E4: what the coach's Energy card reads, with the coach's own token (RLS keeps it to their workspace and
// their client; the client has no access to the settings table). The loader only maps rows; every figure comes from the
// shared pure functions (burn, BMR, week totals, day targets), nothing is worked out here beyond picking a week's rows.

type Db = SupabaseClient<Database>;
const num = (v: number | string | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));

/** How many weeks the week picker can go back (this week included); the 4-week average uses all of them. */
export const ENERGY_WEEKS = 4;

export type EnergyLogRow = { id: string; name: string; finishedOn: IsoDate; log: EnergyLog };
export type EnergyPlanRow = { effectiveFrom: IsoDate; plan: WeekPlan };

/** The rows behind the card: the last four weeks (Monday to Sunday, client time zone). */
export type EnergyData = {
  timeZone: string;
  units: Units;
  today: IsoDate;
  /** Mondays, oldest first; the last is this week. */
  weekStarts: IsoDate[];
  /** The coach's base factor; `factorIsDefault` = no row saved (the default 1.20 applies). */
  baseFactor: number;
  factorIsDefault: boolean;
  /** The client's daily goal (the weekly plan's base). Null before a goal exists. */
  base: NutritionGoal | null;
  plans: EnergyPlanRow[];
  /** Temporary calorie weeks of these four weeks and later: their days use their own goal, never lifted to a minimum. */
  temps: TempGoalRow[];
  scheduled: { date: IsoDate; name: string }[];
  logs: EnergyLogRow[];
  scans: BmrScan[];
  weighIns: EnergyWeighIn[];
  profile: BmrProfile | null;
};

type PlanDb = Database['public']['Tables']['nutrition_week_plans']['Row'];

/** The plan as the card applies it (including "high days follow the schedule" and the coach's chosen dates). */
export function energyPlanOf(r: PlanDb): WeekPlan {
  const grams = (p: number | string | null, c: number | string | null, f: number | string | null) =>
    p === null || c === null || f === null ? null : { protein: Number(p), carbs: Number(c), fat: Number(f) };
  if (r.pattern === 'zigzag' && r.high_days) {
    const extra = grams(r.extra_protein_g, r.extra_carbs_g, r.extra_fat_g);
    if (extra) {
      const from = r.high_days_from === 'scheduled' || r.high_days_from === 'manual' ? r.high_days_from : 'weekdays';
      return { pattern: 'zigzag', highDays: r.high_days, extra, highDaysFrom: from, ...(from === 'manual' ? { manualHighDates: r.manual_high_dates ?? [] } : {}) };
    }
  }
  if (r.pattern === 'training_rest') {
    const train = grams(r.train_protein_g, r.train_carbs_g, r.train_fat_g);
    const rest = grams(r.rest_protein_g, r.rest_carbs_g, r.rest_fat_g);
    if (train && rest) {
      const whole = (cal: number | string | null, p: number | string | null, c: number | string | null, f: number | string | null) =>
        cal === null || p === null || c === null || f === null ? null : { calories: Number(cal), protein: Number(p), carbs: Number(c), fat: Number(f) };
      const t = whole(r.training_calories, r.training_protein_g, r.training_carbs_g, r.training_fat_g);
      const rs = whole(r.rest_calories, r.rest_override_protein_g, r.rest_override_carbs_g, r.rest_override_fat_g);
      const overrides = { ...(t ? { training: t } : {}), ...(rs ? { rest: rs } : {}) };
      return { pattern: 'training_rest', train, rest, ...(Object.keys(overrides).length ? { overrides } : {}) };
    }
  }
  return { pattern: 'linear' };
}

type SetEmbed = { completed_at: string | null; actual_duration_s: number | null; actual_distance_m: number | null; actual_incline_pct: number | null };
type ExerciseEmbed = { exercises: { tracking_type: string } | null; log_sets: SetEmbed[] | null };
export type LogEmbed = {
  id: string;
  name: string;
  started_at: string;
  finished_at: string | null;
  auto_finished: boolean;
  feel: number | null;
  log_blocks: { log_exercises: ExerciseEmbed[] | null }[] | null;
};

/** One completed workout log as the shared burn functions read it. Only finished sets count. */
export function energyLogOf(l: LogEmbed): EnergyLog {
  const sets: EnergySet[] = [];
  for (const b of l.log_blocks ?? []) {
    for (const ex of b.log_exercises ?? []) {
      const kind = isCardio(ex.exercises?.tracking_type) ? 'cardio' : 'strength';
      for (const s of ex.log_sets ?? []) {
        if (!s.completed_at) continue;
        sets.push({ kind, completedAt: s.completed_at, durationSec: s.actual_duration_s, distanceM: num(s.actual_distance_m), inclinePct: num(s.actual_incline_pct) });
      }
    }
  }
  return { startedAt: l.started_at, finishedAt: l.finished_at, autoFinished: l.auto_finished, feel: l.feel, sets };
}

const LOG_SELECT =
  'id, name, started_at, finished_at, auto_finished, feel, log_blocks(log_exercises(exercises!log_exercises_exercise_id_fkey(tracking_type), log_sets(completed_at, actual_duration_s, actual_distance_m, actual_incline_pct)))';
const PLAN_SELECT =
  'effective_from, pattern, high_days, high_days_from, manual_high_dates, extra_protein_g, extra_carbs_g, extra_fat_g, train_protein_g, train_carbs_g, train_fat_g, rest_protein_g, rest_carbs_g, rest_fat_g, training_calories, training_protein_g, training_carbs_g, training_fat_g, rest_calories, rest_override_protein_g, rest_override_carbs_g, rest_override_fat_g';

export async function loadEnergy(supabase: Db, workspaceId: string, clientId: string): Promise<EnergyData> {
  const profileRes = await supabase.from('profiles').select('time_zone, units').eq('id', clientId).maybeSingle();
  if (profileRes.error) throw new Error(`Could not load the client's time zone: ${profileRes.error.message}`);
  const timeZone = validTimeZone(profileRes.data?.time_zone) ?? 'UTC';
  const today = localToday(timeZone);
  const thisMonday = startOfWeek(today);
  const weekStarts = Array.from({ length: ENERGY_WEEKS }, (_, i) => addDays(thisMonday, 7 * (i - (ENERGY_WEEKS - 1))));
  const first = weekStarts[0] as IsoDate;
  const last = addDays(thisMonday, 6);

  const [settings, target, plans, scheduled, logs, measures, calc, temps] = await Promise.all([
    supabase.from('client_energy_settings').select('base_factor').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle(),
    supabase.from('nutrition_targets').select('calories, protein_g, carbs_g, fat_g').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle(),
    supabase.from('nutrition_week_plans').select(PLAN_SELECT).eq('workspace_id', workspaceId).eq('client_id', clientId).order('effective_from', { ascending: false }).limit(50),
    supabase.from('workouts').select('scheduled_on, name').eq('workspace_id', workspaceId).eq('client_id', clientId).gte('scheduled_on', first).lte('scheduled_on', last).order('scheduled_on'),
    supabase
      .from('workout_logs')
      .select(LOG_SELECT)
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .eq('status', 'completed')
      .gte('finished_at', `${addDays(first, -1)}T00:00:00Z`)
      .lte('finished_at', `${addDays(last, 2)}T00:00:00Z`)
      .order('finished_at'),
    supabase
      .from('body_measurements')
      .select('measured_on, body_measurement_values(metric_key, value)')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .order('measured_on', { ascending: false })
      .limit(60),
    supabase.from('nutrition_calculations').select('sex, age, height_cm').eq('workspace_id', workspaceId).eq('client_id', clientId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('nutrition_temp_goals').select(TEMP_ROW_COLUMNS).eq('workspace_id', workspaceId).eq('client_id', clientId).gte('ends_on', first).order('starts_on'),
  ]);
  for (const [what, r] of [['settings', settings], ['goal', target], ['weekly plans', plans], ['scheduled workouts', scheduled], ['workout logs', logs], ['measurements', measures], ['calculation', calc], ['temporary goals', tableMissing(temps.error) ? { error: null } : temps]] as const) {
    if (r.error) throw new Error(`Could not load the energy ${what}: ${r.error.message}`);
  }

  const scans: BmrScan[] = [];
  const weighIns: EnergyWeighIn[] = [];
  let latestBody: { date: IsoDate; bodyFatPct: number | null; leanMassKg: number | null } | null = null;
  for (const m of measures.data ?? []) {
    const v = new Map((m.body_measurement_values ?? []).map((x) => [x.metric_key, Number(x.value)]));
    const weightKg = v.get('weight_kg') ?? null;
    if (weightKg !== null && weightKg > 0) weighIns.push({ date: m.measured_on, weightKg });
    if (v.has('bmr_kcal')) scans.push({ date: m.measured_on, bmrKcal: v.get('bmr_kcal') ?? null, weightKg });
    if ((v.has('body_fat_pct') || v.has('lbm_kg')) && (latestBody === null || m.measured_on > latestBody.date)) {
      latestBody = { date: m.measured_on, bodyFatPct: v.get('body_fat_pct') ?? null, leanMassKg: v.get('lbm_kg') ?? null };
    }
  }
  const c = calc.data;
  const profile: BmrProfile | null =
    c && c.age !== null && c.height_cm !== null
      ? { heightCm: Number(c.height_cm), age: c.age, sex: c.sex as Sex, bodyFatPct: latestBody?.bodyFatPct ?? null, leanMassKg: latestBody?.leanMassKg ?? null }
      : null;
  const stored = num(settings.data?.base_factor);
  const t = target.data;
  const planRows = (plans.data ?? []) as unknown as PlanDb[];
  return {
    timeZone,
    units: profileRes.data?.units === 'lb' ? 'lb' : 'kg',
    today,
    weekStarts,
    baseFactor: stored ?? DEFAULT_BASE_FACTOR,
    factorIsDefault: stored === null,
    base: t && t.calories !== null && t.protein_g !== null && t.carbs_g !== null && t.fat_g !== null ? { calories: Number(t.calories), protein: Number(t.protein_g), carbs: Number(t.carbs_g), fat: Number(t.fat_g) } : null,
    plans: planRows.map((p) => ({ effectiveFrom: p.effective_from, plan: energyPlanOf(p) })),
    temps: ((temps.data ?? []) as unknown as (TempGoalDbRow & { id: string })[]).flatMap((r) => tempRowOf(r) ?? []),
    scheduled: (scheduled.data ?? []).flatMap((w) => (w.scheduled_on ? [{ date: w.scheduled_on, name: w.name }] : [])),
    logs: ((logs.data ?? []) as unknown as LogEmbed[]).flatMap((l) => (l.finished_at ? [{ id: l.id, name: l.name, finishedOn: localDateOf(l.finished_at, timeZone), log: energyLogOf(l) }] : [])),
    scans,
    weighIns,
    profile,
  };
}

/** A base factor the database accepts: 1.10 to 1.60, at most two decimals. */
export function validFactor(f: unknown): f is number {
  return typeof f === 'number' && Number.isFinite(f) && f >= BASE_FACTOR_MIN && f <= BASE_FACTOR_MAX && Math.abs(f * 100 - Math.round(f * 100)) < 1e-9;
}

/** What the coach typed ("1.35", "1,35") as a factor, or null when it is not an accepted one. */
export function parseFactor(text: string): number | null {
  const f = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && validFactor(Math.round(f * 100) / 100) && Math.abs(f * 100 - Math.round(f * 100)) < 1e-9 ? Math.round(f * 100) / 100 : null;
}

// ---- the week as the card shows it (pure) ----

export const FEEL_LABELS: Record<number, string> = { 1: 'Easy', 2: 'OK', 3: 'Good', 4: 'Hard', 5: 'Max' };

export type SessionView = { id: string; name: string; minutes: number; effort: string | null; kcal: number; capped: boolean; flags: EnergyFlag[] };
export type DayView = {
  date: IsoDate;
  isFuture: boolean;
  kind: DayKind | null;
  /** The day's food target (kcal), null without a goal or a valid plan. */
  targetKcal: number | null;
  scheduled: string[];
  sessions: SessionView[];
  base: number | null;
  burn: number;
  burnCapped: boolean;
  total: number | null;
};
export type WeekView = {
  weekStart: IsoDate;
  days: DayView[];
  plan: WeekPlannedDone;
  avgDone4w: number;
  /**
   * Totals of the base and the burn over the days up to today (the whole week when it is over). `soFar`: later days
   * are left out; `days`: how many were counted; `through`: the last day counted (null before the week starts).
   */
  energy: { base: number; burn: number; total: number; soFar: boolean; days: number; through: IsoDate | null; missingBmrDays: number };
  /** Target kcal for the same days as `energy`. */
  targetKcal: number | null;
  /** Target minus what the body used, over the same days up to today. Negative = a deficit. Null when something is missing. */
  balanceKcal: number | null;
  weightKg: number | null;
  bmr: BmrResult;
  factor: number;
  /** A daily goal, or a temporary calorie week with a number for a day of this week. */
  hasTarget: boolean;
  /** The weekly plan's pattern (null without a goal, or when stretches cover the whole week) and whether its high days come from the schedule. */
  pattern: WeekPlan['pattern'] | null;
  highDaysFollowSchedule: boolean;
};

const latestOnOrBefore = <T extends { date: IsoDate }>(rows: readonly T[], day: IsoDate): T | null =>
  rows.filter((r) => r.date <= day).reduce<T | null>((best, r) => (best === null || r.date > best.date ? r : best), null);

export function buildWeekView(d: EnergyData, weekStart: IsoDate): WeekView {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const sunday = dates[6] as IsoDate;
  const upTo = sunday < d.today ? sunday : d.today < weekStart ? weekStart : d.today;
  const planAt = d.plans.filter((p) => p.effectiveFrom <= upTo).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0]?.plan ?? { pattern: 'linear' as const };
  const scheduledDates = new Set(d.scheduled.map((w) => w.date));

  let targets: ReturnType<typeof weekTargets> | null = null;
  if (d.base) {
    try {
      targets = weekTargets(d.base, planAt, weekStart, scheduledDates);
    } catch {
      targets = null; // inputs the shared plan refuses: show no target rather than a wrong one
    }
  }

  const weightOn = (day: IsoDate) => latestOnOrBefore(d.weighIns, day)?.weightKg ?? latestOnOrBefore(d.scans.filter((s) => s.weightKg != null), day)?.weightKg ?? null;
  const bmrOf = (day: IsoDate) => bmrForDay(d.scans, d.weighIns, d.profile, day);

  const days: DayView[] = dates.map((date, i) => {
    const kg = weightOn(date);
    const sessions: SessionView[] = d.logs
      .filter((l) => l.finishedOn === date)
      .map((l) => {
        const b = sessionBurn(l.log, kg ?? 0);
        return { id: l.id, name: l.name, minutes: Math.round(b.minutes), effort: l.log.feel != null ? (FEEL_LABELS[l.log.feel] ?? null) : null, kcal: b.kcal, capped: b.capped, flags: b.flags };
      });
    const burn = dayBurn(sessions.map((s) => s.kcal));
    const e = dayExpenditure(bmrOf(date).kcal, d.baseFactor, burn.kcal);
    // A day of a temporary calorie week has its own goal and pattern (the one shared rule for the goal of a day).
    const temp = tempGoalOn(d.temps, date) ? dayTargetView(null, [], date, scheduledDates, 0, d.temps) : null;
    const t = temp ? { kind: temp.kind, calories: temp.targets?.calories ?? null } : targets?.days[i];
    return {
      date,
      isFuture: date > d.today,
      kind: t?.kind ?? null,
      targetKcal: t ? t.calories : null,
      scheduled: d.scheduled.filter((w) => w.date === date).map((w) => w.name),
      sessions,
      base: e.base,
      burn: burn.kcal,
      burnCapped: burn.capped,
      total: e.total,
    };
  });

  const input = (list: readonly DayView[]) => list.map((x) => ({ date: x.date, bmr: bmrOf(x.date).kcal, burn: x.burn }));
  // One set of days for every total: the ones up to today (weekEnergy leaves later days out).
  const energy = weekEnergy(input(days), d.baseFactor, d.today);
  const elapsed = days.filter((x) => !x.isFuture);
  const targetKcal = elapsed.length > 0 && elapsed.every((x) => x.targetKcal !== null) ? elapsed.reduce((s, x) => s + (x.targetKcal ?? 0), 0) : null;
  const balanceKcal = targetKcal !== null && energy.missingBmrDays === 0 ? targetKcal - energy.total : null;

  const weeks = d.weekStarts.map((ws) => {
    const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
    return { weekStart: ws, scheduled: d.scheduled.filter((w) => week.includes(w.date)).map((w) => w.date), completed: d.logs.filter((l) => week.includes(l.finishedOn)).map((l) => l.finishedOn) };
  });
  const pv = plannedVsDone(weeks, d.today);
  const mine = pv.weeks.find((w) => w.weekStart === weekStart) ?? { weekStart, planned: 0, done: 0, extra: 0, missed: 0 };

  return {
    weekStart,
    days,
    plan: mine,
    avgDone4w: pv.avgDone4w,
    energy: { base: energy.base, burn: energy.burn, total: energy.total, soFar: energy.soFar, days: energy.days, through: elapsed.at(-1)?.date ?? null, missingBmrDays: energy.missingBmrDays },
    targetKcal,
    balanceKcal,
    weightKg: weightOn(upTo),
    bmr: bmrOf(upTo),
    factor: Math.min(BASE_FACTOR_MAX, Math.max(BASE_FACTOR_MIN, d.baseFactor)),
    hasTarget: d.base !== null || days.some((x) => x.targetKcal !== null),
    pattern: d.base && !dates.every((x) => tempGoalOn(d.temps, x)) ? planAt.pattern : null,
    highDaysFollowSchedule: planAt.pattern === 'zigzag' && (planAt.highDaysFrom === 'scheduled' || planAt.highDaysFrom === 'manual'),
  };
}
