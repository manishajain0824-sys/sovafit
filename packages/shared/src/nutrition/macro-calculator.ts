/**
 * N1 macro calculator (plan: sovafit-ops/plans/nutrition, Luis decisions 8 Dec 2026). Pure math, no storage.
 *
 * - BMR: Katch-McArdle (370 + 21.6 · lean kg) when body fat % or lean mass is known, else Mifflin-St Jeor
 *   (10 · kg + 6.25 · cm − 5 · age, + 5 men / − 161 women).
 * - TDEE: BMR × activity factor (1.2 / 1.375 / 1.55 / 1.725 / 1.9).
 * - Goal: lose / maintain / gain in steps of 0.5 lb a week, at 3,500 kcal per lb (a 1 lb week is 500 kcal a day).
 *   Daily calories are rounded to the nearest 50.
 * - Macros: a preset split in % (or Custom), turned into whole grams at 4 / 4 / 9 kcal per gram; carbs take the
 *   rounding so the grams add back to within a few kcal of the goal. Percents shown always add up to 100.
 * - The suggestion (audit-04 F5, owner decision 14 Dec 2026): a loss pace is capped at the 0.5 lb step at or under 1% of
 *   body weight a week, and the calories never go below the recommended minimum (BMR, or 1,200 kcal women / 1,500 men,
 *   whichever is higher), rounded up to the next 50. Each cap comes with a neutral note (`suggestionNotes`).
 * - A number the coach types by hand is never blocked, only warned about: below the recommended minimum, losing more
 *   than 1% of body weight a week, or gaining more than 0.5%.
 */

import type { Sex } from '../calculators/body-fat';
import { group, KCAL_PER_GRAM, MACRO_LIMITS } from '../food/food';
import { KG_PER_LB } from '../units/units';

export type MacroGramKey = 'protein' | 'carbs' | 'fat';
export const MACRO_GRAM_KEYS: readonly MacroGramKey[] = ['protein', 'carbs', 'fat'];
export type MacroGrams = Record<MacroGramKey, number>;
export type MacroPercents = Record<MacroGramKey, number>;
/** A full daily goal: calories in kcal, macros in whole grams. */
export type NutritionGoal = { calories: number } & MacroGrams;

export type BmrMethod = 'katch_mcardle' | 'mifflin_st_jeor';
export const BMR_METHOD_NAMES: Record<BmrMethod, string> = { katch_mcardle: 'Katch-McArdle', mifflin_st_jeor: 'Mifflin-St Jeor' };

export const ACTIVITY_LEVELS = [
  { key: 'sedentary', label: 'Sedentary', sub: 'Desk job, little exercise', factor: 1.2 },
  { key: 'light', label: 'Light', sub: 'Exercise 1–3 days a week', factor: 1.375 },
  { key: 'moderate', label: 'Moderate', sub: 'Exercise 3–5 days a week', factor: 1.55 },
  { key: 'very', label: 'Very active', sub: 'Hard exercise 6–7 days', factor: 1.725 },
  { key: 'extra', label: 'Extra active', sub: 'Physical job + training', factor: 1.9 },
] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number]['key'];
export const ACTIVITY_KEYS = ACTIVITY_LEVELS.map((a) => a.key) as readonly ActivityLevel[];

export type GoalDirection = 'lose' | 'maintain' | 'gain';
export const GOAL_DIRECTIONS: readonly GoalDirection[] = ['lose', 'maintain', 'gain'];

export const KCAL_PER_LB = 3500;
export const GOAL_RATE_STEP_LB = 0.5;
export const GOAL_RATE_MAX_LB = 2;
/** Safe pace: lose at most 1% of body weight a week, gain at most 0.5%. */
export const SAFE_LOSS_PCT_PER_WEEK = 1;
export const SAFE_GAIN_PCT_PER_WEEK = 0.5;
export const MIN_KCAL: Record<Sex, number> = { female: 1200, male: 1500 };

