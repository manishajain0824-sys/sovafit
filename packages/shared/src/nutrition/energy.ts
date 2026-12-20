/**
 * Energy loop E1 (coach view): estimated workout burn and resting energy, from published data only. Pure, no I/O.
 * Every figure is an estimate (about +-30%), a guide for setting food targets, not a measurement.
 *
 * Sources (no invented equations; no volume / weight-lifted term, so no 15% cap either):
 * - Strength intensity (METs), by the client's 1-5 "feel": 2024 Adult Compendium of Physical Activities (Herrmann et
 *   al., J Sport Health Sci): 02054 (8-15 reps, varied resistance) 3.5 = Easy, 02052 (squats, deadlifts) 5.0 = Good,
 *   02050 (vigorous effort) 6.0 = Max. OK 4.5 and Hard 5.5 are midpoints, not published rows (open question 2,
 *   default: keep and label).
 * - Cardio with a distance: ACSM's Guidelines for Exercise Testing and Prescription, walking equation
 *   VO2 = 0.1 v + 1.8 v g + 3.5 and running equation VO2 = 0.2 v + 0.9 v g + 3.5 (ml/kg/min, v in m/min, g = grade
 *   as a fraction). MET = VO2 / 3.5. Walking up to and including 6 km/h, running above (owner answer, 17 Dec).
 * - Cardio with time only: Easy 4, OK 5, Good 6, Hard 8, Max 10, inside the Compendium walking/jogging/running rows
 *   (3.8 to 11.8). A judgment.
 * - Net of resting: burn counts only (MET - 1), the Compendium convention (1 MET = resting), so it does not double
 *   count with BMR x everyday factor (Byrne et al. 2005, J Appl Physiol 99:1112, on the 3.5 ml/kg/min assumption).
 * - BMR: InBody's printed bmr_kcal (370 + 21.6 x lean kg, Katch and McArdle; same as Cunningham 1980) while the scan
 *   is recent; else Katch-McArdle with body fat, else Mifflin-St Jeor (Mifflin et al. 1990, Am J Clin Nutr 51:241).
 *   Both formulas come from macro-calculator.ts.
 * - Data-quality rules (ours, not physiology): session minutes 10..150, per-session cap 1,200 kcal, per-day cap 2,000,
 *   scan stale after 8 weeks or 2 kg, everyday base factor 1.2 (editable 1.10..1.60).
 */
import { diffDays, localDateOf, type IsoDate } from '../dates/dates';
import type { Sex } from '../calculators/body-fat';
import { katchMcArdle, leanMassKg, mifflinStJeor } from './macro-calculator';

export const DEFAULT_BASE_FACTOR = 1.2;
export const BASE_FACTOR_MIN = 1.1;
export const BASE_FACTOR_MAX = 1.6;
export const SESSION_BURN_CAP_KCAL = 1200;
export const DAY_BURN_CAP_KCAL = 2000;
export const SESSION_MINUTES_MIN = 10;
export const SESSION_MINUTES_MAX = 150;
export const AUTO_FINISH_PAD_MINUTES = 5;
export const WALK_RUN_CUTOFF_KMH = 6;
export const CARDIO_MET_MIN = 2;
export const CARDIO_MET_MAX = 12;
export const SCAN_STALE_WEEKS = 8;
export const SCAN_STALE_KG = 2;
export const BURN_ROUND_KCAL = 10;

export type EnergyFlag = 'effort_not_given' | 'time_estimated';

/** Strength METs by feel 1..5 (Easy, OK, Good, Hard, Max). */
const STRENGTH_MET: Record<number, number> = { 1: 3.5, 2: 4.5, 3: 5.0, 4: 5.5, 5: 6.0 };
/** Cardio METs by feel when only a time is known. */
const CARDIO_TIME_MET: Record<number, number> = { 1: 4, 2: 5, 3: 6, 4: 8, 5: 10 };
const GOOD_STRENGTH_MET = 5.0;
const GOOD_CARDIO_MET = 6;

