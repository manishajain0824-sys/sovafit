/**
 * Coach energy estimate (plan: sovafit-ops/plans/nutrition/energy-loop-audit.md, PR 1). Pure math, coach-only view.
 * Every number is an ESTIMATE (about +-30%); label it so wherever it is shown.
 *
 * Sources (each coefficient below names its own):
 * [C24] 2024 Adult Compendium of Physical Activities, Herrmann et al., J Sport Health Sci 2024; pacompendium.com
 * [C11] Ainsworth et al., 2011 Compendium of Physical Activities, Med Sci Sports Exerc 43(8):1575-81
 * [ACSM] ACSM's Guidelines for Exercise Testing and Prescription, metabolic calculations (walking / running equations)
 * [BYR] Byrne et al. 2005, Metabolic equivalents: one size does not fit all, J Appl Physiol 99(3):1112-9
 * [MSJ] Mifflin et al. 1990, A new predictive equation for resting energy expenditure, Am J Clin Nutr 51(2):241-7
 * [KM] Katch & McArdle 1975 / McArdle, Katch & Katch, Exercise Physiology (370 + 21.6 x lean kg; same as Cunningham 1980)
 * [SYS] Systematic review of energy expenditure in resistance exercise, Sports Med 2024, doi:10.1007/s40279-024-02047-8:
 *       measured sessions are roughly 200-300+ kcal, volume has the largest effect on in-session cost, and indirect
 *       calorimetry misses an anaerobic share (possibly over 40%), so measured values lean low.
 *
 * Evidence limits, stated plainly:
 * - Strength MET: only the three Compendium anchors are published (3.5 / 5.0 / 6.0); the two between-values are straight
 *   interpolation, not measured. Mapping the client's "How did it feel?" to those anchors is a judgment, not a measurement.
 * - Volume term: there is NO published equation for it. It is our own heuristic, held to +-15%, and tunable.
 * - Caps (1,200 per session, 2,000 per day) are safety limits for implausible inputs, not physiology.
 */

import type { Sex } from '../calculators/body-fat';
import { addDays, diffDays, isoWeekday, localDateOf, startOfWeek, type IsoDate } from '../dates/dates';
import type { WeekPlan } from '../food/week-plan';
import { katchMcArdle, leanMassKg, mifflinStJeor, type BmrMethod } from './macro-calculator';

/** Resting day = BMR x 1.2: sedentary factor, already counts everyday movement, not training. Editable per client. */
export const DEFAULT_BASE_FACTOR = 1.2;
export const BASE_FACTOR_RANGE = { min: 1.1, max: 1.6 } as const;
/** An InBody scan older than 8 weeks, or a weight more than 2 kg off the scan's weight, is stale (plan defaults). */
export const SCAN_STALE_WEEKS = 8;
export const SCAN_STALE_KG = 2;

export const SESSION_KCAL_CAP = 1200;
export const DAY_KCAL_CAP = 2000;
export const MIN_SESSION_MINUTES = 10;
export const MAX_SESSION_MINUTES = 150;
/** Minutes added to first-to-last ticked set when the client never finished the workout. */
export const AUTO_FINISH_PAD_MINUTES = 5;
export const MET_RANGE = { min: 2, max: 12 } as const;
export const KCAL_ROUND = 10;

/** "How did it feel?": 1 Easy, 2 OK, 3 Good, 4 Hard, 5 Max. Missing is treated as the middle (3). */
export type Feel = 1 | 2 | 3 | 4 | 5;
export const DEFAULT_FEEL: Feel = 3;

/**
 * Resistance-training MET by effort. Anchors from [C24] section "conditioning exercise":
 * 02054 3.5 (multiple exercises, 8-15 reps, varied resistance), 02052 5.0 (squats and deadlifts, slow or explosive),
 * 02050 6.0 (free weights / machines, powerlifting or bodybuilding, vigorous effort; 2011 code 02050 = 6.0 as well [C11]).
 * Easy = 02054, Good = 02052, Max = 02050. OK (4.5) and Hard (5.5) are midpoints, NOT Compendium rows.
 */
export const STRENGTH_MET: Record<Feel, number> = {
  1: 3.5,
  2: 4.5,
  3: 5.0,
  4: 5.5,
  5: 6.0,
};