export type MacroPreset = 'balanced' | 'low_fat' | 'low_carb' | 'high_protein' | 'custom';
const BALANCED: MacroPercents = { protein: 30, carbs: 40, fat: 30 };
export const MACRO_PRESETS: readonly { key: MacroPreset; label: string; percents: MacroPercents | null }[] = [
  { key: 'balanced', label: 'Balanced', percents: BALANCED },
  { key: 'low_fat', label: 'Low fat', percents: { protein: 30, carbs: 50, fat: 20 } },
  { key: 'low_carb', label: 'Low carb', percents: { protein: 35, carbs: 25, fat: 40 } },
  { key: 'high_protein', label: 'High protein', percents: { protein: 40, carbs: 35, fat: 25 } },
  { key: 'custom', label: 'Custom', percents: null },
];

/** The calculator's input limits (also the database's checks on nutrition_calculations). */
export const CALC_LIMITS = {
  weightKg: { min: 25, max: 350 },
  bodyFatPct: { min: 2, max: 75 },
  leanMassKg: { min: 10, max: 200 },
  heightCm: { min: 100, max: 250 },
  age: { min: 13, max: 100 },
} as const;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function mifflinStJeor(p: { weightKg: number; heightCm: number; age: number; sex: Sex }): number {
  return 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
}

export function katchMcArdle(leanKg: number): number {
  return 370 + 21.6 * leanKg;
}

export function leanMassKg(weightKg: number, bodyFatPct: number): number {
  return weightKg * (1 - bodyFatPct / 100);
}

export function pickBmrMethod(p: { bodyFatPct: number | null; leanMassKg: number | null }): BmrMethod {
  return p.bodyFatPct !== null || p.leanMassKg !== null ? 'katch_mcardle' : 'mifflin_st_jeor';
}

export function activityFactor(level: ActivityLevel): number {
  return ACTIVITY_LEVELS.find((a) => a.key === level)?.factor ?? 1.2;
}

export function tdee(bmr: number, level: ActivityLevel): number {
  return Math.round(bmr * activityFactor(level));
}

/** A rate snapped to 0.5 lb steps, 0 up to the max. */
export function snapRate(rateLb: number): number {
  if (!Number.isFinite(rateLb)) return 0;
  return clamp(Math.round(rateLb / GOAL_RATE_STEP_LB) * GOAL_RATE_STEP_LB, 0, GOAL_RATE_MAX_LB);
}

/** The rates the picker offers: 0.5, 1, 1.5, 2 lb a week. */
export function goalRateOptions(): number[] {
  const out: number[] = [];
  for (let r = GOAL_RATE_STEP_LB; r <= GOAL_RATE_MAX_LB + 1e-9; r += GOAL_RATE_STEP_LB) out.push(r);
  return out;
}

/** Daily kcal added (gain) or taken off (lose): rate lb/week × 3,500 / 7. */
export function calorieAdjustment(direction: GoalDirection, rateLbPerWeek: number): number {
  const daily = Math.round((snapRate(rateLbPerWeek) * KCAL_PER_LB) / 7);
  if (direction === 'maintain' || daily === 0) return 0;
  return direction === 'lose' ? -daily : daily;
}

export function roundCalories(kcal: number): number {
  return Math.max(0, Math.round(kcal / 50) * 50);
}

/** BMR, or 1,200 kcal (women) / 1,500 (men), whichever is higher. */
export function recommendedMinimum(bmr: number, sex: Sex): number {
  return Math.max(Math.round(bmr), MIN_KCAL[sex]);
}

/** The recommended minimum as a suggestion: rounded up to the next 50 so it never lands under the minimum. */
export function minimumSuggestion(minimum: number): number {
  return Math.ceil(minimum / 50) * 50;
}

/**
 * The pace the suggestion uses: a loss is capped at the largest 0.5 lb step at or under 1% of body weight a week (the
 * lightest allowed weight, 25 kg, still allows 0.5 lb). A gain is only warned about, never capped; maintain is 0.
 */
export function suggestedRateLb(weightKg: number, direction: GoalDirection, rateLbPerWeek: number): number {
  if (direction === 'maintain') return 0;
  const picked = snapRate(rateLbPerWeek);
  if (direction === 'gain') return picked;
  const capLb = ((weightKg / KG_PER_LB) * SAFE_LOSS_PCT_PER_WEEK) / 100;
  const capStep = Math.max(GOAL_RATE_STEP_LB, Math.floor((capLb + 1e-9) / GOAL_RATE_STEP_LB) * GOAL_RATE_STEP_LB);
  return Math.min(picked, capStep);
}

