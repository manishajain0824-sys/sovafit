import {
  COACH_TEXT,
  KG_PER_LB,
  addDays,
  clientFloorKcal,
  dayTargetView,
  feelFromScore,
  feelWentUp,
  fillText,
  harderAtSameLoad,
  intakeVsTarget,
  loggingGap,
  lowerOutputLowerIntake,
  missedWeekday,
  planOn,
  proteinUnderTarget,
  setLiftedKg,
  sleepShift,
  startOfWeek,
  tempGoalOf,
  tempGoalOn,
  trainingRestSuggestion,
  weekPlanRecordOf,
  weeklyBaseline,
  weeklyDraftMessage,
  weeklySummary,
  weightTrend,
  type DayAgainst,
  type DraftDay,
  type Session,
  type Sufficiency,
  type TempGoal,
  type TempGoalDbRow,
  type WeekLoad,
  type WeekPlanDbRow,
  type WeekPlanRecord,
  type WeeklySummary,
} from '@caltracker/shared';

// Pure glue between the rows insights_inputs returns and the shared rule functions (packages/shared/src/insights).
// No rule logic lives here: only which days and weeks each rule looks at, and the wording slots it fills.

export type IsoDate = string;
type Params = Record<string, number | boolean>;

/** One client of insights_clients. */
export type ClientMeta = {
  client_id: string;
  first_name: string;
  zone: string;
  /** The client's local date now. Rules look at complete days: up to the day before. */
  today: IsoDate;
  joined: IsoDate;
  /** The rules switched on for this client, with their effective numbers. */
  rules: Record<string, Params>;
};

/** One client of insights_inputs. Numbers arrive as JSON numbers (or null). */
export type ClientInputs = {
  client_id: string;
  scheduled: { d: IsoDate; src: string | null; name: string | null; done: boolean }[];
  /** sets: [exercise name, tracking type, weight per side, kg, reps] of completed sets. */
  logs: { id: string; d: IsoDate; feel: number | null; src: string | null; name: string | null; sets: [string, string, boolean, number | null, number | null][] }[];
  meals: { d: IsoDate; kcal: number | null; p: number | null }[];
  first_meal: IsoDate | null;
  /** Temporary calorie weeks touching these days (no label). Missing from a database before nutrition_temp_goals. */
  temp_goals?: TempGoalDbRow[];
  target: { calories: number | null; protein: number | null; carbs: number | null; fat: number | null; min_calories: number | null } | null;
  week_plans: WeekPlanDbRow[];
  goal: { direction: 'lose' | 'maintain' | 'gain'; rate_lb_week: number } | null;
  weights: { d: IsoDate; kg: number }[];
  sleep: { d: IsoDate; h: number }[];
  last_scan: IsoDate | null;
  prs: IsoDate[];
  open_insights: number;
};

/** What upsert_client_insights takes. */
export type InsightItem = {
  client_id: string;
  rule_key: string;
  period_key: string;
  period_start: IsoDate;
  period_end: IsoDate;
  sufficiency: Sufficiency;
  severity: number;
  title: string;
  summary: string;
  evidence: Record<string, unknown>;
};

export type DraftItem = { client_id: string; week_start: IsoDate; summary: WeeklySummary; message: string };

/** Days of history each job reads, back from the newest client "today". insights_inputs allows at most 70. */
export const NIGHTLY_DAYS = 63;

const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const num = (p: Params | undefined, k: string, d: number) => (typeof p?.[k] === 'number' ? (p[k] as number) : d);
const between = (d: IsoDate, a: IsoDate, b: IsoDate) => d >= a && d <= b;
const pct = (x: number | null) => (x === null ? '' : String(Math.round(x * 100)));
const fmt = (x: number, dp = 0) => x.toLocaleString('en-US', { maximumFractionDigits: dp, minimumFractionDigits: dp });
const feelWord = (x: number | null) => (x === null ? '' : (feelFromScore(Math.round(x)) ?? ''));

/** Total load of a completed log, by the one volume rule (setLiftedKg), to 1 decimal. */
export function logVolume(sets: ClientInputs['logs'][number]['sets']): number {
  let total = 0;
  for (const [exerciseName, trackingType, weightPerSide, kg, reps] of sets) {
    total += setLiftedKg(
      // The tracking type comes straight from the log_exercises enum.
      { exerciseName, trackingType: trackingType as Parameters<typeof setLiftedKg>[0]['trackingType'], weightPerSide },
      { actualWeightKg: kg, actualReps: reps },
    );
  }
  return Math.round(total * 10) / 10;
}