/**
 * Cardio MET by effort when only time is known. Placed against [C24] rows: Easy 4 = level walking 3.0-3.4 mph (3.8);
 * OK 5 = brisk walking 3.5-3.9 mph (4.8) / hill climbing 1-5% (5.3); Good 6 = treadmill walking 4.0-4.4 mph (5.8);
 * Hard 8 = jogging 7.5 / running 5.0-5.2 mph (8.5); Max 10 = running 6-6.3 mph (9.3) to 7.5 mph (11.8).
 */
export const CARDIO_MET: Record<Feel, number> = {
  1: 4,
  2: 5,
  3: 6,
  4: 8,
  5: 10,
};

/**
 * Volume term (OUR HEURISTIC, no published equation; [SYS] only supports that more work costs more). Density is
 * kg lifted per body kg per minute; 0.5 is the neutral point to tune on real logs. +-0.15 per doubling, bounded.
 */
export const VOLUME_D_REF = 0.5;
export const VOLUME_STEP = 0.15;
export const VOLUME_FACTOR_RANGE = { min: 0.85, max: 1.15 } as const;

/** ACSM metabolic equations work in metres per minute; 100 m/min = 6 km/h, the top of the walking equation's range. */
export const WALK_MAX_M_PER_MIN = 100;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const roundTo = (n: number, step: number) => Math.round(n / step) * step;

export function normalizeFeel(feel: number | null | undefined): {
  feel: Feel;
  given: boolean;
} {
  if (typeof feel === 'number' && Number.isInteger(feel) && feel >= 1 && feel <= 5) return { feel: feel as Feel, given: true };
  return { feel: DEFAULT_FEEL, given: false };
}

export function strengthMet(feel: number | null | undefined): number {
  return STRENGTH_MET[normalizeFeel(feel).feel];
}

/** Whole minutes from start to finish, clamped 10..150; fixes wrong order and non-finite input to the lower bound. */
export function sessionMinutes(p: {
  startedAt: string;
  finishedAt: string | null;
  autoFinished?: boolean;
  firstSetAt?: string | null;
  lastSetAt?: string | null;
}): { minutes: number; estimated: boolean; clamped: boolean } {
  const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);
  let raw: number;
  let estimated = false;
  if (p.autoFinished) {
    raw = (ms(p.lastSetAt) - ms(p.firstSetAt)) / 60_000 + AUTO_FINISH_PAD_MINUTES;
    estimated = true;
    if (!Number.isFinite(raw)) raw = (ms(p.finishedAt) - ms(p.startedAt)) / 60_000;
  } else {
    raw = (ms(p.finishedAt) - ms(p.startedAt)) / 60_000;
  }
  if (!Number.isFinite(raw)) raw = MIN_SESSION_MINUTES;
  const minutes = clamp(raw, MIN_SESSION_MINUTES, MAX_SESSION_MINUTES);
  return { minutes, estimated, clamped: minutes !== raw };
}

/** Sum of weight x reps over done sets. Sets with no load or no reps add nothing. */
export function tonnageKg(sets: readonly StrengthSet[]): number {
  return sets.reduce((s, x) => {
    const w = x.weightKg ?? 0;
    const r = x.reps ?? 0;
    return w > 0 && r > 0 ? s + w * r : s;
  }, 0);
}

/** Heuristic volume factor, 0.85..1.15; exactly 1 with no loaded sets or no usable body weight / minutes. */
export function volumeFactor(tonnage: number, bodyKg: number, strengthMinutes: number): number {
  if (!(tonnage > 0) || !(bodyKg > 0) || !(strengthMinutes > 0)) return 1;
  const density = tonnage / (bodyKg * strengthMinutes);
  return clamp(1 + VOLUME_STEP * Math.log2(density / VOLUME_D_REF), VOLUME_FACTOR_RANGE.min, VOLUME_FACTOR_RANGE.max);
}

export type CardioSet = {
  durationS: number;
  distanceM?: number | null;
  gradePct?: number | null;
};
export type StrengthSet = { weightKg: number | null; reps: number | null };

