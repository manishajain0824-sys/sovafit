// Weekly plan (Zigzag) level: a kcal number on the higher or the lower days turned into the extra grams of a higher day,
// and the ends of that level. Pure. The week total never changes (zigzagSplit). The only ends are 300 g per macro and no
// macro below zero; a lower day under the recommended lowest is allowed (the coach is warned, not stopped).

import { MACRO_GRAM_KEYS, type MacroGrams, type NutritionGoal } from '../nutrition/macro-calculator';
import { WEEK_PLAN_MAX_GRAMS, ZIGZAG_MAX_HIGH_DAYS, gramsKcal, zigzagSplit } from './week-plan';

export type LevelGroup = 'high' | 'low';

/** About how far one minus / plus tap moves the picked group. */
export const LEVEL_STEP_KCAL = 10;

const NONE: MacroGrams = { protein: 0, carbs: 0, fat: 0 };
const WEEK: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
const rawKcal = (g: MacroGrams) => 4 * g.protein + 4 * g.carbs + 9 * g.fat;
const count = (higherDays: number) => Math.min(ZIGZAG_MAX_HIGH_DAYS, Math.max(1, Math.round(higherDays)));

/** The proportion the level keeps between protein, carbs and fat extra: the grams as they are; all zero = carbs only. */
export function levelRatio(extra: MacroGrams): MacroGrams {
  const r = { protein: Math.max(0, extra.protein) || 0, carbs: Math.max(0, extra.carbs) || 0, fat: Math.max(0, extra.fat) || 0 };
  return rawKcal(r) > 0 ? r : { ...NONE, carbs: 1 };
}

/** Kcal of a higher day and of the lowest lower day, with `higherDays` higher days in the week. */
export function levelDays(base: NutritionGoal, higherDays: number, extra: MacroGrams): { high: number; low: number } {
  const high = WEEK.slice(WEEK.length - count(higherDays));
  const split = Object.entries(zigzagSplit(base, high, extra));
  return {
    high: base.calories + gramsKcal(extra),
    low: Math.min(...split.filter(([d]) => !high.includes(Number(d))).map(([, v]) => v.calories)),
  };
}

/** Most whole grams of each macro a higher day may add: 300 g, and the lower days keep 0 g or more. */
function mostGrams(base: NutritionGoal, higherDays: number): MacroGrams {
  const n = count(higherDays);
  const out = { ...NONE };
  for (const k of MACRO_GRAM_KEYS) out[k] = Math.max(0, Math.floor(Math.min(WEEK_PLAN_MAX_GRAMS, (base[k] * (7 - n)) / n)));
  return out;
}

/** The ratio without macros that have no room, and how many times of it fit. */
function fit(base: NutritionGoal, ratio: MacroGrams, higherDays: number): { ratio: MacroGrams; most: MacroGrams; times: number } {
  const most = mostGrams(base, higherDays);
  const kept = { ...NONE };
  for (const k of MACRO_GRAM_KEYS) if (most[k] > 0) kept[k] = ratio[k];
  const r = rawKcal(kept) > 0 ? kept : { ...NONE, carbs: 1 };
  const times = Math.min(...MACRO_GRAM_KEYS.filter((k) => r[k] > 0).map((k) => most[k] / r[k]));
  return { ratio: r, most, times };
}

/**
 * The extra grams (whole) worth about `extraKcal` on a higher day, in the ratio. `limitDays` is the week the ends are
 * taken from (3 for scheduled and picked days: a week can have up to three).
 */
export function levelExtra(base: NutritionGoal, ratio: MacroGrams, higherDays: number, extraKcal: number, limitDays: number = higherDays): MacroGrams {
  const f = fit(base, ratio, limitDays);
  const t = Math.max(0, Math.min(f.times, extraKcal / rawKcal(f.ratio)));
  const out = { ...NONE };
  for (const k of MACRO_GRAM_KEYS) out[k] = Math.min(f.most[k], Math.round(f.ratio[k] * t));
  return out;
}

/** The ends of the level: the most a higher day can be, and the lowest a lower day can be. */
export function levelLimits(base: NutritionGoal, ratio: MacroGrams, higherDays: number, limitDays: number = higherDays): { max: number; lowest: number } {
  const days = levelDays(base, higherDays, levelExtra(base, ratio, higherDays, Infinity, limitDays));
  return { max: days.high, lowest: days.low };
}

/** The extra grams that put the picked group at about `kcal`. */
export function levelTarget(base: NutritionGoal, ratio: MacroGrams, higherDays: number, group: LevelGroup, kcal: number, limitDays: number = higherDays): MacroGrams {
  const n = count(higherDays);
  const extraKcal = group === 'high' ? kcal - base.calories : ((base.calories - kcal) * (7 - n)) / n;
  return levelExtra(base, ratio, higherDays, extraKcal, limitDays);
}

/** One minus (-1) or plus (1) tap on the picked group. Returns `extra` unchanged at an end. */
export function levelStep(
  base: NutritionGoal,
  ratio: MacroGrams,
  higherDays: number,
  group: LevelGroup,
  extra: MacroGrams,
  dir: 1 | -1,
  limitDays: number = higherDays,
): MacroGrams {
  const from = levelDays(base, higherDays, extra)[group];
  for (let kcal = LEVEL_STEP_KCAL; kcal <= 10 * LEVEL_STEP_KCAL; kcal += 2) {
    const next = levelTarget(base, ratio, higherDays, group, from + dir * kcal, limitDays);
    if (Math.sign(levelDays(base, higherDays, next)[group] - from) === dir) return next;
  }
  return extra;
}

/**
 * The extra that puts the lower days at exactly `lowest` kcal (at most the daily goal): whole grams near the ratio, then
 * one macro trimmed in 0.1 g steps (stored grams keep one decimal).
 */
export function levelExtraForLowest(base: NutritionGoal, ratio: MacroGrams, higherDays: number, lowest: number, limitDays: number = higherDays): MacroGrams {
  const n = count(higherDays);
  const wanted = Math.max(0, Math.floor(((base.calories - lowest) * (7 - n)) / n));
  const grams = levelExtra(base, ratio, higherDays, wanted, limitDays);
  // Carbs first (0.4 kcal a step), then protein; fat only when it is the only macro in the ratio.
  const key = grams.carbs > 0 || ratio.carbs > 0 ? 'carbs' : ratio.protein > 0 ? 'protein' : 'carbs';
  const start = Math.round(grams[key] * 10);
  for (let off = 0; off <= 200; off++) {
    for (const tenths of [start + off, start - off]) {
      const next = { ...grams, [key]: tenths / 10 };
      if (tenths >= 0 && tenths <= WEEK_PLAN_MAX_GRAMS * 10 && gramsKcal(next) === wanted) return next;
    }
  }
  return grams;
}
