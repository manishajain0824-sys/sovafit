import { beforeEach, describe, expect, it, vi } from 'vitest';

// The service-role store against a fake Supabase: who gets removed, approved or refused. The real database half is in
// supabase/tests/coach_signin_security.test.sql; this pins the decisions made in TypeScript.

type Factor = { id: string; factor_type: string; status: string; created_at: string };
const state = {
  factors: [] as Factor[],
  passkeys: [] as { id: string; created_at: string }[],
  approvedPasskeys: [] as string[],
  totpFactorId: null as string | null,
  isAdmin: false,
  passkeysEnabled: true,
};
const deletedFactors: string[] = [];
const deletedPasskeys: string[] = [];
const upserts: Array<Record<string, unknown>> = [];
const updates: Array<{ table: string; set: Record<string, unknown>; where: Record<string, unknown> }> = [];

function table(name: string) {
  const rows = () => {
    if (name === 'coach_passkeys') return { data: state.approvedPasskeys.map((passkey_id) => ({ passkey_id })), error: null };
    if (name === 'coach_security') return { data: { totp_factor_id: state.totpFactorId }, error: null };
    if (name === 'admin_users') return { data: state.isAdmin ? { user_id: 'u1' } : null, error: null };
    return { data: null, error: null };
  };
  let change: (typeof updates)[number] | null = null;
  const q = {
    select: () => q,
    eq: (column: string, value: unknown) => {
      if (change) change.where[column] = value;
      return q;
    },
    update: (set: Record<string, unknown>) => {
      change = { table: name, set, where: {} };
      updates.push(change);
      return q;
    },
    maybeSingle: () => Promise.resolve(rows()),
    upsert: (v: Record<string, unknown>) => {
      upserts.push(v);
      return Promise.resolve({ error: null });
    },
    then: (ok: (r: unknown) => unknown) => Promise.resolve(rows()).then(ok),
  };
  return q;
}

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: table,
    auth: {
      admin: {
        mfa: {
          listFactors: () => Promise.resolve({ data: { factors: state.factors }, error: null }),
          deleteFactor: ({ id }: { id: string }) => {
            deletedFactors.push(id);
            return Promise.resolve({ error: null });
          },
        },
        passkey: {
          listPasskeys: () => Promise.resolve({ data: state.passkeys, error: null }),
          deletePasskey: ({ passkeyId }: { passkeyId: string }) => {
            deletedPasskeys.push(passkeyId);
            return Promise.resolve({ error: null });
          },
        },
      },
    },
  }),
}));

vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.test');
vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ passkeys_enabled: state.passkeysEnabled }))));

const store = await import('./store');

const totp = (id: string): Factor => ({ id, factor_type: 'totp', status: 'verified', created_at: '2026-11-01T00:00:00Z' });
const viaCode = { usedPasskey: false, usedCode: true, codeProven: false };
const viaPasskey = { usedPasskey: true, usedCode: false, codeProven: false };

beforeEach(() => {
  Object.assign(state, { factors: [], passkeys: [], approvedPasskeys: [], totpFactorId: null, isAdmin: false, passkeysEnabled: true });
  deletedFactors.length = 0;
  deletedPasskeys.length = 0;
  upserts.length = 0;
  updates.length = 0;
});

it('a slot goes back only while it is still the last one taken, and a lock is never touched', async () => {
  await store.giveBackAttempt('u1', 4);
  expect(updates).toEqual([{ table: 'coach_security', set: { failed_attempts: 3 }, where: { user_id: 'u1', failed_attempts: 4 } }]);
});

describe('removing the authenticator touches only CalTracker’s own', () => {
  it('turning it off removes the approved factor and leaves any other (an admin’s admin-site one)', async () => {
    state.totpFactorId = 'mine';
    state.factors = [totp('mine'), totp('admin-site')];
    await store.removeAuthenticator('u1');
    expect(deletedFactors).toEqual(['mine']);
  });
  it('a recovery code removes the approved factor only', async () => {
    state.totpFactorId = 'mine';
    state.factors = [totp('mine'), totp('admin-site')];
    await store.resetAfterRecoveryCode('u1');
    expect(deletedFactors).toEqual(['mine']);
    expect(upserts.at(-1)).toMatchObject({ totp_factor_id: null, codes_generated_at: null });
  });
  it('with nothing approved, nothing is removed', async () => {
    state.factors = [totp('admin-site')];
    await store.removeAuthenticator('u1');
    expect(deletedFactors).toEqual([]);
  });
});

describe('the method check', () => {
  it('a coach: an unapproved authenticator is removed and the sign-in refused', async () => {
    state.totpFactorId = 'mine';
    state.factors = [totp('mine'), totp('planted')];
    expect(await store.checkMethods('u1', viaCode)).toEqual({ ok: false, removed: 1, reason: 'planted' });
    expect(deletedFactors).toEqual(['planted']);
  });
  it('a coach: an unapproved passkey is removed and the sign-in refused', async () => {
    state.approvedPasskeys = ['p1'];
    state.passkeys = [{ id: 'p1', created_at: '' }, { id: 'planted', created_at: '' }];
    expect((await store.checkMethods('u1', viaPasskey)).ok).toBe(false);
    expect(deletedPasskeys).toEqual(['planted']);
  });
  it('an admin: an unapproved authenticator is never approved, never removed, and a code sign-in does not count', async () => {
    state.isAdmin = true;
    state.factors = [totp('admin-site')];
    expect(await store.checkMethods('u1', viaCode)).toEqual({ ok: false, removed: 0, reason: 'admin_code' });
    expect(deletedFactors).toEqual([]);
    expect(upserts).toEqual([]); // nothing approved at runtime (B1)
  });
  it('an admin: a code just checked against the approved authenticator still counts', async () => {
    state.isAdmin = true;
    state.totpFactorId = 'mine';
    state.factors = [totp('mine'), totp('admin-site')];
    expect((await store.checkMethods('u1', { ...viaCode, codeProven: true })).ok).toBe(true);
    expect(deletedFactors).toEqual([]);
  });
  it('an admin: a passkey sign-in is fine beside their admin-site authenticator', async () => {
    state.isAdmin = true;
    state.approvedPasskeys = ['p1'];
    state.passkeys = [{ id: 'p1', created_at: '' }];
    state.factors = [totp('admin-site')];
    expect((await store.checkMethods('u1', viaPasskey)).ok).toBe(true);
  });
  it('a passkey sign-in while Supabase says passkeys are off is refused (it cannot be checked)', async () => {
    state.passkeysEnabled = false;
    state.approvedPasskeys = ['p1'];
    vi.resetModules();
    const fresh = await import('./store');
    expect(await fresh.checkMethods('u1', viaPasskey)).toEqual({ ok: false, removed: 0, reason: 'passkeys_off' });
  });
});