/**
 * MET of one cardio set. With distance and time: ACSM [ACSM] equations, VO2 (ml/kg/min) =
 * walking 0.1 x S + 1.8 x S x grade + 3.5, running 0.2 x S + 0.9 x S x grade + 3.5 (S in m/min, grade as a fraction),
 * MET = VO2 / 3.5. Walking up to 100 m/min (6 km/h), running above. Time only: effort table. Clamped 2..12.
 */
export function cardioMet(set: CardioSet, feel: number | null | undefined): number {
  const dur = set.durationS;
  const dist = set.distanceM ?? 0;
  if (dur > 0 && dist > 0) {
    const speed = dist / (dur / 60);
    const grade = clamp((set.gradePct ?? 0) / 100, 0, 0.4);
    const vo2 = speed <= WALK_MAX_M_PER_MIN ? 0.1 * speed + 1.8 * speed * grade + 3.5 : 0.2 * speed + 0.9 * speed * grade + 3.5;
    return clamp(vo2 / 3.5, MET_RANGE.min, MET_RANGE.max);
  }
  return clamp(CARDIO_MET[normalizeFeel(feel).feel], MET_RANGE.min, MET_RANGE.max);
}

export type BurnFlag = 'effort_not_given' | 'time_estimated' | 'time_clamped' | 'no_weight' | 'capped';

export type SessionInput = {
  /** Newest weigh-in or scan weight on or before the session date. */
  weightKg: number | null;
  startedAt: string;
  finishedAt: string | null;
  autoFinished?: boolean;
  firstSetAt?: string | null;
  lastSetAt?: string | null;
  feel: number | null | undefined;
  strengthSets: readonly StrengthSet[];
  cardioSets: readonly CardioSet[];
};

export type SessionBurn = {
  kcal: number | null;
  capped: boolean;
  flags: BurnFlag[];
  minutes: number;
};

/**
 * Net estimated burn of one done session: (MET - 1) x kg x hours, so the resting 1 MET stays in BMR x base factor
 * (net, never negative). [BYR] shows true rest is below 1 MET (about 3 ml/kg/min, not 3.5), so net is the safe side
 * against double counting. Strength is scaled by the heuristic volume factor; cardio sets are scored on their own and
 * their time is taken out of the strength minutes. Capped at 1,200 kcal, rounded to 10.
 */
export function sessionBurn(s: SessionInput): SessionBurn {
  const { minutes, estimated, clamped } = sessionMinutes(s);
  const flags: BurnFlag[] = [];
  if (!normalizeFeel(s.feel).given) flags.push('effort_not_given');
  if (estimated) flags.push('time_estimated');
  if (clamped) flags.push('time_clamped');
  const kg = s.weightKg;
  if (kg === null || !Number.isFinite(kg) || kg <= 0)
    return {
      kcal: null,
      capped: false,
      flags: [...flags, 'no_weight'],
      minutes,
    };

  const cardio = s.cardioSets.filter((c) => c.durationS > 0);
  const cardioMinutes = Math.min(
    minutes,
    cardio.reduce((m, c) => m + c.durationS / 60, 0),
  );
  const strengthMinutes = cardio.length > 0 && s.strengthSets.length === 0 ? 0 : minutes - cardioMinutes;

  let kcal = 0;
  if (strengthMinutes > 0) {
    const v = volumeFactor(tonnageKg(s.strengthSets), kg, strengthMinutes);
    kcal += Math.max(0, strengthMet(s.feel) - 1) * kg * (strengthMinutes / 60) * v;
  }
  for (const c of cardio) kcal += Math.max(0, cardioMet(c, s.feel) - 1) * kg * (c.durationS / 3600);

  const capped = kcal > SESSION_KCAL_CAP;
  if (capped) flags.push('capped');
  return {
    kcal: roundTo(Math.min(kcal, SESSION_KCAL_CAP), KCAL_ROUND),
    capped,
    flags,
    minutes,
  };
}

/** Sum of a day's sessions (null sessions add nothing), capped at 2,000, rounded to 10. */
export function dayBurn(sessions: readonly (number | null)[]): {
  kcal: number;
  capped: boolean;
} {
  const sum = sessions.reduce<number>((s, k) => s + (k ?? 0), 0);
  return {
    kcal: roundTo(Math.min(sum, DAY_KCAL_CAP), KCAL_ROUND),
    capped: sum > DAY_KCAL_CAP,
  };
}

// ---- BMR ----

