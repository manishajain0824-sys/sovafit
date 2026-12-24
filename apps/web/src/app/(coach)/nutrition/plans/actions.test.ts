import { beforeEach, describe, expect, it, vi } from 'vitest';

type Call = { fn: string; args: Record<string, unknown> };
type Result = { data?: unknown; error?: { code?: string; message: string; hint?: string } | null };
const calls: Call[] = [];
let respond: (call: Call) => Result = () => ({ data: null, error: null });
const supabase = {
  rpc: (fn: string, args: Record<string, unknown>) => {
    const call = { fn, args };
    calls.push(call);
    return Promise.resolve({ data: null, error: null, ...respond(call) });
  },
};

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: WS }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));

import { archiveMealPlan, assignMealPlan, endMealPlan, saveMealPlan, setMealPlanDay } from './actions';
import type { BuilderItem } from '@/lib/meal-plan-builder';

const WS = '00000000-0000-4000-8000-000000000001';
const PLAN = '00000000-0000-4000-8000-000000000002';
const ASG = '00000000-0000-4000-8000-000000000003';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const RV = '00000000-0000-4000-8000-000000000006';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const item = (over: Partial<BuilderItem> = {}): BuilderItem => ({ key: 'k1', week: 1, day: 1, slot: 'Lunch', position: 0, altGroup: null, kind: 'quick', refId: null, servingLabel: null, quantity: null, name: 'Soup', kcal: 400, protein: 20, carbs: 40, fat: 10, ...over });
const form = { id: null, name: 'Steady week', note: '', cycleWeeks: 1, items: [item()] };

beforeEach(() => {
  calls.length = 0;
  respond = () => ({ data: { plan_id: PLAN, version_id: 'v' }, error: null });
});

describe('saveMealPlan', () => {
  it("saves in the coach's own workspace and returns the ids", async () => {
    await expect(saveMealPlan(form)).resolves.toEqual({ ok: true, planId: PLAN, versionId: 'v' });
    expect(calls[0]?.fn).toBe('save_meal_plan');
    expect(calls[0]?.args.p_plan).toMatchObject({ workspace_id: WS, name: 'Steady week', cycle_weeks: 1 });
  });
  it('sends day_targets only when given: absent keeps, {} clears, inputs save', async () => {
    await saveMealPlan(form);
    expect(calls[0]?.args.p_plan).not.toHaveProperty('day_targets');
    await saveMealPlan({ ...form, dayTargets: {} });
    expect(calls[1]?.args.p_plan).toMatchObject({ day_targets: {} });
    const inputs = { pattern: 'zigzag' as const, high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: 2000 };
    await saveMealPlan({ ...form, dayTargets: inputs });
    expect(calls[2]?.args.p_plan).toMatchObject({ day_targets: inputs });
  });
  it('refuses bad day_targets before calling the database', async () => {
    await expect(saveMealPlan({ ...form, dayTargets: { pattern: 'zigzag', high_days: [1, 2, 3, 4], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: null } })).resolves.toEqual({ ok: false, code: 'meal_plan_invalid' });
    expect(calls).toHaveLength(0);
  });
  it('refuses a bad plan before calling the database (empty name, banned word, bad id)', async () => {
    await expect(saveMealPlan({ ...form, name: ' ' })).resolves.toEqual({ ok: false, code: 'meal_plan_invalid' });
    await expect(saveMealPlan({ ...form, name: 'Fasting plan' })).resolves.toEqual({ ok: false, code: 'meal_plan_word_not_allowed' });
    await expect(saveMealPlan({ ...form, id: 'nope' })).resolves.toEqual({ ok: false, code: 'request_invalid' });
    await expect(saveMealPlan({ ...form, cycleWeeks: 5 })).resolves.toEqual({ ok: false, code: 'meal_plan_invalid' });
    expect(calls).toHaveLength(0);
  });
  it('maps database refusals to plain codes', async () => {
    const cases: [string, string | undefined, string][] = [
      ['42501', undefined, 'meal_plan_not_found'],
      ['22023', undefined, 'meal_plan_invalid'],
      ['22023', 'banned_word', 'meal_plan_word_not_allowed'],
      ['54000', undefined, 'meal_plan_limit_reached'],
      ['PT429', undefined, 'rate_limited'],
      ['XX000', undefined, 'meal_plan_save_failed'],
    ];
    for (const [code, hint, want] of cases) {
      respond = () => ({ error: { code, message: 'm', ...(hint ? { hint } : {}) } });
      await expect(saveMealPlan(form)).resolves.toEqual({ ok: false, code: want });
    }
  });
});

describe('archiveMealPlan', () => {
  it('archives through save_meal_plan without new items', async () => {
    await expect(archiveMealPlan(PLAN, 'Steady week')).resolves.toEqual({ ok: true });
    expect(calls[0]?.args.p_plan).toEqual({ workspace_id: WS, id: PLAN, name: 'Steady week', archived: true });
  });
});

