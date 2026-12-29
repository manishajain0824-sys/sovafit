import { PLAN_DAY_WORDS, SCAN_STALE_KG, SCAN_STALE_WEEKS, formatWeight, bmrForDay, dayExpenditure, diffDays, formatIntakeProjection, intakeProjection, type IsoDate, type WeekPlan } from '@caltracker/shared';
import type { EnergyData } from '@/lib/energy';
import { shortDate } from '@/lib/meal-plan-week';

/** What the plan page's calories card shows besides the goal: resting energy, maintenance and the client's weight. */
export type CalorieFigures = {
  bmr: number | null;
  maintenance: number | null;
  weightKg: number | null;
  unit: 'lb' | 'kg';
  /** Where the BMR came from, and the weigh-in it used (the "Source: formula from weight and height · weigh-in 18 Dec" line). */
  source: 'inbody' | 'katch' | 'mifflin' | 'none';
  sourceDate: IsoDate | null;
  /** Whole weeks since the newest InBody scan when it is too old to use ("The InBody scan is 14 weeks old, ..."); null otherwise. */
  oldScanWeeks: number | null;
  /** The weight has moved more than SCAN_STALE_KG since the newest InBody scan, so the scan is not used. */
  weightMoved: boolean;
};

const latest = <T extends { date: IsoDate }>(rows: readonly T[], day: IsoDate): T | null =>
  rows.filter((r) => r.date <= day).reduce<T | null>((b, r) => (b === null || r.date > b.date ? r : b), null);

/** Pure: BMR and maintenance as the Energy card works them out (shared functions only). */
export function calorieFigures(e: Pick<EnergyData, 'scans' | 'weighIns' | 'profile' | 'baseFactor' | 'today' | 'units'>): CalorieFigures {
  const bmrDay = bmrForDay(e.scans, e.weighIns, e.profile, e.today);
  const bmr = bmrDay.kcal;
  const newestScan = e.scans.filter((s) => s.bmrKcal != null && s.bmrKcal > 0 && s.date <= e.today).reduce<IsoDate | null>((b, s) => (b === null || s.date > b ? s.date : b), null);
  const oldScanWeeks = bmrDay.stale.includes('scan_old') && newestScan !== null && diffDays(newestScan, e.today) > SCAN_STALE_WEEKS * 7 ? Math.floor(diffDays(newestScan, e.today) / 7) : null;
  const w = latest(e.weighIns, e.today)?.weightKg ?? latest(e.scans.filter((s) => s.weightKg != null).map((s) => ({ date: s.date, weightKg: s.weightKg as number })), e.today)?.weightKg ?? null;
  return { bmr, maintenance: dayExpenditure(bmr, e.baseFactor, 0).base, weightKg: w, unit: e.units, source: bmrDay.source, sourceDate: bmrDay.date, oldScanWeeks, weightMoved: bmrDay.stale.includes('scan_weight_moved') };
}

const dayMonthOf = (d: IsoDate) => shortDate(d).replace(/^\w+ /, '');
/** The lines under the drawer's ⓘ: where the BMR came from, then why a scan was not used. */
export function bmrSourceLines(f: CalorieFigures): string[] {
  const on = f.sourceDate ? ` · ${dayMonthOf(f.sourceDate)}` : '';
  const out: string[] = [];
  if (f.source === 'inbody') out.push(`Source: InBody scan${on}`);
  else if (f.source === 'katch') out.push(`Source: formula from lean mass${on}`);
  else if (f.source === 'mifflin') out.push(`Source: formula from weight and height${f.sourceDate ? ` · weigh-in ${dayMonthOf(f.sourceDate)}` : ''}`);
  if (f.oldScanWeeks !== null) out.push(`The InBody scan is ${f.oldScanWeeks} weeks old, so this uses a formula until there is a new scan.`);
  if (f.weightMoved) out.push(`Weight has moved more than ${formatWeight(SCAN_STALE_KG, f.unit)} since the InBody scan, so this uses a formula until there is a new scan.`);
  return out;
}

export type IntakeWords = { weekly: string; fourWeeks: string | null; chip: string | null; warnings: string[] };

/** "At this intake" words for a goal (the shared intake-projection words). Null when maintenance is unknown. */
export function intakeWords(goal: number, f: CalorieFigures): IntakeWords | null {
  const p = intakeProjection({ goalKcal: goal, maintenanceKcal: f.maintenance, weightKg: f.weightKg, unit: f.unit });
  if (!p) return null;
  const t = formatIntakeProjection(p, { weightKg: f.weightKg, unit: f.unit, verb: 'save it' });
  return { weekly: t.weekly, fourWeeks: t.fourWeeks, chip: p.chip, warnings: t.warnings };
}

export const goalSavedLine = (kcal: number) => PLAN_DAY_WORDS.goalSaved(kcal);

/**
 * The line after a goal save, from her weekly plan before and after (the page reads it again once the goal is saved).
 * It claims "back to Linear" only when that really happened, "Higher days stay." only when a zigzag really stayed, and nothing
 * about her weekly plan when either side is unknown (the re-read failed).
 */
export function goalSavedNote(kcal: number, name: string, before: WeekPlan | null, after: WeekPlan | null): string {
  if (before?.pattern === 'zigzag' && after?.pattern === 'linear') return PLAN_DAY_WORDS.goalSavedReset(kcal, name);
  if (before?.pattern === 'zigzag' && after?.pattern === 'zigzag') return PLAN_DAY_WORDS.goalSaved(kcal);
  return PLAN_DAY_WORDS.goalSavedPlain(kcal);
}

const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** "Higher days Sat + Sun" under the drawer's read-only Weekly plan row; null when the plan has no higher days. */
export function higherDaysCaption(highDays: readonly number[] | null | undefined): string | null {
  const names = [...(highDays ?? [])].sort((a, b) => a - b).map((d) => SHORT_DAYS[d - 1]).filter((n): n is string => !!n);
  return names.length > 0 ? `Higher days ${names.join(' + ')}` : null;
}

/** The drawer's goal field against the saved goal: what Save may do. Digits and commas only; empty or 0 is not a goal. */
export function goalEdit(text: string, saved: number | null): { kcal: number | null; dirty: boolean; canSave: boolean } {
  const t = text.replace(/[,\s]/g, '');
  const kcal = /^\d+$/.test(t) && Number(t) > 0 ? Number(t) : null;
  const dirty = kcal !== saved;
  return { kcal, dirty, canSave: kcal !== null && dirty };
}

/** What Save sends to set_nutrition_targets: the new goal, her grams unchanged (a blank gram is left out). */
export function targetsInput(kcal: number, grams: { protein: number | null; carbs: number | null; fat: number | null }): Record<'calories' | 'protein' | 'carbs' | 'fat', string> | Record<string, string> {
  return {
    calories: String(kcal),
    ...(grams.protein !== null ? { protein: String(grams.protein) } : {}),
    ...(grams.carbs !== null ? { carbs: String(grams.carbs) } : {}),
    ...(grams.fat !== null ? { fat: String(grams.fat) } : {}),
  };
}

/** The drawer's read-only "Weekly plan" row. */
export const weeklyRow = (plan: WeekPlan | null | undefined): { pattern: string; caption: string | null } => ({
  pattern: plan?.pattern === 'training_rest' ? 'Training / rest' : plan?.pattern === 'zigzag' ? 'Zigzag' : 'Linear',
  caption: plan?.pattern === 'zigzag' ? higherDaysCaption(plan.highDays) : null,
});