/** Why the suggestion differs from the plain math: the pace was capped, or the calories raised to the minimum. */
export type SuggestionNote = { code: 'rate_capped'; rateLb: number } | { code: 'raised_to_minimum'; calories: number };

/**
 * Plain, neutral lines for the notes. The coach can always type another number by hand; a client is pointed to their
 * coach. No "safe" / "unsafe" claims.
 */
export function suggestionNotes(notes: readonly SuggestionNote[], audience: 'coach' | 'client'): string[] {
  return notes.map((n) => {
    if (n.code === 'rate_capped') {
      return audience === 'coach'
        ? `The suggestion uses ${n.rateLb} lb a week, about 1% of body weight. You can type different calories by hand.`
        : `Your suggestion uses ${n.rateLb} lb a week, about 1% of your body weight. If you'd like a different pace, talk to your coach.`;
    }
    return audience === 'coach'
      ? `The suggestion starts at ${group(n.calories)} kcal a day, the recommended minimum for this client. You can type a lower number by hand.`
      : `Your suggestion starts at ${group(n.calories)} kcal a day, the recommended minimum. If you'd like a different target, talk to your coach.`;
  });
}

export type GoalWarning = { code: 'below_minimum' | 'rate_too_fast'; text: string };

export function goalWarnings(p: {
  calories: number;
  bmr: number;
  sex: Sex;
  weightKg: number;
  direction: GoalDirection;
  rateLbPerWeek: number;
}): GoalWarning[] {
  const out: GoalWarning[] = [];
  const min = recommendedMinimum(p.bmr, p.sex);
  if (p.calories < min) {
    out.push({ code: 'below_minimum', text: `Below the recommended minimum of ${group(min)} kcal a day. You can still send it.` });
  }
  if (p.direction !== 'maintain') {
    const pct = p.direction === 'lose' ? SAFE_LOSS_PCT_PER_WEEK : SAFE_GAIN_PCT_PER_WEEK;
    const safeLb = ((p.weightKg / KG_PER_LB) * pct) / 100;
    if (snapRate(p.rateLbPerWeek) > safeLb + 1e-9) {
      out.push({
        code: 'rate_too_fast',
        text: `Faster than ${pct}% of body weight a week (${Math.round(safeLb * 10) / 10} lb). You can still send it.`,
      });
    }
  }
  return out;
}

export function kcalFromGrams(g: MacroGrams): number {
  return g.protein * KCAL_PER_GRAM.protein + g.carbs * KCAL_PER_GRAM.carbs + g.fat * KCAL_PER_GRAM.fat;
}

/** Whole numbers that add up to `total`, as close to the shares as possible (largest remainder). */
function apportion(shares: MacroPercents, total: number): MacroPercents {
  const sum = shares.protein + shares.carbs + shares.fat;
  if (sum <= 0) return { protein: 0, carbs: 0, fat: 0 };
  const raw = MACRO_GRAM_KEYS.map((k) => ({ k, v: (shares[k] / sum) * total }));
  const out = { protein: 0, carbs: 0, fat: 0 };
  for (const r of raw) out[r.k] = Math.floor(r.v);
  let left = total - (out.protein + out.carbs + out.fat);
  // Ties go in protein, carbs, fat order (sort is stable).
  for (const r of [...raw].sort((a, b) => (b.v - Math.floor(b.v)) - (a.v - Math.floor(a.v)))) {
    if (left <= 0) break;
    out[r.k] += 1;
    left -= 1;
  }
  return out;
}

/**
 * Whole grams for a split that add up to the calories exactly (4 · P + 4 · C + 9 · F = calories): protein is rounded,
 * fat moves to the nearest whole gram that leaves a multiple of 4 kcal (at most 2 g off; 9 ≡ 1 mod 4), and carbs take
 * the rest. Only when carbs would go below 0 (a split with almost no carbs) can the total differ.
 */
