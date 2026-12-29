'use server';

import { revalidatePath } from 'next/cache';
import { IsoDateSchema, TEMP_GOAL_LABEL_MAX, type ErrorCode, type IsoDate, type WeekPlan } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { clientDays, readTempGoals, type TempGoalsData } from '@/lib/temp-goals';

// Temporary calorie weeks (migration 20261224080000). The workspace is always requireCoach()'s. The database checks the
// dates by the client's own clock, the overlap, who may write and a paused client; the client never can write.

type DbError = { code?: string; hint?: string; details?: string | null; message: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isDate = (v: unknown): v is IsoDate => IsoDateSchema.safeParse(v).success;

function refresh() {
  revalidatePath('/clients/[clientId]/nutrition', 'page');
  revalidatePath('/clients/[clientId]/food', 'page');
}

/** The stretches that are not over, and what the form needs around them. Read only. */
export async function loadTempGoals(clientId: string): Promise<{ ok: true; data: TempGoalsData } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:nutrition.loadTempGoals';
  if (!isUuid(clientId)) return fail('request_invalid', where);
  try {
    return { ok: true, data: await readTempGoals(await createServerSupabase(), workspaceId, clientId) };
  } catch (e) {
    return failFor({ message: e instanceof Error ? e.message : String(e) }, 'temp_goals_load_failed', where);
  }
}

export type SaveTempGoalInput = {
  clientId: string;
  /** An existing stretch that has not started, or null for a new one. */
  id: string | null;
  startsOn: IsoDate;
  endsOn: IsoDate;
  calories: number;
  label: string;
  plan: WeekPlan;
};
export type StretchClash = { label: string | null; startsOn: IsoDate; endsOn: IsoDate };
export type SaveTempGoalOutcome =
  | { ok: true; id: string; floor: number; underMinimum: boolean }
  | (ActionFailure & { clash?: StretchClash });

/** The clashing stretch named in the refusal's detail; undefined when it can't be read. */
function clashIn(details: string | null | undefined): StretchClash | undefined {
  try {
    const d = JSON.parse(details ?? '') as { label?: unknown; starts_on?: unknown; ends_on?: unknown } | null;
    if (!d || !isDate(d.starts_on) || !isDate(d.ends_on)) return undefined;
    return { label: typeof d.label === 'string' ? d.label : null, startsOn: d.starts_on, endsOn: d.ends_on };
  } catch {
    return undefined;
  }
}

function saveCode(e: DbError | null, editing: boolean): ErrorCode {
  switch (e?.hint) {
    case 'bad_date': return 'temp_goal_bad_date';
    case 'overlap': return 'temp_goal_overlap';
    case 'already_started': return 'temp_goal_changed';
    case 'no_base_goal': return 'week_plan_no_goal';
    case 'macro_below_zero':
    case 'lower_day_zero': return 'temp_goal_too_low';
  }
  // 42501 also means the edited stretch is gone (removed in another tab).
  return e?.code === '42501' ? (editing ? 'temp_goal_changed' : 'targets_client_removed') : e?.code === '22023' ? 'request_invalid' : 'temp_goal_save_failed';
}

export async function saveTempGoal(input: SaveTempGoalInput): Promise<SaveTempGoalOutcome> {
  const { workspaceId } = await requireCoach();
  const where = 'action:nutrition.saveTempGoal';
  const ok =
    typeof input === 'object' && input !== null && isUuid(input.clientId) && (input.id === null || isUuid(input.id)) &&
    isDate(input.startsOn) && isDate(input.endsOn) && Number.isInteger(input.calories) &&
    typeof input.label === 'string' && input.label.trim().length <= TEMP_GOAL_LABEL_MAX &&
    typeof input.plan === 'object' && input.plan !== null && (input.plan.pattern === 'linear' || input.plan.pattern === 'zigzag');
  if (!ok) return fail('request_invalid', where);
  const zig = input.plan.pattern === 'zigzag' ? input.plan : null;
  const plan = zig ? { pattern: 'zigzag', highDays: [...zig.highDays], extra: { protein: zig.extra.protein, carbs: zig.extra.carbs, fat: zig.extra.fat } } : { pattern: 'linear' };
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('save_nutrition_temp_goal', {
    p_workspace_id: workspaceId,
    p_client_id: input.clientId,
    p_starts_on: input.startsOn,
    p_ends_on: input.endsOn,
    p_calories: input.calories,
    p_plan: plan,
    p_high_days_from: zig?.highDaysFrom === 'scheduled' ? 'scheduled' : 'weekdays',
    ...(input.label.trim() ? { p_label: input.label.trim() } : {}),
    ...(input.id ? { p_id: input.id } : {}),
  });
  if (error || !data) {
    const out = failFor(error, saveCode(error, input.id !== null), where);
    const clash = out.code === 'temp_goal_overlap' ? clashIn(error?.details) : undefined;
    return clash ? { ...out, clash } : out;
  }
  refresh();
  const saved = data as unknown as { id: string; floor_kcal: number | string; under_minimum: boolean };
  return { ok: true, id: saved.id, floor: Number(saved.floor_kcal), underMinimum: saved.under_minimum === true };
}

/**
 * Shorten (`endsOn` = the new last day) or remove (null). `stillToday`: after a removal the stretch still covers what may
 * be the client's today (their time zone is not known), so the screen can say when the normal goal is really back.
 */
export async function endTempGoal(clientId: string, id: string, endsOn: IsoDate | null): Promise<{ ok: true; stillToday: IsoDate | null } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:nutrition.endTempGoal';
  if (!isUuid(clientId) || !isUuid(id) || (endsOn !== null && !isDate(endsOn))) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('end_nutrition_temp_goal', { p_id: id, ...(endsOn ? { p_ends_on: endsOn } : {}) });
  if (error) {
    const code: ErrorCode =
      error.hint === 'bad_date' ? 'temp_goal_bad_end'
      : error.hint === 'already_over' || error.hint === 'not_started' || error.code === '42501' ? 'temp_goal_changed'
      : endsOn === null ? 'temp_goal_remove_failed' : 'temp_goal_save_failed';
    return failFor(error, code, where);
  }
  refresh();
  if (endsOn !== null) return { ok: true, stillToday: null };
  // The removal is done; a failed look afterwards must not read as a failed removal.
  try {
    const [{ earliest }, left] = await Promise.all([
      clientDays(supabase, workspaceId, clientId),
      supabase.from('nutrition_temp_goals').select('ends_on').eq('id', id).maybeSingle(),
    ]);
    const until = left.data?.ends_on ?? null;
    return { ok: true, stillToday: until !== null && until >= earliest ? until : null };
  } catch {
    return { ok: true, stillToday: null };
  }
}
