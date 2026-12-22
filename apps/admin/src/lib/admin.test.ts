import { beforeEach, describe, expect, it, vi } from 'vitest';

// `redirect` throws in Next; here it throws the target so a test can see where the admin was sent.
vi.mock('next/navigation', () => ({
  redirect: (to: string): never => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock('react', () => ({ cache: <T>(f: T) => f }));

const state = {
  user: { id: 'u1', email: 'mj.owner@x.test', user_metadata: {} } as { id: string; email: string; user_metadata: Record<string, unknown> } | null,
  me: { data: [{ role: 'owner' }] as { role: string }[], error: null as { message: string } | null },
  aal: 'aal2' as string,
  sessionId: 's1' as string | null,
  session: 'ok' as 'ok' | 'expired' | 'missing',
};

vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () =>
    Promise.resolve({
      auth: {
        getUser: () => Promise.resolve({ data: { user: state.user } }),
        mfa: { getAuthenticatorAssuranceLevel: () => Promise.resolve({ data: { currentLevel: state.aal } }) },
        getClaims: () => Promise.resolve({ data: state.sessionId ? { claims: { session_id: state.sessionId } } : null }),
      },
      rpc: () => Promise.resolve(state.me),
    }),
}));
const sessionState = vi.fn((...args: [string, string | null]) => Promise.resolve(args && state.session));
vi.mock('@/lib/admin-security/store', () => ({ sessionState: (u: string, s: string | null) => sessionState(u, s) }));

import { requireAdmin } from './admin';

beforeEach(() => {
  state.user = { id: 'u1', email: 'mj.owner@x.test', user_metadata: {} };
  state.me = { data: [{ role: 'owner' }], error: null };
  state.aal = 'aal2';
  state.sessionId = 's1';
  state.session = 'ok';
  sessionState.mockClear();
});

describe('requireAdmin', () => {
  it('lets a checked aal2 admin through with their role and a first name', async () => {
    state.user!.user_metadata = { first_name: ' Mira ' };
    expect(await requireAdmin()).toEqual({ userId: 'u1', name: 'Mira', role: 'owner' });
    expect(sessionState).toHaveBeenCalledWith('u1', 's1');
  });

  it('names them from the full name, else the start of the email', async () => {
    state.user!.user_metadata = { full_name: 'Ola Owner Jones' };
    expect((await requireAdmin()).name).toBe('Ola');
    state.user!.user_metadata = {};
    expect((await requireAdmin()).name).toBe('mj.owner');
  });

  it('sends a signed-out visitor to /sign-in', async () => {
    state.user = null;
    await expect(requireAdmin()).rejects.toThrow('REDIRECT:/sign-in');
  });

  it('sends a signed-in non-admin to not-authorised (account)', async () => {
    state.me = { data: [], error: null };
    await expect(requireAdmin()).rejects.toThrow('REDIRECT:/not-authorised?reason=account');
  });

  it('fails loudly (never lets anyone in) when the admin check itself errors', async () => {
    state.me = { data: [], error: { message: 'down' } };
    await expect(requireAdmin()).rejects.toThrow('Could not check admin access: down');
  });

  it('sends a password-only (aal1) session to /mfa', async () => {
    state.aal = 'aal1';
    await expect(requireAdmin()).rejects.toThrow('REDIRECT:/mfa');
    expect(sessionState).not.toHaveBeenCalled();
  });

  it('sends an aal2 session whose code this server never checked to /mfa', async () => {
    state.session = 'missing';
    await expect(requireAdmin()).rejects.toThrow('REDIRECT:/mfa');
  });

  it('sends a checked session older than 12 hours to /mfa?ended=1', async () => {
    state.session = 'expired';
    await expect(requireAdmin()).rejects.toThrow('REDIRECT:/mfa?ended=1');
  });

  it('treats a missing session id as unchecked, never as ok', async () => {
    state.sessionId = null;
    state.session = 'missing';
    await expect(requireAdmin()).rejects.toThrow('REDIRECT:/mfa');
    expect(sessionState).toHaveBeenCalledWith('u1', null);
  });

  it('refuses a role below the minimum but keeps them signed in', async () => {
    state.me = { data: [{ role: 'readonly' }], error: null };
    await expect(requireAdmin('owner')).rejects.toThrow('REDIRECT:/not-authorised?reason=role');
    await expect(requireAdmin('support')).rejects.toThrow('REDIRECT:/not-authorised?reason=role');
    expect((await requireAdmin('readonly')).role).toBe('readonly');
  });

  it('lets support in where support is the minimum, not where owner is', async () => {
    state.me = { data: [{ role: 'support' }], error: null };
    expect((await requireAdmin('support')).role).toBe('support');
    await expect(requireAdmin('owner')).rejects.toThrow('REDIRECT:/not-authorised?reason=role');
  });
});