export function gramsFromPercents(calories: number, p: MacroPercents): MacroGrams {
  const kcal = Math.max(0, Math.round(calories));
  const protein = Math.max(0, Math.round((kcal * p.protein) / 100 / KCAL_PER_GRAM.protein));
  const rawFat = (kcal * p.fat) / 100 / KCAL_PER_GRAM.fat;
  // Fat grams f with (kcal − 4 · protein − 9 · f) divisible by 4, i.e. f ≡ kcal (mod 4); the closest to the raw value.
  const want = ((kcal % 4) + 4) % 4;
  const base = Math.floor(rawFat);
  let fat = Math.max(0, Math.round(rawFat));
  let best = Number.POSITIVE_INFINITY;
  for (let f = Math.max(0, base - 3); f <= base + 4; f++) {
    if (((f % 4) + 4) % 4 !== want) continue;
    const d = Math.abs(f - rawFat);
    if (d < best) {
      best = d;
      fat = f;
    }
  }
  const carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);
  return { protein, carbs: Math.round(carbs), fat };
}

/** Whole percents of the grams' calories, always adding up to 100 (all 0 when there are none). */
export function percentsFromGrams(g: MacroGrams): MacroPercents {
  return apportion({ protein: g.protein * 4, carbs: g.carbs * 4, fat: g.fat * 9 }, 100);
}

/** One macro's percent changed: the other two share what is left in their old proportion (whole, adding to 100). */
export function adjustPercent(p: MacroPercents, key: MacroGramKey, value: number): MacroPercents {
  const v = Math.round(clamp(Number.isFinite(value) ? value : 0, 0, 100));
  const others = MACRO_GRAM_KEYS.filter((k) => k !== key);
  const [a, b] = others as [MacroGramKey, MacroGramKey];
  const weights = p[a] + p[b] > 0 ? { [a]: p[a], [b]: p[b] } : { [a]: 1, [b]: 1 };
  const rest = apportion({ protein: 0, carbs: 0, fat: 0, ...weights }, 100 - v);
  return { ...rest, [key]: v };
}

/** Edit as %: the calories stay, the grams follow the new split. */
export function setMacroPercent(goal: NutritionGoal, key: MacroGramKey, value: number): NutritionGoal {
  const p = adjustPercent(percentsFromGrams(goal), key, value);
  return { calories: goal.calories, ...gramsFromPercents(goal.calories, p) };
}

/** Edit as grams: whole grams, never negative, and calories become what the grams add up to. */
export function setMacroGrams(goal: NutritionGoal, key: MacroGramKey, value: number): NutritionGoal {
  const g: MacroGrams = { protein: goal.protein, carbs: goal.carbs, fat: goal.fat, [key]: Math.max(0, Math.round(Number.isFinite(value) ? value : 0)) };
  return { calories: kcalFromGrams(g), ...g };
}

/** Edit calories: the split stays, the grams follow. */
export function setGoalCalories(goal: NutritionGoal, calories: number): NutritionGoal {
  const kcal = Math.max(0, Math.round(Number.isFinite(calories) ? calories : 0));
  const p = kcalFromGrams(goal) > 0 ? percentsFromGrams(goal) : BALANCED;
  return { calories: kcal, ...gramsFromPercents(kcal, p) };
}

/** A number box on the client's My goals screen: calories, a macro's percent or a macro's grams. */
export type GoalField = 'calories' | `${MacroGramKey}-pct` | `${MacroGramKey}-g`;

/** The goal after typing `typed` into one box, starting from `from`. */
export function typedGoal(from: NutritionGoal, field: GoalField, typed: number): NutritionGoal {
  if (field === 'calories') return setGoalCalories(from, typed);
  const [key, unit] = field.split('-') as [MacroGramKey, 'pct' | 'g'];
  return unit === 'pct' ? setMacroPercent(from, key, typed) : setMacroGrams(from, key, typed);
}

/** The goal while the client types, and the goal as it was when typing began in the current box (null: none yet). */
export type GoalTyping = { goal: NutritionGoal; typing: { field: GoalField; from: NutritionGoal } | null };

/**
 * One keystroke in a box. Each keystroke is applied to the goal as it was when typing in that box began, never to the
 * last keystroke's rounded result: typing 2000 passes 2, 20 and 200 kcal, whose whole grams would wreck the split.
 * Moving to another box (or `typing: null` after leaving one) starts from the current goal.
 */
