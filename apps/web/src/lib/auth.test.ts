import { beforeEach, describe, expect, it, vi } from 'vitest';

// requireCoach runs on every coach page. It must read the signed-in user from the session's verified token
// (getClaims: checked locally against the project's public signing key) and not ask Supabase Auth over the network
// (getUser) each time.
const getClaims = vi.fn();
const getUser = vi.fn();
const listFactors = vi.fn();
const rows: Record<string, unknown> = {};
const counts: Record<string, number> = {};
/** What coach_session_ok answers with this token (the database's own check). */
const rpcOk = { value: false };
function query(table: string) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    in: () => builder,
    order: () => builder,
    limit: () => builder,
    maybeSingle: () => builder,
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: rows[table], count: counts[table] ?? 0, error: null }).then(ok),
  };
  return builder;
}
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () =>
    Promise.resolve({ auth: { getClaims, getUser, mfa: { listFactors } }, from: query, rpc: () => Promise.resolve({ data: rpcOk.value, error: null }) }),
}));
const jar: Record<string, string> = {};
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: (name: string) => (jar[name] ? { value: jar[name] } : undefined) }) }));
vi.stubEnv('TRUSTED_DEVICE_SECRET', 'unit-test-secret-unit-test-secret-1234');
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
// The service-role write that vouches for a secure session in the database (database two-step).
const vouchForSession = vi.fn<(...a: unknown[]) => Promise<void>>();
vi.mock('@/lib/coach-security/store', () => ({ vouchForSession: (...a: unknown[]) => vouchForSession(...a) }));
// cache() needs a React server request; outside one, call straight through.
vi.mock('react', () => ({ cache: <T,>(fn: T) => fn }));

import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { requireCoach } from './auth';
import { SESSION_STEP_COOKIE, sessionStepToken } from './coach-security/tokens';

const NOW = Math.floor(Date.now() / 1000);
/** A session that passed the authenticator code (AAL2). */
const secureClaims = (sub: string, email: string) => ({
  sub, email, session_id: 's1', aal: 'aal2', amr: [{ method: 'totp', timestamp: NOW }, { method: 'password', timestamp: NOW }],
});

beforeEach(async () => {
  // This session passed the method check (lib/coach-security/rule.ts).
  jar[SESSION_STEP_COOKIE] = await sessionStepToken('unit-test-secret-unit-test-secret-1234', 'u1', 's1', 'checked');
  getClaims.mockReset();
  getUser.mockReset();
  listFactors.mockReset();
  listFactors.mockResolvedValue({ data: { all: [], totp: [] }, error: null });
  rows.coach_security = { device_epoch: 0, epoch_at: null, codes_generated_at: '2026-11-21T00:00:00Z' };
  rows.coach_secure_sessions = null;
  rpcOk.value = false;
  vouchForSession.mockReset();
  vouchForSession.mockResolvedValue(undefined);
  counts.coach_passkeys = 0;
  rows.workspace_members = [{ workspace_id: 'ws1', workspaces: { name: 'Gym' } }];
  rows.profiles = { first_name: 'Ana', last_name: 'Coach', units: 'kg', bio: '', avatar_path: null, updated_at: null };
});

describe('requireCoach', () => {
  it('reads the user from the verified token, without a getUser network call', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    const coach = await requireCoach();
    expect(coach).toMatchObject({ userId: 'u1', email: 'ana@example.com', workspaceId: 'ws1', workspaceName: 'Gym', firstName: 'Ana', units: 'kg' });
    expect(getUser).not.toHaveBeenCalled();
  });
  it('sends a visitor without a valid session to sign in', async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error('invalid JWT') });
    await expect(requireCoach()).rejects.toThrow('redirect /sign-in');
  });
  it('stays shut when Supabase Auth is out of reach: an error, not "signed out" and not the page', async () => {
    for (const status of [0, 503]) {
      getClaims.mockResolvedValue({ data: null, error: new AuthRetryableFetchError('fetch failed', status) });
      await expect(requireCoach()).rejects.toThrow('Could not check the session');
    }
    expect(vouchForSession).not.toHaveBeenCalled();
  });
  it('sends a signed-in non-coach to /not-a-coach', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u2', 'c@example.com') }, error: null });
    rows.workspace_members = [];
    await expect(requireCoach()).rejects.toThrow('redirect /not-a-coach');
  });
});

