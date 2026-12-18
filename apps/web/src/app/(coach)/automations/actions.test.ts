import { beforeEach, describe, expect, it, vi } from 'vitest';

// The workspace always comes from the signed-in coach, never the browser; the shared wording check and bounds run
// before the database call, and the database (save_automation_setting / save_checkin_schedule) repeats them.
const rpcCalls: [string, Record<string, unknown>][] = [];
type Answer = { data: unknown; error: { code?: string; message: string; hint?: string } | null };
let answer: Answer = { data: null, error: null };

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws-1' }) }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () =>
    Promise.resolve({
      rpc: (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push([fn, args]);
        return Promise.resolve(answer);
      },
    }),
}));

import { saveAutomation, saveCheckin } from './actions';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const TEMPLATE = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  rpcCalls.length = 0;
  answer = { data: null, error: null };
});

describe('saveAutomation', () => {
  it('sends the coach workspace, clean params and no wording when unedited', async () => {
    expect(await saveAutomation({ clientId: null, key: 'quiet_week', enabled: true, params: { days: 6 }, wording: null })).toEqual({ ok: true });
    expect(rpcCalls).toEqual([
      ['save_automation_setting', { p_workspace_id: 'ws-1', p_client_id: null, p_key: 'quiet_week', p_enabled: true, p_params: { days: 6, push: false }, p_wording: {} }],
    ]);
  });
  it('refuses a banned word without calling the database', async () => {
    const r = await saveAutomation({ clientId: CLIENT, key: 'rescan', enabled: true, params: {}, wording: { title: 'Hi', body: 'Do not be lazy' } });
    expect(r).toEqual({ ok: false, code: 'wording_banned' });
    expect(rpcCalls).toEqual([]);
  });
  it('refuses out-of-range numbers and unknown keys', async () => {
    expect(await saveAutomation({ clientId: null, key: 'quiet_week', enabled: true, params: { days: 99 }, wording: null })).toEqual({ ok: false, code: 'automation_invalid' });
    expect(await saveAutomation({ clientId: null, key: 'nope' as never, enabled: true, params: {}, wording: null })).toEqual({ ok: false, code: 'automation_invalid' });
    expect(await saveAutomation({ clientId: 'not-a-uuid', key: 'rescan', enabled: true, params: {}, wording: null })).toEqual({ ok: false, code: 'request_invalid' });
    expect(rpcCalls).toEqual([]);
  });
  it('maps database refusals to codes', async () => {
    answer = { data: null, error: { code: '22023', message: 'x', hint: 'banned_word' } };
    expect(await saveAutomation({ clientId: null, key: 'rescan', enabled: true, params: {}, wording: null })).toEqual({ ok: false, code: 'wording_banned' });
    answer = { data: null, error: { code: '42501', message: 'x' } };
    expect(await saveAutomation({ clientId: CLIENT, key: 'rescan', enabled: true, params: {}, wording: null })).toEqual({ ok: false, code: 'automation_client_removed' });
    answer = { data: null, error: { code: 'XX000', message: 'x' } };
    expect(await saveAutomation({ clientId: null, key: 'rescan', enabled: true, params: {}, wording: null })).toEqual({ ok: false, code: 'automation_save_failed' });
  });
  it('maps a paused client to client_paused', async () => {
    answer = { data: null, error: { code: 'PT429', message: 'x', hint: 'client_paused' } };
    expect(await saveAutomation({ clientId: CLIENT, key: 'missed_session', enabled: true, params: {}, wording: null })).toEqual({ ok: false, code: 'client_paused' });
  });
  it('null enabled with a client resets that client to the all-clients setting', async () => {
    await saveAutomation({ clientId: CLIENT, key: 'rescan', enabled: null, params: {}, wording: null });
    expect(rpcCalls[0]![1]).toMatchObject({ p_client_id: CLIENT, p_enabled: null });
    expect(await saveAutomation({ clientId: null, key: 'rescan', enabled: null, params: {}, wording: null })).toEqual({ ok: false, code: 'request_invalid' });
  });
});

describe('saveCheckin', () => {
  const ok = { clientId: CLIENT, templateId: TEMPLATE, weekday: 3, time: '09:15', everyWeeks: 2, enabled: true };
  it('sends the schedule and returns when it next runs', async () => {
    answer = { data: '2026-12-23T09:15:00+00:00', error: null };
    expect(await saveCheckin(ok)).toEqual({ ok: true, nextRunAt: '2026-12-23T09:15:00+00:00' });
    expect(rpcCalls).toEqual([
      ['save_checkin_schedule', { p_workspace_id: 'ws-1', p_client_id: CLIENT, p_template_id: TEMPLATE, p_weekday: 3, p_local_time: '09:15', p_every_weeks: 2, p_enabled: true }],
    ]);
  });
  it('refuses a time the database would refuse', async () => {
    for (const time of ['07:45', '21:00', '09:10', 'x']) expect(await saveCheckin({ ...ok, time })).toEqual({ ok: false, code: 'checkin_invalid' });
    expect(await saveCheckin({ ...ok, weekday: 8 })).toEqual({ ok: false, code: 'checkin_invalid' });
    expect(await saveCheckin({ ...ok, everyWeeks: 5 })).toEqual({ ok: false, code: 'checkin_invalid' });
    expect(await saveCheckin({ ...ok, templateId: 'x' })).toEqual({ ok: false, code: 'checkin_invalid' });
    expect(rpcCalls).toEqual([]);
  });
  it('maps no_zone and removed client', async () => {
    answer = { data: null, error: { code: '55000', message: 'x', hint: 'no_zone' } };
    expect(await saveCheckin(ok)).toEqual({ ok: false, code: 'checkin_no_zone' });
    answer = { data: null, error: { code: '42501', message: 'x' } };
    expect(await saveCheckin(ok)).toEqual({ ok: false, code: 'automation_client_removed' });
  });
});