export type ScanForEnergy = {
  date: IsoDate;
  weightKg: number | null;
  bodyFatPct: number | null;
  leanMassKg: number | null;
  bmrKcal: number | null;
};
export type CalcForEnergy = { heightCm: number; age: number; sex: Sex } | null;
export type StaleRules = { staleWeeks: number; staleKg: number };
export const DEFAULT_STALE_RULES: StaleRules = {
  staleWeeks: SCAN_STALE_WEEKS,
  staleKg: SCAN_STALE_KG,
};
export type StaleReason = 'older_than_weeks' | 'weight_changed' | 'no_scan';
export type BmrSource = 'inbody' | BmrMethod;
export type BmrResult = {
  kcal: number | null;
  source: BmrSource | null;
  scanDate: IsoDate | null;
  staleReasons: StaleReason[];
};

/**
 * BMR for a day. A scan is stale when older than `staleWeeks` (exactly 8 weeks is still fresh) or when the current
 * weight differs from the scan's by more than `staleKg` (exactly 2 kg is still fresh). Fresh scan: its printed InBody
 * BMR, else Katch-McArdle [KM] from its lean mass / body fat. Otherwise Mifflin-St Jeor [MSJ] with the current weight
 * (needs height, age, sex from the last calculation); accuracy of [MSJ] is within 10% of measured for about 70-80% of
 * adults (Frankenfield 2003; Frankenfield 2013).
 */
export function bmrForDay(p: {
  date: IsoDate;
  scan: ScanForEnergy | null;
  currentWeightKg: number | null;
  calc: CalcForEnergy;
  rules?: StaleRules;
}): BmrResult {
  const rules = p.rules ?? DEFAULT_STALE_RULES;
  const scan = p.scan;
  const reasons: StaleReason[] = [];
  if (!scan) reasons.push('no_scan');
  else {
    if (diffDays(scan.date, p.date) > rules.staleWeeks * 7) reasons.push('older_than_weeks');
    if (p.currentWeightKg !== null && scan.weightKg !== null && Math.abs(p.currentWeightKg - scan.weightKg) > rules.staleKg) {
      reasons.push('weight_changed');
    }
  }
  if (scan && reasons.length === 0) {
    if (scan.bmrKcal !== null && scan.bmrKcal > 0)
      return {
        kcal: Math.round(scan.bmrKcal),
        source: 'inbody',
        scanDate: scan.date,
        staleReasons: [],
      };
    const lean =
      scan.leanMassKg !== null && scan.leanMassKg > 0
        ? scan.leanMassKg
        : scan.weightKg !== null && scan.bodyFatPct !== null
          ? leanMassKg(scan.weightKg, scan.bodyFatPct)
          : null;
    if (lean !== null)
      return {
        kcal: Math.round(katchMcArdle(lean)),
        source: 'katch_mcardle',
        scanDate: scan.date,
        staleReasons: [],
      };
  }
  const kg = p.currentWeightKg ?? scan?.weightKg ?? null;
  if (kg === null || !p.calc)
    return {
      kcal: null,
      source: null,
      scanDate: scan?.date ?? null,
      staleReasons: reasons,
    };
  return {
    kcal: Math.round(
      mifflinStJeor({
        weightKg: kg,
        heightCm: p.calc.heightCm,
        age: p.calc.age,
        sex: p.calc.sex,
      }),
    ),
    source: 'mifflin_st_jeor',
    scanDate: scan?.date ?? null,
    staleReasons: reasons,
  };
}

// ---- expenditure ----

/** BMR x base factor + burn of done workouts. Factor clamped 1.1..1.6. */
export function dayExpenditure(p: { bmrKcal: number; baseFactor?: number | undefined; burnKcal: number }): {
  base: number;
  burn: number;
  total: number;
} {
  const f = clamp(p.baseFactor ?? DEFAULT_BASE_FACTOR, BASE_FACTOR_RANGE.min, BASE_FACTOR_RANGE.max);
  const base = Math.round(p.bmrKcal * f);
  const burn = Math.max(0, p.burnKcal);
  return { base, burn, total: base + burn };
}

export type EnergyDay = {
  date: IsoDate;
  base: number;
  burn: number;
  total: number;
  future: boolean;
};
export type WeekEnergy = {
  days: EnergyDay[];
  baseKcal: number;
  burnKcal: number;
  totalKcal: number;
  soFar: boolean;
};

