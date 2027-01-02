import { beforeEach, describe, expect, it, vi } from 'vitest';

type DbErr = { code?: string; message: string; hint?: string };
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: DbErr | null }>>();

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc }) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));

import { errorMessage } from '@caltracker/shared';
import { saveWeekPlan, type SaveWeekPlanInput } from './week-plan-actions';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const goal = { calories: 1650, protein: 155, carbs: 153, fat: 47 };
const input = (over: Partial<SaveWeekPlanInput> = {}): SaveWeekPlanInput => ({ clientId: CLIENT, effectiveFrom: '2026-12-31', plan: { pattern: 'linear' }, hintsOn: false, positiveOn: true, note: '', goal: null, ...over });

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: { id: CLIENT }, error: null });
});

describe('the words of a refused save', () => {
  it('a removed client: the plan, never "targets"', () => {
    expect(errorMessage('week_plan_client_removed')).toBe("This client was removed, so their plan can't be changed.");
  });
});

describe('saveWeekPlan and the daily calories', () => {
  it('no changed daily calories: only the plan is saved, no new goal', async () => {
    expect((await saveWeekPlan(input())).ok).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]![0]).toBe('save_nutrition_week_plan');
    expect(rpc.mock.calls[0]![1]).not.toHaveProperty('p_goal');
  });
  it('changed daily calories: one call saves both', async () => {
    expect((await saveWeekPlan(input({ goal }))).ok).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]).toMatchObject(['save_nutrition_goal_and_week_plan', { p_workspace_id: 'ws', p_client_id: CLIENT, p_goal: goal, p_plan: { pattern: 'linear' } }]);
  });
  it.each([
    [goal, 'XX000', 'daily_calories_save_failed'],
    [goal, 'PGRST202', 'daily_calories_save_failed'],
    // A lost connection: nobody knows yet whether it was saved, so the message does not say it was not.
    [goal, '', 'week_plan_save_failed'],
    [goal, '08006', 'week_plan_save_failed'],
    [null, 'XX000', 'week_plan_save_failed'],
    [goal, '42501', 'week_plan_client_removed'],
    [null, '42501', 'week_plan_client_removed'],
  ])('a failure says both are as they were only when the database refused (%j, %s)', async (g, code, message) => {
    rpc.mockResolvedValue({ data: null, error: { message: 'x', code } });
    expect(await saveWeekPlan(input({ goal: g }))).toMatchObject({ ok: false, code: message });
  });
  it.each([{ ...goal, calories: 10001 }, { ...goal, carbs: -1 }, { ...goal, fat: Number.NaN }, 'x'])('numbers the goal cannot hold never reach the database: %j', async (g) => {
    expect((await saveWeekPlan(input({ goal: g as typeof goal }))).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
});