const validFeel = (feel: number | null | undefined): feel is number => feel != null && Number.isInteger(feel) && feel >= 1 && feel <= 5;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const roundTo = (n: number, step: number) => Math.round(n / step) * step;

export type EnergySet = {
  kind: 'strength' | 'cardio';
  completedAt: string | null;
  durationSec?: number | null;
  distanceM?: number | null;
  inclinePct?: number | null;
};
export type EnergyLog = {
  startedAt: string;
  finishedAt: string | null;
  /** The app closed the workout for the client (no real finish time). */
  autoFinished: boolean;
  /** workout_logs.feel 1..5 or null. */
  feel: number | null;
  sets: readonly EnergySet[];
};

const ms = (iso: string) => Date.parse(iso);

export function strengthMet(feel: number | null): { met: number; flags: EnergyFlag[] } {
  if (!validFeel(feel)) return { met: GOOD_STRENGTH_MET, flags: ['effort_not_given'] };
  return { met: STRENGTH_MET[feel] ?? GOOD_STRENGTH_MET, flags: [] };
}

export function cardioMet(
  set: Pick<EnergySet, 'durationSec' | 'distanceM' | 'inclinePct'>,
  feel: number | null,
): { met: number; flags: EnergyFlag[] } {
  const dur = set.durationSec ?? 0;
  const dist = set.distanceM ?? 0;
  if (dur > 0 && dist > 0) {
    const v = dist / (dur / 60); // m/min
    const kmh = dist / 1000 / (dur / 3600);
    const g = (set.inclinePct ?? 0) / 100;
    const vo2 = kmh <= WALK_RUN_CUTOFF_KMH ? 0.1 * v + 1.8 * v * g + 3.5 : 0.2 * v + 0.9 * v * g + 3.5;
    return { met: clamp(vo2 / 3.5, CARDIO_MET_MIN, CARDIO_MET_MAX), flags: [] };
  }
  if (!validFeel(feel)) return { met: GOOD_CARDIO_MET, flags: ['effort_not_given'] };
  return { met: CARDIO_TIME_MET[feel] ?? GOOD_CARDIO_MET, flags: [] };
}

/** Session length in minutes, clamped 10..150. A forgotten finish uses first to last set + 5 min and is flagged. */
export function sessionMinutes(log: EnergyLog): { minutes: number; flags: EnergyFlag[] } {
  const flags: EnergyFlag[] = [];
  let raw: number;
  if (log.autoFinished) {
    flags.push('time_estimated');
    const times = log.sets.map((s) => (s.completedAt ? ms(s.completedAt) : NaN)).filter(Number.isFinite);
    if (times.length > 0) raw = (Math.max(...times) - Math.min(...times)) / 60000 + AUTO_FINISH_PAD_MINUTES;
    else raw = log.finishedAt ? (ms(log.finishedAt) - ms(log.startedAt)) / 60000 : 0;
  } else if (log.finishedAt) {
    raw = (ms(log.finishedAt) - ms(log.startedAt)) / 60000;
  } else {
    flags.push('time_estimated');
    raw = 0;
  }
  if (!Number.isFinite(raw)) raw = 0;
  return { minutes: clamp(raw, SESSION_MINUTES_MIN, SESSION_MINUTES_MAX), flags };
}

export type SessionBurn = { kcal: number; capped: boolean; minutes: number; flags: EnergyFlag[] };

