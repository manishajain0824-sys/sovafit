'use server';

import { revalidatePath } from 'next/cache';
import {
  ACTIVITY_KEYS,
  activityFactor,
  CALC_LIMITS,
  GOAL_DIRECTIONS,
  MACRO_PRESETS,
  snapRate,
  type ActivityLevel,
  type BmrMethod,
  type GoalDirection,
  type MacroPreset,
  type Sex,
} from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { loadMacroPrefill, type MacroPrefill } from '@/lib/nutrition';
import { createServerSupabase } from '@/lib/supabase/server';

// The macro calculator and the coach's answer to a client's goal change (migration 20261208700000). The workspace is
// always requireCoach()'s; the database functions check the coach and the client again (RLS / is_coach_of).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const inRange = (v: unknown, r: { min: number; max: number }): v is number => typeof v === 'number' && Number.isFinite(v) && v >= r.min && v <= r.max;
const isWhole = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
const orNull = <T,>(v: unknown, ok: (x: unknown) => x is T): boolean => v === null || ok(v);

export type SaveMacroInput = {
  clientId: string;
  send: boolean;
  note: string;
  calc: {
    method: BmrMethod;
    sex: Sex;
    age: number | null;
    heightCm: number | null;
    weightKg: number;
    bodyFatPct: number | null;
    leanMassKg: number | null;
    measurementId: string | null;
    activity: ActivityLevel;
    direction: GoalDirection;
    rateLbPerWeek: number;
    preset: MacroPreset;
    bmr: number;
    tdee: number;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    minimum: number;
  };
  goal: { calories: number; protein: number; carbs: number; fat: number };
};
export type SaveMacroOutcome = { ok: true; id: string } | ActionFailure;

/** Everything the browser sent, checked again here (the database checks it a third time). */
function validInput(i: SaveMacroInput): boolean {
  if (typeof i !== 'object' || i === null || !isUuid(i.clientId) || typeof i.send !== 'boolean') return false;
  if (typeof i.note !== 'string' || i.note.length > 500) return false;
  const c = i.calc;
  const g = i.goal;
  if (typeof c !== 'object' || c === null || typeof g !== 'object' || g === null) return false;
  return (
    (c.method === 'katch_mcardle' || c.method === 'mifflin_st_jeor') &&
    (c.sex === 'female' || c.sex === 'male') &&
    orNull(c.age, (v): v is number => inRange(v, CALC_LIMITS.age) && Number.isInteger(v)) &&
    orNull(c.heightCm, (v): v is number => inRange(v, CALC_LIMITS.heightCm)) &&
    inRange(c.weightKg, CALC_LIMITS.weightKg) &&
    orNull(c.bodyFatPct, (v): v is number => inRange(v, CALC_LIMITS.bodyFatPct)) &&
    orNull(c.leanMassKg, (v): v is number => inRange(v, CALC_LIMITS.leanMassKg)) &&
    orNull(c.measurementId, isUuid) &&
    ACTIVITY_KEYS.includes(c.activity) &&
    GOAL_DIRECTIONS.includes(c.direction) &&
    inRange(c.rateLbPerWeek, { min: 0, max: 2 }) &&
    MACRO_PRESETS.some((p) => p.key === c.preset) &&
    isWhole(c.bmr, 10000) && isWhole(c.tdee, 20000) && isWhole(c.calories, 10000) && isWhole(c.minimum, 10000) &&
    isWhole(c.protein, 1000) && isWhole(c.carbs, 1000) && isWhole(c.fat, 1000) &&
    isWhole(g.calories, 10000) && isWhole(g.protein, 1000) && isWhole(g.carbs, 1000) && isWhole(g.fat, 1000)
  );
}

const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

export async function saveMacroCalculation(input: SaveMacroInput): Promise<SaveMacroOutcome> {
  const { workspaceId } = await requireCoach();
  if (!validInput(input)) return fail('macro_calc_invalid', 'action:nutrition.saveCalculation');
  const { clientId, send, note, calc, goal } = input;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('save_nutrition_calculation', {
    p_workspace_id: workspaceId,
    p_client_id: clientId,
    p_send: send,
    p_note: note.trim(),
    p_calc: {
      method: calc.method,
      sex: calc.sex,
      age: calc.age,
      height_cm: r1(calc.heightCm),
      weight_kg: r1(calc.weightKg),
      body_fat_pct: r1(calc.bodyFatPct),
      lean_mass_kg: r1(calc.leanMassKg),
      measurement_id: calc.measurementId,
      activity: calc.activity,
      activity_factor: activityFactor(calc.activity),
      direction: calc.direction,
      rate_lb_week: calc.direction === 'maintain' ? 0 : snapRate(calc.rateLbPerWeek),
      preset: calc.preset,
      bmr: calc.bmr,
      tdee: calc.tdee,
      calories: calc.calories,
      protein_g: calc.protein,
      carbs_g: calc.carbs,
      fat_g: calc.fat,
      minimum_calories: calc.minimum,
    },
    p_goal: { calories: goal.calories, protein_g: goal.protein, carbs_g: goal.carbs, fat_g: goal.fat },
  });
  if (error || !data) {
    return failFor(error, error?.code === '42501' ? 'targets_client_removed' : 'macro_calc_save_failed', 'action:nutrition.saveCalculation');
  }
  revalidatePath('/clients/[clientId]/nutrition', 'page');
  revalidatePath('/clients/[clientId]/food', 'page');
  return { ok: true, id: data };
}

export type PrefillOutcome = { ok: true; prefill: MacroPrefill } | ActionFailure;

/** The picked client's newest scan, last calculation and active goal. */
export async function loadClientMacroPrefill(clientId: string): Promise<PrefillOutcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(clientId)) return fail('request_invalid', 'action:nutrition.prefill');
  const supabase = await createServerSupabase();
  try {
    return { ok: true, prefill: await loadMacroPrefill(supabase, workspaceId, clientId) };
  } catch {
    return fail('macro_prefill_failed', 'action:nutrition.prefill');
  }
}

export type ReviewOutcome = { ok: true } | ActionFailure;

/** Keep or Restore on a client's goal change (the bell's card, the Nutrition tab). */
export async function reviewGoalChange(changeId: string, action: 'keep' | 'restore'): Promise<ReviewOutcome> {
  await requireCoach();
  if (!isUuid(changeId) || (action !== 'keep' && action !== 'restore')) return fail('request_invalid', 'action:nutrition.review');
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('review_nutrition_goal_change', { p_change_id: changeId, p_action: action });
  if (error) {
    const code = error.hint === 'nothing_to_restore' ? 'goal_nothing_to_restore' : error.code === '55000' ? 'goal_review_answered' : error.code === '42501' ? 'targets_client_removed' : 'goal_review_failed';
    return failFor(error, code, 'action:nutrition.review');
  }
  revalidatePath('/clients/[clientId]/nutrition', 'page');
  revalidatePath('/clients/[clientId]/food', 'page');
  return { ok: true };
}