export function typeIntoGoal(state: GoalTyping, field: GoalField, typed: number): GoalTyping {
  const from = state.typing?.field === field ? state.typing.from : state.goal;
  return { goal: typedGoal(from, field, typed), typing: { field, from } };
}

export type MacroCalcInput = {
  weightKg: number;
  bodyFatPct: number | null;
  /** Typed lean mass (InBody LBM); used when body fat % is blank. */
  leanMassKg?: number | null;
  heightCm: number | null;
  age: number | null;
  sex: Sex;
  activity: ActivityLevel;
  direction: GoalDirection;
  rateLbPerWeek: number;
  preset: MacroPreset;
  /** The split for Custom. */
  customPercents?: MacroPercents | null;
};

export type MacroCalcResult = {
  method: BmrMethod;
  leanMassKg: number | null;
  bmr: number;
  /** Mifflin-St Jeor for comparison (null without height or age). */
  bmrMifflin: number | null;
  tdee: number;
  /** The pace the suggestion used (lb a week, 0.5 steps): the pick, capped for a loss at about 1% of body weight. */
  rateLbPerWeek: number;
  /** Daily kcal from that pace. */
  adjustment: number;
  /** The suggestion: TDEE + adjustment rounded to 50, never under the minimum. */
  calories: number;
  minimum: number;
  percents: MacroPercents;
  grams: MacroGrams;
  warnings: GoalWarning[];
  /** Why the suggestion differs from the plain math (empty when it doesn't). */
  notes: SuggestionNote[];
};

/**
 * The whole calculation, or null when there is not enough to work with (no body fat and no height or age), an input
 * cannot be true (a typed lean mass above body weight, or custom percents that do not add to 100), or the numbers
 * can't give one (weight not a positive number, BMR not finite).
 */
export function calculateMacros(input: MacroCalcInput): MacroCalcResult | null {
  if (!Number.isFinite(input.weightKg) || input.weightKg <= 0) return null;
  const lbmTyped = input.leanMassKg ?? null;
  if (input.bodyFatPct === null && lbmTyped !== null && lbmTyped > input.weightKg) return null;
  const custom = input.preset === 'custom' ? input.customPercents : null;
  if (custom && Math.abs(custom.protein + custom.carbs + custom.fat - 100) > 0.5) return null;
  const method = pickBmrMethod({ bodyFatPct: input.bodyFatPct, leanMassKg: lbmTyped });
  const mifflinRaw =
    input.heightCm !== null && input.age !== null
      ? Math.round(mifflinStJeor({ weightKg: input.weightKg, heightCm: input.heightCm, age: input.age, sex: input.sex }))
      : null;
  const mifflin = mifflinRaw !== null && Number.isFinite(mifflinRaw) ? mifflinRaw : null;
  let lean: number | null = null;
  let bmr: number;
  if (method === 'katch_mcardle') {
    const l = input.bodyFatPct !== null ? leanMassKg(input.weightKg, input.bodyFatPct) : lbmTyped;
    if (l === null) return null;
    lean = l;
    bmr = Math.round(katchMcArdle(l));
  } else {
    if (mifflin === null) return null;
    bmr = mifflin;
  }
  if (!Number.isFinite(bmr)) return null;
  const t = tdee(bmr, input.activity);
  const picked = input.direction === 'maintain' ? 0 : snapRate(input.rateLbPerWeek);
  const rate = suggestedRateLb(input.weightKg, input.direction, input.rateLbPerWeek);
  const adjustment = calorieAdjustment(input.direction, rate);
  const minimum = recommendedMinimum(bmr, input.sex);
  const plain = roundCalories(t + adjustment);
  const calories = plain < minimum ? minimumSuggestion(minimum) : plain;
  const notes: SuggestionNote[] = [];
  if (rate < picked) notes.push({ code: 'rate_capped', rateLb: rate });
  if (calories !== plain) notes.push({ code: 'raised_to_minimum', calories });
  const preset = MACRO_PRESETS.find((p) => p.key === input.preset);
  const percents = preset?.percents ?? input.customPercents ?? BALANCED;
  return {
    method,
    leanMassKg: lean === null ? null : Math.round(lean * 10) / 10,
    bmr,
    bmrMifflin: mifflin,
    tdee: t,
    rateLbPerWeek: rate,
    adjustment,
    calories,
    minimum,
    percents,
    grams: gramsFromPercents(calories, percents),
    warnings: goalWarnings({ calories, bmr, sex: input.sex, weightKg: input.weightKg, direction: input.direction, rateLbPerWeek: rate }),
    notes,
  };
}