/** Burn above resting: sum of (MET - 1) x kg x hours. Cardio set time comes out of the strength minutes. */
export function sessionBurn(log: EnergyLog, weightKg: number): SessionBurn {
  const { minutes, flags: timeFlags } = sessionMinutes(log);
  const flags = new Set<EnergyFlag>(timeFlags);
  if (!Number.isFinite(weightKg) || weightKg <= 0) return { kcal: 0, capped: false, minutes, flags: [...flags] };
  let cardioMin = 0;
  let kcal = 0;
  for (const s of log.sets) {
    if (s.kind !== 'cardio' || !((s.durationSec ?? 0) > 0)) continue;
    const min = (s.durationSec as number) / 60;
    const { met, flags: f } = cardioMet(s, log.feel);
    f.forEach((x) => flags.add(x));
    cardioMin += min;
    kcal += (met - 1) * weightKg * (min / 60);
  }
  const strengthMin = Math.max(0, minutes - cardioMin);
  if (strengthMin > 0) {
    const { met, flags: f } = strengthMet(log.feel);
    f.forEach((x) => flags.add(x));
    kcal += (met - 1) * weightKg * (strengthMin / 60);
  }
  const rounded = roundTo(Math.max(0, kcal), BURN_ROUND_KCAL);
  const capped = rounded > SESSION_BURN_CAP_KCAL;
  return { kcal: capped ? SESSION_BURN_CAP_KCAL : rounded, capped, minutes, flags: [...flags] };
}

/** A day's burn: the sessions' kcal added, capped at 2,000, rounded to 10. */
export function dayBurn(sessionKcal: readonly number[]): { kcal: number; capped: boolean } {
  const sum = sessionKcal.reduce((a, b) => a + Math.max(0, b), 0);
  const rounded = roundTo(sum, BURN_ROUND_KCAL);
  return rounded > DAY_BURN_CAP_KCAL ? { kcal: DAY_BURN_CAP_KCAL, capped: true } : { kcal: rounded, capped: false };
}

/** Day burn for each client-local day with a finished log (time zone of the client). */
export function groupBurnByDay(
  logs: readonly EnergyLog[],
  weightKg: number,
  timeZone: string,
): Map<IsoDate, { kcal: number; capped: boolean }> {
  const perDay = new Map<IsoDate, number[]>();
  for (const l of logs) {
    if (!l.finishedAt) continue;
    const d = localDateOf(l.finishedAt, timeZone);
    perDay.set(d, [...(perDay.get(d) ?? []), sessionBurn(l, weightKg).kcal]);
  }
  return new Map([...perDay].map(([d, k]) => [d, dayBurn(k)]));
}

// ---- resting energy ----

export type BmrScan = { date: IsoDate; bmrKcal: number | null; weightKg: number | null };
export type EnergyWeighIn = { date: IsoDate; weightKg: number };
/** What the last nutrition calculation knew about the client. */
export type BmrProfile = { heightCm: number; age: number; sex: Sex; bodyFatPct: number | null; leanMassKg: number | null };
export type BmrSource = 'inbody' | 'katch' | 'mifflin' | 'none';
export type BmrStale = 'scan_old' | 'scan_weight_moved';
export type BmrResult = { kcal: number | null; source: BmrSource; date: IsoDate | null; stale: BmrStale[] };

const latestOnOrBefore = <T extends { date: IsoDate }>(rows: readonly T[], day: IsoDate): T | null =>
  rows.filter((r) => r.date <= day).reduce<T | null>((best, r) => (best === null || r.date > best.date ? r : best), null);

/**
 * BMR for a day. Uses the newest InBody scan (on or before the day) while it is at most 8 weeks old and the weight is
 * within 2 kg of the scan weight (both limits inclusive); otherwise the formula from the current weight, with the
 * reasons the scan was not used in `stale`.
 */