// Coach sign-in security: requireCoach guards every coach page, the layout and every coach server action, so a
// password alone must never get through it.
describe('requireCoach: sign-in security', () => {
  const passwordOnly = { sub: 'u1', email: 'ana@example.com', session_id: 's1', aal: 'aal1', amr: [{ method: 'password', timestamp: NOW }] };

  it('sends a password-only coach with nothing set up to the set-up', async () => {
    getClaims.mockResolvedValue({ data: { claims: passwordOnly }, error: null });
    rows.coach_security = null;
    await expect(requireCoach()).rejects.toThrow('redirect /security/setup');
  });
  it('sends a password-only coach who has the authenticator app to the code step', async () => {
    getClaims.mockResolvedValue({ data: { claims: passwordOnly }, error: null });
    rows.coach_security = { device_epoch: 0, epoch_at: null, codes_generated_at: '2026-11-21T00:00:00Z', totp_factor_id: 'f1' };
    await expect(requireCoach()).rejects.toThrow('redirect /security/verify');
  });
  it('an authenticator nobody approved through CalTracker does not count: set-up, not the code step', async () => {
    getClaims.mockResolvedValue({ data: { claims: passwordOnly }, error: null });
    listFactors.mockResolvedValue({ data: { all: [], totp: [{ id: 'f1', status: 'verified' }] }, error: null });
    rows.coach_security = { device_epoch: 0, epoch_at: null, codes_generated_at: null, totp_factor_id: null };
    await expect(requireCoach()).rejects.toThrow('redirect /security/setup');
  });
  it('sends a password-only coach with an approved passkey to the code step', async () => {
    getClaims.mockResolvedValue({ data: { claims: passwordOnly }, error: null });
    counts.coach_passkeys = 1;
    await expect(requireCoach()).rejects.toThrow('redirect /security/verify');
  });
  it('sends a passkey sign-in to the method check first', async () => {
    delete jar[SESSION_STEP_COOKIE];
    getClaims.mockResolvedValue({ data: { claims: { ...passwordOnly, amr: [{ method: 'passkey', timestamp: NOW }] } }, error: null });
    await expect(requireCoach()).rejects.toThrow('redirect /security/check');
  });
  it('sends a code sign-in the site never checked to the code step (or set-up), never the method check', async () => {
    delete jar[SESSION_STEP_COOKIE];
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    await expect(requireCoach()).rejects.toThrow(/redirect \/security\/(verify|setup)/);
  });
  it('a checked session from someone else does not help', async () => {
    getClaims.mockResolvedValue({ data: { claims: { ...secureClaims('u1', 'ana@example.com'), session_id: 's9' } }, error: null });
    await expect(requireCoach()).rejects.toThrow(/redirect \/security\/(verify|setup)/);
  });
  it('signs out a session from before "Sign out everywhere"', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    rows.coach_security = { device_epoch: 1, epoch_at: new Date((NOW + 60) * 1000).toISOString(), codes_generated_at: '2026-11-21T00:00:00Z' };
    await expect(requireCoach()).rejects.toThrow('redirect /security/signed-out');
  });
  it('sends a secure coach who never saved recovery codes back to save them', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    rows.coach_security = { device_epoch: 0, epoch_at: null, codes_generated_at: null };
    await expect(requireCoach()).rejects.toThrow('redirect /security/setup');
  });
});

// Database two-step (20261121010000_coach_db_enforcement.sql): the database refuses a coach's token until the website
// vouches for the session. requireCoach does that on the first secure page load, and never for an insecure session.
describe('requireCoach: vouching for the session in the database', () => {
  it('vouches for a secure session the database does not know yet, with its sign-in time and proof expiry', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    await requireCoach();
    expect(vouchForSession).toHaveBeenCalledTimes(1);
    const [userId, sessionId, via, authAt, expiresAt] = vouchForSession.mock.calls[0] as [string, string, string, Date, Date];
    expect([userId, sessionId, via]).toEqual(['u1', 's1', 'totp']);
    expect(authAt.getTime()).toBe(NOW * 1000);
    // The session-step cookie's expiry (7 days).
    expect(Math.abs(expiresAt.getTime() - (NOW + 7 * 24 * 3600) * 1000)).toBeLessThan(5000);
  });
  it('does not write again while the database row is good', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    rows.coach_secure_sessions = { expires_at: new Date(Date.now() + 86_400_000).toISOString() };
    rpcOk.value = true;
    await requireCoach();
    expect(vouchForSession).not.toHaveBeenCalled();
  });
  it('writes again when the database refuses the row it has', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    rows.coach_secure_sessions = { expires_at: new Date(Date.now() + 86_400_000).toISOString() };
    rpcOk.value = false;
    await requireCoach();
    expect(vouchForSession).toHaveBeenCalledTimes(1);
  });
  it('writes again when the row is about to run out', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    rows.coach_secure_sessions = { expires_at: new Date(Date.now() + 60_000).toISOString() };
    rpcOk.value = true;
    await requireCoach();
    expect(vouchForSession).toHaveBeenCalledTimes(1);
  });
  it('never vouches for a password-only session', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', session_id: 's2', aal: 'aal1', amr: [{ method: 'password', timestamp: NOW }] } }, error: null });
    await expect(requireCoach()).rejects.toThrow('redirect');
    expect(vouchForSession).not.toHaveBeenCalled();
  });
  it('fails closed: a failed write stops the page rather than serving it without data', async () => {
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    vouchForSession.mockRejectedValue(new Error('coach-security: vouch for session: down'));
    await expect(requireCoach()).rejects.toThrow('vouch for session');
  });
});
