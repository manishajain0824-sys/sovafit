import { beforeEach, describe, expect, it, vi } from 'vitest';

type DbErr = { code?: string; message: string; hint?: string; details?: string };
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: DbErr | null }>>();
const left = vi.fn<() => { data: unknown; error: null }>();
const clientDays = vi.fn(() => Promise.resolve({ today: '2026-12-23', earliest: '2026-12-22' }));

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(left()) }) }) }) }) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));
vi.mock('@/lib/temp-goals', () => ({ clientDays: () => clientDays(), readTempGoals: () => Promise.reject(new Error('down')) }));

import { endTempGoal, loadTempGoals, saveTempGoal, type SaveTempGoalInput } from './temp-goal-actions';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
const input = (over: Partial<SaveTempGoalInput> = {}): SaveTempGoalInput => ({ clientId: CLIENT, id: null, startsOn: '2026-12-24', endsOn: '2027-01-06', calories: 2300, label: ' Holiday ', plan: { pattern: 'linear' }, ...over });

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: { id: ID, lowest_kcal: 2300, floor_kcal: 1200, under_minimum: false }, error: null });
  left.mockReset().mockReturnValue({ data: null, error: null });
});

describe('saveTempGoal', () => {
  it("sends the coach's own workspace, a trimmed label and the plan", async () => {
    expect(await saveTempGoal(input())).toEqual({ ok: true, id: ID, floor: 1200, underMinimum: false });
    expect(rpc).toHaveBeenCalledWith('save_nutrition_temp_goal', { p_workspace_id: 'ws', p_client_id: CLIENT, p_starts_on: '2026-12-24', p_ends_on: '2027-01-06', p_calories: 2300, p_plan: { pattern: 'linear' }, p_high_days_from: 'weekdays', p_label: 'Holiday' });
  });
  it('sends a zigzag on workout days, and the id when editing; an empty label is left out', async () => {
    await saveTempGoal(input({ id: ID, label: ' ', plan: { pattern: 'zigzag', highDays: [6], extra: { protein: 0, carbs: 60, fat: 0 }, highDaysFrom: 'scheduled' } }));
    const args = rpc.mock.calls[0]![1];
    expect(args).toMatchObject({ p_id: ID, p_high_days_from: 'scheduled', p_plan: { pattern: 'zigzag', highDays: [6], extra: { protein: 0, carbs: 60, fat: 0 } } });
    expect(args).not.toHaveProperty('p_label');
  });
  it("hands back the database's under-the-minimum answer", async () => {
    rpc.mockResolvedValue({ data: { id: ID, lowest_kcal: 1100, floor_kcal: '1500', under_minimum: true }, error: null });
    expect(await saveTempGoal(input())).toMatchObject({ ok: true, floor: 1500, underMinimum: true });
  });
  it.each([
    [{ code: '22023', hint: 'bad_date' }, null, 'temp_goal_bad_date'],
    [{ code: '55000', hint: 'already_started' }, ID, 'temp_goal_changed'],
    [{ code: '55000', hint: 'no_base_goal' }, null, 'week_plan_no_goal'],
    [{ code: '23514', hint: 'macro_below_zero' }, null, 'temp_goal_too_low'],
    [{ code: 'PT429', hint: 'client_paused' }, null, 'client_paused'],
    [{ code: '42501' }, null, 'targets_client_removed'],
    [{ code: '42501' }, ID, 'temp_goal_changed'],
    [{ code: 'XX000' }, null, 'temp_goal_save_failed'],
  ])('a refusal becomes a message the coach can act on: %j', async (e, id, code) => {
    rpc.mockResolvedValue({ data: null, error: { message: 'x', ...e } });
    expect(await saveTempGoal(input({ id }))).toEqual({ ok: false, code });
  });
  it('an overlap names the other stretch; an unreadable detail still says overlap', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '23P01', message: 'x', hint: 'overlap', details: '{"label":"Holiday","starts_on":"2026-12-28","ends_on":"2027-01-10"}' } });
    expect(await saveTempGoal(input())).toEqual({ ok: false, code: 'temp_goal_overlap', clash: { label: 'Holiday', startsOn: '2026-12-28', endsOn: '2027-01-10' } });
    rpc.mockResolvedValue({ data: null, error: { code: '23P01', message: 'x', hint: 'overlap', details: 'Key (…)' } });
    expect(await saveTempGoal(input())).toEqual({ ok: false, code: 'temp_goal_overlap' });
  });
  it('bad input never reaches the database', async () => {
    for (const bad of [{ clientId: 'x' }, { id: 'x' }, { startsOn: '24 Dec' }, { calories: 1.5 }, { label: 'x'.repeat(31) }, { plan: { pattern: 'manual' } }]) {
      expect(await saveTempGoal(input(bad as never))).toEqual({ ok: false, code: 'request_invalid' });
    }
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('endTempGoal', () => {
  it('shortens to a date', async () => {
    expect(await endTempGoal(CLIENT, ID, '2026-12-30')).toEqual({ ok: true, stillToday: null });
    expect(rpc).toHaveBeenCalledWith('end_nutrition_temp_goal', { p_id: ID, p_ends_on: '2026-12-30' });
  });
  it('removes; says so when what may be today is still covered, and not when it is over', async () => {
    expect(await endTempGoal(CLIENT, ID, null)).toEqual({ ok: true, stillToday: null });
    expect(rpc).toHaveBeenCalledWith('end_nutrition_temp_goal', { p_id: ID });
    left.mockReturnValue({ data: { ends_on: '2026-12-22' }, error: null });
    expect(await endTempGoal(CLIENT, ID, null)).toEqual({ ok: true, stillToday: '2026-12-22' });
    left.mockReturnValue({ data: { ends_on: '2026-12-21' }, error: null });
    expect(await endTempGoal(CLIENT, ID, null)).toEqual({ ok: true, stillToday: null });
  });
  it('a failed look after the removal is not a failed removal', async () => {
    clientDays.mockRejectedValueOnce(new Error('down'));
    expect(await endTempGoal(CLIENT, ID, null)).toEqual({ ok: true, stillToday: null });
  });
  it.each([['bad_date', 'temp_goal_bad_end'], ['already_over', 'temp_goal_changed'], ['client_paused', 'client_paused'], ['?', 'temp_goal_remove_failed']])('refusal %s', async (hint, code) => {
    rpc.mockResolvedValue({ data: null, error: { code: hint === 'client_paused' ? 'PT429' : '55000', message: 'x', hint } });
    expect(await endTempGoal(CLIENT, ID, null)).toEqual({ ok: false, code });
  });
});

it('a failed read is an error, never an empty list', async () => {
  expect(await loadTempGoals(CLIENT)).toEqual({ ok: false, code: 'temp_goals_load_failed' });
});