/** Mon-Sun of the week containing `date`. Days after `today` carry no burn; `soFar` marks a week still running. */
export function weekEnergy(p: {
  date: IsoDate;
  today: IsoDate;
  bmrKcal: number;
  baseFactor?: number | undefined;
  burnByDate: Readonly<Record<IsoDate, number>>;
}): WeekEnergy {
  const monday = startOfWeek(p.date);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const future = date > p.today;
    return {
      date,
      future,
      ...dayExpenditure({
        bmrKcal: p.bmrKcal,
        baseFactor: p.baseFactor,
        burnKcal: future ? 0 : (p.burnByDate[date] ?? 0),
      }),
    };
  });
  const sum = (k: 'base' | 'burn' | 'total') => days.reduce((s, d) => s + d[k], 0);
  return {
    days,
    baseKcal: sum('base'),
    burnKcal: sum('burn'),
    totalKcal: sum('total'),
    soFar: days.some((d) => d.future),
  };
}

// ---- planned vs done, extra-workout days ----

export type PlannedVsDone = {
  planned: IsoDate[];
  doneDays: IsoDate[];
  plannedDone: IsoDate[];
  missed: IsoDate[];
  extra: IsoDate[];
};

/** Week Mon-Sun: planned days (scheduled), days with a completed log, and the overlap. Missed = planned, past, not done. */
export function plannedVsDone(p: {
  date: IsoDate;
  today: IsoDate;
  scheduledOn: readonly IsoDate[];
  doneOn: readonly IsoDate[];
}): PlannedVsDone {
  const monday = startOfWeek(p.date);
  const week = new Set(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
  const uniq = (xs: readonly IsoDate[]) => [...new Set(xs.filter((d) => week.has(d)))].sort();
  const planned = uniq(p.scheduledOn);
  const doneDays = uniq(p.doneOn);
  const doneSet = new Set(doneDays);
  const plannedSet = new Set(planned);
  return {
    planned,
    doneDays,
    plannedDone: planned.filter((d) => doneSet.has(d)),
    missed: planned.filter((d) => !doneSet.has(d) && d < p.today),
    extra: doneDays.filter((d) => !plannedSet.has(d)),
  };
}

export type ExtraDayLog = {
  status: string;
  startedAt: string;
  /** The planned workout this log belongs to, when any, and the day it is now scheduled on. */
  workoutId: string | null;
  workoutScheduledOn: IsoDate | null;
};

/**
 * Is this log an extra workout on an unplanned day? Only under a plan with low days (zigzag, training/rest); linear or
 * no plan has no low day, so no notice. Planned = a workout is scheduled that local day, or the zigzag plan lists the
 * weekday in `highDays`. A log of the planned workout itself (scheduled that day, e.g. a swap moved it here) is planned.
 */
export function isExtraWorkoutDay(p: {
  log: ExtraDayLog;
  timeZone: string;
  scheduledOn: readonly IsoDate[];
  plan: WeekPlan | null;
}): boolean {
  if (p.log.status !== 'completed') return false;
  if (!p.plan || p.plan.pattern === 'linear') return false;
  const day = localDateOf(p.log.startedAt, p.timeZone);
  if (p.log.workoutId !== null && p.log.workoutScheduledOn === day) return false;
  if (p.scheduledOn.includes(day)) return false;
  if (p.plan.pattern === 'zigzag' && p.plan.highDays.includes(isoWeekday(day))) return false;
  return true;
}

/** Local dates with an extra workout, one entry per day however many logs (earliest log first). */
export function extraWorkoutDays(p: {
  logs: readonly ExtraDayLog[];
  timeZone: string;
  scheduledOn: readonly IsoDate[];
  plan: WeekPlan | null;
}): IsoDate[] {
  const sorted = [...p.logs].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const out = new Set<IsoDate>();
  for (const log of sorted) {
    if (
      isExtraWorkoutDay({
        log,
        timeZone: p.timeZone,
        scheduledOn: p.scheduledOn,
        plan: p.plan,
      })
    )
      out.add(localDateOf(log.startedAt, p.timeZone));
  }
  return [...out];
}
