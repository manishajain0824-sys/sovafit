import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown[] | null; error: unknown; status: number };
const { rpc, answer, getSession, from } = vi.hoisted(() => {
  const current: Answer = { data: [], error: null, status: 200 };
  return { rpc: vi.fn(), answer: { current }, getSession: vi.fn(), from: vi.fn() };
});
vi.mock('./supabase', () => {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq']) q[m] = () => q;
  q.limit = () => Promise.resolve(answer.current);
  from.mockImplementation(() => q);
  return { supabase: { rpc, from: (t: string): unknown => from(t), auth: { getSession } } };
});
vi.mock('./platform-copy', () => ({ HEALTH_APP: 'Apple Health' }));

import { currentWorkspace, joinConfirmedCoach, joinQuestion, pendingInvite, refusedMessage } from './claim';

beforeEach(() => {
  rpc.mockReset();
  from.mockClear();
  getSession.mockReset();
  getSession.mockResolvedValue({ data: { session: { access_token: 't' } }, error: null });
});

describe('pendingInvite', () => {
  it('names the coach whose invite is waiting, without joining (read-only RPC)', async () => {
    rpc.mockResolvedValue({ data: [{ workspace_id: 'w1', workspace_name: 'Luca Fitness' }], error: null });
    expect(await pendingInvite()).toEqual({ workspaceId: 'w1', workspaceName: 'Luca Fitness' });
    expect(rpc).toHaveBeenCalledWith('my_pending_invite');
    expect(rpc).not.toHaveBeenCalledWith('claim_invites');
  });

  it('is null when nothing waits, or the check fails (never blocks the screen)', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await pendingInvite()).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect(await pendingInvite()).toBeNull();
  });
});

describe('joinConfirmedCoach', () => {
  const okRow = { outcome: 'ok', workspace_id: 'w1', workspace_name: 'Luca Fitness' };

  it('from the invite link: sends that link, never "any invite"', async () => {
    rpc.mockResolvedValue({ data: [okRow], error: null });
    expect(await joinConfirmedCoach({ token: 'tok' })).toEqual({ ok: true, workspace: { workspaceId: 'w1', workspaceName: 'Luca Fitness' } });
    expect(rpc.mock.calls).toEqual([['join_confirmed_coach', { p_token: 'tok' }]]);
  });

  it('from Home: sends the coach that was shown', async () => {
    rpc.mockResolvedValue({ data: [okRow], error: null });
    await joinConfirmedCoach({ workspaceId: 'w1' });
    expect(rpc.mock.calls).toEqual([['join_confirmed_coach', { p_workspace_id: 'w1' }]]);
  });

  it.each(['not_found', 'used', 'expired', 'coach_account', 'other_coach'])('says why not: %s', async (outcome) => {
    rpc.mockResolvedValue({ data: [{ outcome, workspace_id: null, workspace_name: null }], error: null });
    expect(await joinConfirmedCoach({ token: 'tok' })).toEqual({ ok: false, reason: outcome });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('an answer this app does not know is a plain failure', async () => {
    rpc.mockResolvedValue({ data: [{ outcome: 'email_mismatch', workspace_id: null, workspace_name: null }], error: null });
    expect(await joinConfirmedCoach({ token: 'tok' })).toEqual({ ok: false, reason: 'server' });
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await joinConfirmedCoach({ token: 'tok' })).toEqual({ ok: false, reason: 'server' });
  });

  it('throws when the call fails, and tries nothing else', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'x', code: 'PGRST202' } });
    await expect(joinConfirmedCoach({ token: 'tok' })).rejects.toMatchObject({ code: 'PGRST202' });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('refusedMessage', () => {
  const asked = { workspaceId: 'w1', workspaceName: 'Luca Fitness' };
  const expired = 'This invite has expired. Ask your coach to send a new one.';

  it('is the plain reason while the same coach, or none, is on the screen', () => {
    expect(refusedMessage({ asked, reason: 'expired' }, asked)).toBe(expired);
    expect(refusedMessage({ asked, reason: 'expired' }, null)).toBe(expired);
  });

  it('names the coach it is about when the question is now about another one', () => {
    expect(refusedMessage({ asked, reason: 'expired' }, { workspaceId: 'w2', workspaceName: 'Other' })).toBe(`Luca Fitness: ${expired}`);
  });
});

describe('joinQuestion', () => {
  it('names the coach and what they will see', () => {
    const q = joinQuestion('Luca Fitness');
    expect(q.title).toBe('Join Luca Fitness?');
    expect(q.button).toBe('Join Luca Fitness');
    expect(q.body).toContain('they will see your workouts, meals, body scans, Apple Health numbers and form answers');
  });

  it('names Health Connect on Android', () => {
    expect(joinQuestion('Luca Fitness', 'Health Connect').body).toContain('body scans, Health Connect numbers and form answers');
  });
});

describe('currentWorkspace (the read-only check)', () => {
  it('no coach row (removed): null, so the saved link is forgotten', async () => {
    answer.current = { data: [], error: null, status: 200 };
    await expect(currentWorkspace()).resolves.toBeNull();
  });

  it('a failure carries the HTTP status, so an outage can be told from a refusal', async () => {
    answer.current = { data: null, error: { message: 'Bad Gateway', code: '' }, status: 502 };
    await expect(currentWorkspace()).rejects.toMatchObject({ status: 502 });
    answer.current = { data: null, error: { message: 'permission denied', code: '42501' }, status: 403 };
    await expect(currentWorkspace()).rejects.toMatchObject({ status: 403, code: '42501' });
  });

  // Bug 14 Dec 2026: the token expired in the background and the refresh on return failed, so supabase-js sent the
  // read as anon; the database's 42501 counted as a refusal and a connected client lost the app until a restart.
  it('no signed-in session (refresh failed): the refresh error, never a query sent without the user token', async () => {
    const refreshError = Object.assign(new Error('Network request failed'), { name: 'AuthRetryableFetchError', status: 0 });
    getSession.mockResolvedValue({ data: { session: null }, error: refreshError });
    await expect(currentWorkspace()).rejects.toBe(refreshError);
    expect(from).not.toHaveBeenCalled();
  });

  it('no session and no error: a plain error with no code (only for now), no query', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    const e = await currentWorkspace().then(() => null, (x: unknown) => x);
    expect(e).toMatchObject({ name: 'NoSessionError' });
    expect((e as { code?: unknown }).code).toBeUndefined();
    expect(from).not.toHaveBeenCalled();
  });
});