/** Recommended ranges: protein 1.6–2.2 g/kg, carbs 40–55%, fat 20–35% of calories (whole grams). */
export function macroRanges(calories: number, weightKg: number): Record<MacroGramKey, { min: number; max: number }> {
  return {
    protein: { min: Math.round(1.6 * weightKg), max: Math.round(2.2 * weightKg) },
    carbs: { min: Math.round((calories * 0.4) / 4), max: Math.round((calories * 0.55) / 4) },
    fat: { min: Math.round((calories * 0.2) / 9), max: Math.round((calories * 0.35) / 9) },
  };
}

/** Why a client's own goal can't be saved (empty when it can): the coach's floor is hard for the client. */
export function clientGoalProblems(goal: NutritionGoal, floor: number | null): string[] {
  const out: string[] = [];
  if (!(goal.calories >= 0 && goal.calories <= MACRO_LIMITS.calories)) out.push(`Calories can be at most ${group(MACRO_LIMITS.calories)} kcal.`);
  for (const k of MACRO_GRAM_KEYS) {
    if (!(goal[k] >= 0 && goal[k] <= MACRO_LIMITS[k])) out.push(`${k[0]!.toUpperCase()}${k.slice(1)} can be at most ${MACRO_LIMITS[k]} g.`);
  }
  if (floor !== null && goal.calories < floor) out.push(`Lowest allowed: ${group(floor)} kcal (set by your coach).`);
  return out;
}

const NAMES: Record<keyof NutritionGoal, string> = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
const GOAL_KEYS: readonly (keyof NutritionGoal)[] = ['calories', 'protein', 'carbs', 'fat'];

/** "Calories 1,850 → 2,000 kcal", one line per changed number (every number when there was no goal before). */
export function goalChangeSummary(before: Partial<Record<keyof NutritionGoal, number | null>> | null, after: Partial<Record<keyof NutritionGoal, number | null>>): string[] {
  const out: string[] = [];
  for (const k of GOAL_KEYS) {
    const unit = k === 'calories' ? ' kcal' : ' g';
    const a = after[k] ?? null;
    const b = before ? (before[k] ?? null) : null;
    if (a === b) continue;
    const fmt = (n: number | null) => (n === null ? '—' : group(Math.round(n)));
    out.push(before === null ? `${NAMES[k]} ${fmt(a)}${unit}` : `${NAMES[k]} ${fmt(b)} → ${fmt(a)}${unit}`);
  }
  return out;
}

export const CM_PER_IN = 2.54;

/** Centimetres as whole feet and inches to 1 decimal (5 ft 11.9 in, never 5 ft 12 in). */
export function cmToFeetInches(cm: number): { ft: number; inch: number } {
  const total = cm / CM_PER_IN;
  let ft = Math.floor(total / 12);
  let inch = Math.round((total - ft * 12) * 10) / 10;
  if (inch >= 12) {
    ft += 1;
    inch = 0;
  }
  return { ft, inch };
}

/** Feet and inches as centimetres to 1 decimal (stored metric). */
export function feetInchesToCm(ft: number, inch: number): number {
  return Math.round((ft * 12 + inch) * CM_PER_IN * 10) / 10;
}

/** This client's safe pace in lb a week (1% of body weight to lose, 0.5% to gain), to 1 decimal; 0 to maintain. */
export function safeRateLb(weightKg: number, direction: GoalDirection): number {
  if (direction === 'maintain') return 0;
  const pct = direction === 'lose' ? SAFE_LOSS_PCT_PER_WEEK : SAFE_GAIN_PCT_PER_WEEK;
  return Math.round(((weightKg / KG_PER_LB) * pct) / 100 * 10) / 10;
}

/** A rate in lb a week as % of body weight, to 2 decimals. */
export function ratePercentOfWeight(weightKg: number, rateLbPerWeek: number): number {
  if (weightKg <= 0) return 0;
  return Math.round((rateLbPerWeek / (weightKg / KG_PER_LB)) * 100 * 100) / 100;
}
