/**
 * What a daily calorie goal does to body weight, for the coach "Edit calories" block (MJ, 22 Dec 2026).
 * Pure math and wording, no storage. Weekly change = (goal - maintenance) * 7 / 3,500 kcal per lb.
 */

import { DAY_FLOOR_KCAL } from '../food/week-plan';
import { group } from '../food/food';
import { KG_PER_LB } from '../units/units';
import { KCAL_PER_LB, SAFE_GAIN_PCT_PER_WEEK, SAFE_LOSS_PCT_PER_WEEK } from './macro-calculator';

export type ProjectionUnit = 'lb' | 'kg';
export type ProjectionDirection = 'lose' | 'gain' | 'hold';

export type IntakeProjection = {
  direction: ProjectionDirection;
  /** Amount per week in the client's unit, never negative, 1 decimal. */
  weekly: number;
  /** Amount over 4 weeks in the client's unit, never negative, 1 decimal. */
  fourWeeks: number;
  /** Faster than the safe share of body weight a week (loss 1%, gain 0.5%). False when weight is unknown. */
  tooFast: boolean;
  /** Goal is below the 1,200 kcal day floor. */
  belowMinimum: boolean;
  /** kcal a day against maintenance: '−250', '−1,050', '+250'. Null at maintenance (no chip is shown). */
  chip: string | null;
};

const round1 = (n: number): number => Math.round(n * 10) / 10;

export function intakeProjection(p: {
  goalKcal: number;
  maintenanceKcal: number | null | undefined;
  weightKg: number | null | undefined;
  unit: ProjectionUnit;
}): IntakeProjection | null {
  const m = p.maintenanceKcal;
  if (m === null || m === undefined || !Number.isFinite(m) || m <= 0 || !Number.isFinite(p.goalKcal)) return null;
  const diff = Math.round(p.goalKcal - m);
  const weeklyLb = (diff * 7) / KCAL_PER_LB;
  const absLb = Math.abs(weeklyLb);
  const toUnit = (lb: number): number => round1(p.unit === 'lb' ? lb : lb * KG_PER_LB);
  const direction: ProjectionDirection = diff < 0 ? 'lose' : diff > 0 ? 'gain' : 'hold';

  let tooFast = false;
  if (p.weightKg && p.weightKg > 0 && direction !== 'hold') {
    const pct = direction === 'lose' ? SAFE_LOSS_PCT_PER_WEEK : SAFE_GAIN_PCT_PER_WEEK;
    tooFast = absLb > ((p.weightKg / KG_PER_LB) * pct) / 100 + 1e-9;
  }

  return {
    direction,
    weekly: toUnit(absLb),
    fourWeeks: toUnit(absLb * 4),
    tooFast,
    belowMinimum: p.goalKcal < DAY_FLOOR_KCAL,
    chip: direction === 'hold' ? null : diff > 0 ? `+${group(diff)}` : `−${group(-diff)}`,
  };
}

/** The change over `days` days of the same intake, in the client's unit, never negative, 1 decimal (a temporary calorie week). */
export function intakeChangeOver(p: { goalKcal: number; maintenanceKcal: number; days: number; unit: ProjectionUnit }): number {
  const lb = (Math.abs(Math.round(p.goalKcal - p.maintenanceKcal)) * p.days) / KCAL_PER_LB;
  return round1(p.unit === 'lb' ? lb : lb * KG_PER_LB);
}

export type IntakeProjectionText = { weekly: string; fourWeeks: string | null; warnings: string[] };

/** `verb` finishes "You can still ...", e.g. 'save it' or 'send it'. */
export function formatIntakeProjection(
  proj: IntakeProjection,
  o: { weightKg: number | null | undefined; unit: ProjectionUnit; verb: string },
): IntakeProjectionText {
  const weekly =
    proj.direction === 'hold'
      ? 'weight stays about the same'
      : `≈ ${proj.weekly} ${o.unit} ${proj.direction === 'lose' ? 'lost' : 'gained'} a week`;
  const fourWeeks = proj.direction === 'hold' ? null : `${proj.fourWeeks} ${o.unit} in 4 weeks`;
  const warnings: string[] = [];
  if (proj.tooFast && o.weightKg && o.weightKg > 0) {
    const pct = proj.direction === 'lose' ? SAFE_LOSS_PCT_PER_WEEK : SAFE_GAIN_PCT_PER_WEEK;
    const safeLb = ((o.weightKg / KG_PER_LB) * pct) / 100;
    warnings.push(
      `Faster than ${pct}% of body weight a week (${round1(o.unit === 'lb' ? safeLb : safeLb * KG_PER_LB)} ${o.unit}). You can still ${o.verb}.`,
    );
  }
  if (proj.belowMinimum) {
    warnings.push(`Below the ${group(DAY_FLOOR_KCAL)} kcal minimum. You can still ${o.verb}.`);
  }
  return { weekly, fourWeeks, warnings };
}
