import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import { joinQuestion, pendingInvite } from './claim';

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
});