/** The client's day targets by date (N3 dayTargetView: base targets, week plan, training days, floor, temporary calorie weeks). */
function targetsOf(input: ClientInputs) {
  const records = input.week_plans.map(weekPlanRecordOf).filter((r): r is WeekPlanRecord => r !== null);
  const temps = (input.temp_goals ?? []).map(tempGoalOf).filter((t): t is TempGoal => t !== null);
  const trainingDays = new Set(input.scheduled.map((s) => s.d));
  const floor = clientFloorKcal(input.target?.min_calories ?? null);
  const base = input.target ? { calories: input.target.calories, protein: input.target.protein, carbs: input.target.carbs, fat: input.target.fat } : null;
  return {
    records,
    onStretch: (date: IsoDate): boolean => tempGoalOn(temps, date) !== null,
    on(date: IsoDate): { kcal: number; protein: number } | null {
      const t = dayTargetView(base, records, date, trainingDays, floor, temps).targets;
      return t && t.calories !== null && t.protein !== null ? { kcal: t.calories, protein: t.protein } : null;
    },
  };
}

/** The weight rule is skipped once temporary calorie weeks fill this share of its 21 days (6 days or more). */
const STRETCH_SHARE_MAX = 0.25;

function weekLoad(logs: ClientInputs['logs'], weekStart: IsoDate, volumes: Map<string, number>): WeekLoad {
  const mine = logs.filter((l) => between(l.d, weekStart, addDays(weekStart, 6)));
  return { weekStart, volumeKg: mine.reduce((s, l) => s + (volumes.get(l.id) ?? 0), 0), sessions: mine.length };
}

function text(key: keyof typeof COACH_TEXT, slots: Record<string, string | number>) {
  const t = COACH_TEXT[key];
  return { title: t.title.slice(0, 80), summary: fillText(t.body, slots).slice(0, 600) };
}

/** Every finding for one client, for the rules switched on (meta.rules). Not-enough results are left out, except the
 *  weight rule's "Not enough data" note once there is at least one weigh-in. */