export function bmrForDay(scans: readonly BmrScan[], weighIns: readonly EnergyWeighIn[], profile: BmrProfile | null, day: IsoDate): BmrResult {
  const scan = latestOnOrBefore(
    scans.filter((s) => s.bmrKcal != null && s.bmrKcal > 0),
    day,
  );
  const weigh = latestOnOrBefore(weighIns, day);
  const weight = weigh?.weightKg ?? scan?.weightKg ?? null;
  const stale: BmrStale[] = [];
  if (scan) {
    if (diffDays(scan.date, day) > SCAN_STALE_WEEKS * 7) stale.push('scan_old');
    if (scan.weightKg != null && weight != null && Math.abs(weight - scan.weightKg) > SCAN_STALE_KG) stale.push('scan_weight_moved');
    if (stale.length === 0) return { kcal: scan.bmrKcal, source: 'inbody', date: scan.date, stale };
  }
  if (!profile || weight == null || !(weight > 0)) return { kcal: null, source: 'none', date: null, stale };
  const lean = profile.leanMassKg ?? (profile.bodyFatPct != null ? leanMassKg(weight, profile.bodyFatPct) : null);
  if (lean != null) return { kcal: Math.round(katchMcArdle(lean)), source: 'katch', date: weigh?.date ?? null, stale };
  const kcal = Math.round(mifflinStJeor({ weightKg: weight, heightCm: profile.heightCm, age: profile.age, sex: profile.sex }));
  return { kcal, source: 'mifflin', date: weigh?.date ?? null, stale };
}

// ---- day and week ----

export type DayExpenditure = { base: number | null; burn: number; total: number | null };

/** Everyday base (BMR x factor, factor kept in 1.10..1.60) plus the day's workout burn. */
export function dayExpenditure(bmr: number | null, factor: number, burn: number): DayExpenditure {
  if (bmr == null) return { base: null, burn, total: null };
  const f = clamp(Number.isFinite(factor) ? factor : DEFAULT_BASE_FACTOR, BASE_FACTOR_MIN, BASE_FACTOR_MAX);
  const base = Math.round(bmr * f);
  return { base, burn, total: base + burn };
}

/** `days` = how many days were counted; `soFar` = the week is not over yet (today or a later day is in it). */
export type WeekEnergy = { base: number; burn: number; total: number; soFar: boolean; days: number; missingBmrDays: number };

/**
 * Totals over the days on or before `today` (all of them once the week is over). Days after `today` are left out
 * entirely (no base, no burn), so the totals line up with a food target over the same days. While the week still has
 * today in it (Sunday included) the totals are "so far": today is not over.
 */
export function weekEnergy(days: readonly { date: IsoDate; bmr: number | null; burn: number }[], factor: number, today: IsoDate): WeekEnergy {
  let base = 0;
  let burn = 0;
  let missing = 0;
  let counted = 0;
  let soFar = false;
  for (const d of days) {
    if (d.date >= today) soFar = true;
    if (d.date > today) continue;
    counted++;
    const e = dayExpenditure(d.bmr, factor, d.burn);
    if (e.base == null) missing++;
    else base += e.base;
    burn += e.burn;
  }
  return { base, burn, total: base + burn, soFar, days: counted, missingBmrDays: missing };
}

export type WeekLog = { weekStart: IsoDate; scheduled: readonly IsoDate[]; completed: readonly IsoDate[] };
export type WeekPlannedDone = { weekStart: IsoDate; planned: number; done: number; extra: number; missed: number };

/**
 * Per week: planned = distinct scheduled days, done = distinct days with a completed workout, extra = done days that
 * were not scheduled, missed = scheduled days before `today` with no completed workout. `avgDone4w` = mean done of
 * the last four weeks given.
 */
export function plannedVsDone(weeks: readonly WeekLog[], today: IsoDate): { weeks: WeekPlannedDone[]; avgDone4w: number } {
  const rows = weeks.map((w) => {
    const sched = new Set(w.scheduled);
    const done = new Set(w.completed);
    return {
      weekStart: w.weekStart,
      planned: sched.size,
      done: done.size,
      extra: [...done].filter((d) => !sched.has(d)).length,
      missed: [...sched].filter((d) => d < today && !done.has(d)).length,
    };
  });
  const last4 = rows.slice(-4);
  return { weeks: rows, avgDone4w: last4.length === 0 ? 0 : last4.reduce((s, r) => s + r.done, 0) / last4.length };
}
