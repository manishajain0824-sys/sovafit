import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const fresh = vi.fn();
const requireAdmin = vi.fn(() => Promise.resolve({ userId: 'adm', role: 'owner', name: 'A' }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/admin', () => ({ requireAdmin }));
vi.mock('@/lib/admin-security/verify', () => ({ ensureFreshCode: fresh }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc }) }));
vi.mock('@/lib/admin-coach', () => ({ deletedMessage: () => '', invokeAdminCoach: vi.fn() }));

const { setSova } = await import('./actions');
const W = '11111111-1111-1111-1111-111111111111';
const C = '22222222-2222-2222-2222-222222222222';

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: true, error: null });
  fresh.mockReset().mockResolvedValue({ ok: true });
});

describe('setSova', () => {
  it('turns on with a fresh code, for owner admins', async () => {
    expect(await setSova(W, C, true, 'Maya Ortiz')).toEqual({ ok: true, message: 'Sova is on for Maya Ortiz.' });
    expect(requireAdmin).toHaveBeenCalledWith('owner');
    expect(rpc).toHaveBeenCalledWith('admin_assistant_access_add', { p_workspace: W, p_coach: C });
  });

  it('asks for the code before adding anything', async () => {
    fresh.mockResolvedValue({ ok: false, error: 'code', needsCode: true });
    expect(await setSova(W, C, true, 'Maya Ortiz')).toEqual({ ok: false, error: 'code', needsCode: true });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('turns off without a code', async () => {
    expect(await setSova(W, C, false, 'Maya Ortiz')).toEqual({ ok: true, message: 'Sova is off for Maya Ortiz.' });
    expect(fresh).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('admin_assistant_access_remove', { p_workspace: W, p_coach: C });
  });

  it('refuses bad ids and shows the database’s reason', async () => {
    expect((await setSova('x', C, true, 'M')).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'admin: Sova is on for 2 workspaces already' } });
    expect(await setSova(W, C, true, 'M')).toEqual({ ok: false, error: 'Sova is on for 2 workspaces already.' });
  });
});
