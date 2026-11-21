import { beforeEach, describe, expect, it, vi } from 'vitest';

// requireCoach runs on every coach page. It must read the signed-in user from the session's verified token
// (getClaims: checked locally against the project's public signing key) and not ask Supabase Auth over the network
// (getUser) each time.
const getClaims = vi.fn();
const getUser = vi.fn();
const listFactors = vi.fn();
const rows: Record<string, unknown> = {};
const counts: Record<string, number> = {};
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
  createServerSupabase: () => Promise.resolve({ auth: { getClaims, getUser, mfa: { listFactors } }, from: query }),
}));
const jar: Record<string, string> = {};
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: (name: string) => (jar[name] ? { value: jar[name] } : undefined) }) }));
vi.stubEnv('TRUSTED_DEVICE_SECRET', 'unit-test-secret-unit-test-secret-1234');
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
// cache() needs a React server request; outside one, call straight through.
vi.mock('react', () => ({ cache: <T,>(fn: T) => fn }));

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
  it('sends a passkey or code sign-in to the method check first', async () => {
    delete jar[SESSION_STEP_COOKIE];
    getClaims.mockResolvedValue({ data: { claims: { ...passwordOnly, amr: [{ method: 'passkey', timestamp: NOW }] } }, error: null });
    await expect(requireCoach()).rejects.toThrow('redirect /security/check');
    getClaims.mockResolvedValue({ data: { claims: secureClaims('u1', 'ana@example.com') }, error: null });
    await expect(requireCoach()).rejects.toThrow('redirect /security/check');
  });
  it('a checked session from someone else does not help', async () => {
    getClaims.mockResolvedValue({ data: { claims: { ...secureClaims('u1', 'ana@example.com'), session_id: 's9' } }, error: null });
    await expect(requireCoach()).rejects.toThrow('redirect /security/check');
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