export function evaluateClient(meta: ClientMeta, input: ClientInputs): InsightItem[] {
  const out: InsightItem[] = [];
  const r = meta.rules;
  const today = meta.today;
  const yesterday = addDays(today, -1);
  const add = (rule: string, periodKey: string, start: IsoDate, end: IsoDate, sufficiency: Sufficiency, severity: number,
    t: { title: string; summary: string }, evidence: Record<string, unknown>) =>
    out.push({ client_id: meta.client_id, rule_key: rule, period_key: periodKey, period_start: start, period_end: end,
      sufficiency, severity, ...t, evidence });

  const volumes = new Map(input.logs.map((l) => [l.id, logVolume(l.sets)]));
  const targets = targetsOf(input);
  const mealsByDay = new Map(input.meals.map((m) => [m.d, m]));
  const dayAgainst = (d: IsoDate): DayAgainst | null => {
    const t = targets.on(d);
    if (!t) return null;
    const m = mealsByDay.get(d);
    return { date: d, kind: 'standard', targetKcal: t.kcal, targetProteinG: t.protein, kcal: m?.kcal ?? null, proteinG: m?.p ?? null };
  };
  const range = (from: IsoDate, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

  // I1-2 runs first: I1-7 also uses it.
  const harder: { src: string; name: string; res: ReturnType<typeof harderAtSameLoad> }[] = [];
  const bySrc = new Map<string, ClientInputs['logs']>();
  for (const l of input.logs) if (l.src) bySrc.set(l.src, [...(bySrc.get(l.src) ?? []), l]);
  for (const [src, logs] of bySrc) {
    if (!logs.some((l) => l.d >= addDays(today, -7))) continue;
    const sessions: Session[] = logs.map((l) => ({ date: l.d, volumeKg: volumes.get(l.id) ?? 0, feel: l.feel }));
    const res = harderAtSameLoad(sessions, { steps: num(r.harder_same_load, 'steps', 2), count: num(r.harder_same_load, 'sessions', 2) });
    if (res.triggered) harder.push({ src, name: logs.at(-1)?.name ?? '', res });
  }

  if (r.weekday_misses) {
    const days = input.scheduled.filter((s) => between(s.d, addDays(today, -56), yesterday)).map((s) => ({ date: s.d, done: s.done }));
    const res = missedWeekday(days, { misses: num(r.weekday_misses, 'misses', 4), window: num(r.weekday_misses, 'window', 5) });
    if (res.triggered && res.weekday !== null) {
      add('weekday_misses', `weekday:${res.weekday}`, res.dates[0] as IsoDate, res.dates.at(-1) as IsoDate, res.sufficiency, res.missed,
        text('weekday_misses', { weekday: WEEKDAYS[res.weekday] as string, missed: res.missed, window: res.dates.length, dates: res.dates.join(', '), rate: pct(res.otherDaysRate) }),
        { weekday: res.weekday, dates: res.dates, missed: res.missed, otherDaysRate: res.otherDaysRate });
    }
  }

  if (r.harder_same_load) {
    for (const h of harder) {
      const last = h.res.sessions.at(-1) as Session;
      const top = Math.max(...h.res.sessions.map((s) => s.feel ?? 0));
      add('harder_same_load', `workout:${h.src}`, h.res.sessions[0]?.date as IsoDate, last.date, h.res.sufficiency, top,
        text('harder_same_load', { feel: feelWord(top), load: `${fmt(last.volumeKg)} kg total`, workout: h.name, median: feelWord(h.res.medianFeel) }),
        { sessions: h.res.sessions, medianFeel: h.res.medianFeel });
    }
  }

  const lastWeek = addDays(startOfWeek(today), -7);
  if (r.lower_output_intake) {
    const p = r.lower_output_intake;
    const current = weekLoad(input.logs, lastWeek, volumes);
    const previous = [4, 3, 2, 1].map((n) => weekLoad(input.logs, addDays(lastWeek, -7 * n), volumes));
    const base = weeklyBaseline(current, previous, num(p, 'output_pct', 80) / 100);
    const days = range(lastWeek, 7).map(dayAgainst).filter((d): d is DayAgainst => d !== null);
    const intake = intakeVsTarget(days, num(p, 'intake_pct', 85) / 100, num(p, 'logged_days', 4));
    const res = lowerOutputLowerIntake(base, intake);
    if (res.triggered) {
      add('lower_output_intake', `week:${lastWeek}`, lastWeek, addDays(lastWeek, 6), res.sufficiency, 1,
        text('lower_output_intake', { outputShare: pct(base.share), intakeShare: pct(intake.share), days: intake.loggedDays }),
        { output: base, intake });
    }
  }

  if (r.protein_under) {
    const p = r.protein_under;
    const days = range(addDays(today, -7), 7).map(dayAgainst).filter((d): d is DayAgainst => d !== null);
    const res = proteinUnderTarget(days, { share: num(p, 'pct', 80) / 100, underDays: num(p, 'days', 4) });
    if (res.triggered) {
      add('protein_under', 'current', addDays(today, -7), yesterday, res.sufficiency, res.underDays,
        { ...text('protein_under', { under: res.underDays, logged: res.loggedDays }) },
        { underDays: res.underDays, loggedDays: res.loggedDays, sharePct: num(p, 'pct', 80) });
    }
  }

  const loggedDates = input.meals.map((m) => m.d);
  if (r.logging_dropped && input.first_meal) {
    const res = loggingGap(loggedDates, yesterday, input.first_meal);
    if (res.triggered) {
      add('logging_dropped', 'current', addDays(yesterday, -27), yesterday, res.sufficiency, 7 - res.lastWeekDays,
        text('logging_dropped', { last: res.lastWeekDays, earlier: Math.min(...res.earlierWeekDays) }),
        { lastWeekDays: res.lastWeekDays, earlierWeekDays: res.earlierWeekDays });
    }
  }

  // A planned holiday or low week moves the weight on purpose. Six stretch days in the 21 can already hide a normal
  // plan (eating as much over as the plan is under turns two weeks of movement into about a seventh of it).
  const stretchShare = range(addDays(yesterday, -20), 21).filter(targets.onStretch).length / 21;
  if (r.weight_vs_plan && stretchShare < STRETCH_SHARE_MAX && input.goal && input.goal.direction !== 'maintain' && input.goal.rate_lb_week > 0) {
    const planned = input.goal.rate_lb_week * KG_PER_LB;
    const res = weightTrend(input.weights.map((w) => ({ date: w.d, kg: w.kg })), loggedDates, yesterday,
      { direction: input.goal.direction, plannedKgPerWeek: planned }, { share: num(r.weight_vs_plan, 'share_pct', 25) / 100 });
    const start = addDays(yesterday, -20);
    if (res.triggered) {
      add('weight_vs_plan', 'current', start, yesterday, res.sufficiency, 2,
        text('weight_vs_plan', { actual: fmt(res.actualKgPerWeek ?? 0, 2), planned: fmt(planned, 2), weighIns: res.weighIns }),
        { actualKgPerWeek: res.actualKgPerWeek, plannedKgPerWeek: planned, weighIns: res.weighIns, direction: input.goal.direction });
    } else if (res.sufficiency === 'not_enough' && res.weighIns > 0) {
      const logged = new Set(loggedDates.filter((d) => between(d, start, yesterday))).size;
      add('weight_vs_plan', 'current', start, yesterday, 'not_enough', 0,
        text('weight_not_enough', { weighIns: res.weighIns, loggedDays: logged }), { weighIns: res.weighIns, loggedDays: logged });
    }
  }

  if (r.sleep_shift) {
    const weekFeels = input.logs.filter((l) => l.feel !== null && between(l.d, addDays(today, -7), yesterday)).map((l) => l.feel as number);
    const earlierFeels = input.logs.filter((l) => l.feel !== null && between(l.d, addDays(today, -35), addDays(today, -8))).map((l) => l.feel as number);
    const harderFeel = harder.length > 0 || feelWentUp(weekFeels, earlierFeels);
    const res = sleepShift(input.sleep.map((n) => ({ date: n.d, hours: n.h })), yesterday, harderFeel, num(r.sleep_shift, 'hours', 1));
    if (res.triggered && res.recentAvg !== null && res.baselineAvg !== null) {
      add('sleep_shift', 'current', addDays(yesterday, -6), yesterday, res.sufficiency, Math.round((res.baselineAvg - res.recentAvg) * 10),
        text('sleep_shift', { recent: fmt(res.recentAvg, 1), baseline: fmt(res.baselineAvg, 1) }),
        { recentAvg: res.recentAvg, baselineAvg: res.baselineAvg });
    }
  }

  if (r.new_scan && input.last_scan && input.last_scan >= addDays(today, -2) && input.last_scan <= today) {
    add('new_scan', `scan:${input.last_scan}`, input.last_scan, input.last_scan, 'enough', 1, text('new_scan', {}), { scanDate: input.last_scan });
  }

  if (r.training_rest_suggestion) {
    const hard = [addDays(lastWeek, -7), lastWeek].map(
      (w) => input.logs.filter((l) => l.feel !== null && l.feel >= 4 && between(l.d, w, addDays(w, 6))).length,
    );
    const perWeek = num(r.training_rest_suggestion, 'per_week', 3);
    const res = trainingRestSuggestion(planOn(targets.records, today).pattern, hard, perWeek);
    if (res.suggest) {
      add('training_rest_suggestion', 'current', addDays(lastWeek, -7), addDays(lastWeek, 6), 'enough', Math.min(...hard),
        text('training_rest_suggestion', { count: Math.min(...hard) }), { hardPerWeek: hard });
    }
  }
  return out;
}

/** The week a Sunday-evening draft covers: Monday to Sunday of the coach's current week. */
export function draftWeekStart(coachToday: IsoDate): IsoDate {
  return startOfWeek(coachToday);
}

/** One client's weekly draft (summary for the coach + the editable client message). */
export function draftFor(meta: ClientMeta, input: ClientInputs, weekStart: IsoDate): DraftItem {
  const weekEnd = addDays(weekStart, 6);
  const inWeek = (d: IsoDate) => between(d, weekStart, weekEnd);
  const targets = targetsOf(input);
  const mealsByDay = new Map(input.meals.map((m) => [m.d, m]));
  const days: DraftDay[] = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStart, i);
    const t = targets.on(d);
    const m = mealsByDay.get(d);
    return { date: d, kcal: m?.kcal ?? null, proteinG: m?.p ?? null, targetKcal: t?.kcal ?? null, targetProteinG: t?.protein ?? null };
  });
  const week = input.logs.filter((l) => inWeek(l.d));
  const summary = weeklySummary({
    weekStart,
    scheduled: input.scheduled.filter((s) => inWeek(s.d)).map((s) => ({ date: s.d, done: s.done })),
    completedSessions: week.length,
    feels: week.filter((l) => l.feel !== null).map((l) => l.feel as number),
    prs: input.prs.filter(inWeek).length,
    days,
    weighIns: input.weights.map((w) => ({ date: w.d, kg: w.kg })),
    sleepHours: input.sleep.filter((n) => inWeek(n.d)).map((n) => n.h),
    openInsights: input.open_insights,
  });
  return { client_id: meta.client_id, week_start: weekStart, summary, message: weeklyDraftMessage(meta.first_name, summary) };
}