describe('assignMealPlan', () => {
  const out = { assignments: [{ client_id: C1, assignment_id: ASG, below_minimum: ['1-3'], off_target: [] }], shared: 2 };
  it('assigns to the picked clients and reports shares and warnings', async () => {
    respond = () => ({ data: out });
    await expect(assignMealPlan(PLAN, [C1, C1, C2], '2026-12-22', 4)).resolves.toEqual({ ok: true, assigned: 1, shared: 2, belowMinimum: 1 });
    expect(calls[0]).toEqual({ fn: 'assign_meal_plan', args: { p_plan_id: PLAN, p_client_ids: [C1, C2], p_starts_on: '2026-12-22', p_weeks: 4 } });
  });
  it('refuses nothing picked, bad date or weeks outside 1 to 26', async () => {
    await expect(assignMealPlan(PLAN, [], '2026-12-22', 4)).resolves.toEqual({ ok: false, code: 'request_invalid' });
    await expect(assignMealPlan(PLAN, [C1], 'soon', 4)).resolves.toEqual({ ok: false, code: 'request_invalid' });
    await expect(assignMealPlan(PLAN, [C1], '2026-12-22', 27)).resolves.toEqual({ ok: false, code: 'request_invalid' });
    expect(calls).toHaveLength(0);
  });
  it('keeps the paused-client code and maps the rest', async () => {
    respond = () => ({ error: { code: 'PT429', message: 'client_paused' } });
    await expect(assignMealPlan(PLAN, [C1], '2026-12-22', 4)).resolves.toEqual({ ok: false, code: 'client_paused' });
    respond = () => ({ error: { code: '42501', message: 'm' } });
    await expect(assignMealPlan(PLAN, [C1], '2026-12-22', 4)).resolves.toEqual({ ok: false, code: 'meal_plan_assign_failed' });
  });
});

describe('endMealPlan and setMealPlanDay', () => {
  it('ends after the given last day', async () => {
    await expect(endMealPlan(ASG, '2026-12-16')).resolves.toEqual({ ok: true });
    expect(calls[0]).toEqual({ fn: 'end_meal_plan', args: { p_assignment_id: ASG, p_last_day: '2026-12-16' } });
    await expect(endMealPlan('x', '2026-12-16')).resolves.toEqual({ ok: false, code: 'request_invalid' });
  });
  it("clears a meal, resets it, or sets one quick line; numbers come from the coach, the server checks them", async () => {
    respond = () => ({ data: [] });
    await expect(setMealPlanDay(ASG, '2026-12-24', 'Lunch', { mode: 'clear' })).resolves.toEqual({ ok: true });
    expect(calls[0]?.args).toEqual({ p_assignment_id: ASG, p_day: '2026-12-24', p_slot: 'Lunch', p_items: [] });
    await setMealPlanDay(ASG, '2026-12-24', 'Lunch', { mode: 'reset' });
    expect(calls[1]?.args.p_items).toBeNull();
    await setMealPlanDay(ASG, '2026-12-24', 'Lunch', { mode: 'quick', name: 'Soup', kcal: 400, protein: 20, carbs: 40, fat: 10 });
    expect(calls[2]?.args.p_items).toEqual([{ kind: 'quick', position: 0, name: 'Soup', kcal: 400, protein: 20, carbs: 40, fat: 10 }]);
    await setMealPlanDay(ASG, '2026-12-24', 'Lunch', { mode: 'item', item: { kind: 'recipe', refId: RV, servingLabel: '1 serving', quantity: 1, name: 'Bowl', kcal: 450, protein: 40, carbs: 40, fat: 10 } });
    expect(calls.at(-1)?.args.p_items).toEqual([{ kind: 'recipe', position: 0, alt_group: null, recipe_version_id: RV, serving_label: '1 serving', quantity: 1 }]);
    await setMealPlanDay(ASG, '2026-12-24', 'Lunch', { mode: 'item', item: { kind: 'quick', refId: null, servingLabel: null, quantity: null, name: 'Tuna salad', kcal: 600, protein: 30, carbs: 20, fat: 10 } });
    expect(calls.at(-1)?.args.p_items).toEqual([{ kind: 'quick', position: 0, alt_group: null, name: 'Tuna salad', kcal: 600, protein: 30, carbs: 20, fat: 10 }]);
    await expect(setMealPlanDay(ASG, '2026-12-24', 'Lunch', { mode: 'item', item: { kind: 'recipe', refId: 'nope', servingLabel: '1 serving', quantity: 1, name: 'Bowl', kcal: 1, protein: 0, carbs: 0, fat: 0 } })).resolves.toEqual({ ok: false, code: 'request_invalid' });
    await expect(setMealPlanDay(ASG, 'x', 'Lunch', { mode: 'clear' })).resolves.toEqual({ ok: false, code: 'request_invalid' });
    await expect(setMealPlanDay(ASG, '2026-12-24', 'Brunch' as never, { mode: 'clear' })).resolves.toEqual({ ok: false, code: 'request_invalid' });
  });
  it('maps failures', async () => {
    respond = () => ({ error: { code: '22023', message: 'm', hint: 'banned_word' } });
    await expect(setMealPlanDay(ASG, '2026-12-24', 'Lunch', { mode: 'quick', name: 'Soup', kcal: 1, protein: 0, carbs: 0, fat: 0 })).resolves.toEqual({ ok: false, code: 'meal_plan_word_not_allowed' });
    respond = () => ({ error: { code: 'XX000', message: 'm' } });
    await expect(setMealPlanDay(ASG, '2026-12-24', 'Lunch', { mode: 'clear' })).resolves.toEqual({ ok: false, code: 'meal_plan_day_failed' });
  });
});
