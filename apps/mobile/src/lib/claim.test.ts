import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown[] | null; error: unknown; status: number };
const { rpc, answer } = vi.hoisted(() => {
  const current: Answer = { data: [], error: null, status: 200 };
  return { rpc: vi.fn(), answer: { current } };
});
vi.mock('./supabase', () => {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq']) q[m] = () => q;
  q.limit = () => Promise.resolve(answer.current);
  return { supabase: { rpc, from: () => q } };
});
vi.mock('./platform-copy', () => ({ HEALTH_APP: 'Apple Health' }));

import { currentWorkspace, joinQuestion, pendingInvite } from './claim';

beforeEach(() => rpc.mockReset());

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
});
