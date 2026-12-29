import { describe, expect, it, vi } from 'vitest';
import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { afterVouch, heartbeat, runGate, securityPath, type VouchAnswer } from './gate';

// The browser's coach gate for the shell pages: where it sends a visitor, and that it asks /api/vouch (never decides
// "secure" itself) whenever the database doesn't already accept the session.

const NOW = Date.parse('2026-12-01T12:00:00Z');
const inAnHour = new Date(NOW + 3600_000).toISOString();

type Fake = {
  claims: Record<string, unknown> | null;
  members: unknown[];
  vouchRow: { expires_at: string } | null;
  sessionOk: boolean;
  fail?: string;
  /** What getClaims and getSession answer instead of a session. */
  authError?: Error;
};

function fakeSupabase(f: Fake) {
  const result = (table: string, data: unknown) => (f.fail === table ? { data: null, error: { message: 'boom' } } : { data, error: null });
  const builder = (table: string) => {
    const data = table === 'workspace_members' ? f.members : table === 'profiles' ? { first_name: 'Ana', last_name: 'Coach', units: 'kg', avatar_path: null, updated_at: null } : f.vouchRow;
    const b = {
      select: () => b,
      eq: () => b,
      in: () => b,
      order: () => b,
      limit: () => Promise.resolve(result(table, data)),
      maybeSingle: () => Promise.resolve(result(table, data)),
    };
    return b;
  };
  return {
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: f.authError ?? null }), getClaims: () => Promise.resolve(f.claims ? { data: { claims: f.claims }, error: null } : { data: null, error: f.authError ?? null }) },
    from: builder,
    rpc: () => Promise.resolve(result('rpc', f.sessionOk)),
  } as unknown as SupabaseClient<Database>;
}

const base = (): Fake => ({
  claims: { sub: 'u1', session_id: 's1', email: 'ana@example.com' },
  members: [{ workspace_id: 'ws1', workspaces: { name: 'Gym' } }],
  vouchRow: { expires_at: inAnHour },
  sessionOk: true,
});
const answer = (status: number, body: VouchAnswer['body']) => vi.fn(() => Promise.resolve({ status, body }));

describe('runGate', () => {
  it('lets a coach through without asking /api/vouch when the database already accepts the session', async () => {
    const vouch = answer(200, { ok: true, expiresAt: inAnHour });
    const r = await runGate(fakeSupabase(base()), vouch, '/activity', NOW);
    expect(r).toMatchObject({ kind: 'ready', vouchedUntil: inAnHour, coach: { userId: 'u1', workspaceId: 'ws1', workspaceName: 'Gym', units: 'kg', sessionId: 's1' } });
    expect(vouch).not.toHaveBeenCalled();
  });
  it('signed out: /sign-in (and never asks /api/vouch)', async () => {
    const vouch = answer(200, { ok: true, expiresAt: inAnHour });
    expect(await runGate(fakeSupabase({ ...base(), claims: null }), vouch, '/activity', NOW)).toEqual({ kind: 'redirect', to: '/sign-in?next=%2Factivity' });
    expect(await runGate(fakeSupabase({ ...base(), claims: { sub: 'u1' } }), vouch, '/activity', NOW)).toEqual({ kind: 'redirect', to: '/sign-in?next=%2Factivity' });
    expect(vouch).not.toHaveBeenCalled();
  });
  it('a session Supabase Auth says is over: /sign-in, coming back to the page', async () => {
    const vouch = answer(200, { ok: true, expiresAt: inAnHour });
    for (const authError of [new AuthSessionMissingError(), new AuthApiError('Invalid Refresh Token: Already Used', 400, 'refresh_token_already_used')]) {
      expect(await runGate(fakeSupabase({ ...base(), claims: null, authError }), vouch, '/clients?tab=x', NOW)).toEqual({ kind: 'redirect', to: '/sign-in?next=%2Fclients%3Ftab%3Dx' });
    }
    expect(await runGate(fakeSupabase({ ...base(), claims: null }), vouch, '/home', NOW)).toEqual({ kind: 'redirect', to: '/sign-in' });
  });
  it('Supabase Auth out of reach (a dropped connection, a server error): an error to retry, never signed out, never the page', async () => {
    const vouch = answer(200, { ok: true, expiresAt: inAnHour });
    for (const status of [0, 500, 502, 503, 504]) {
      const authError = new AuthRetryableFetchError('Failed to fetch', status);
      expect(await runGate(fakeSupabase({ ...base(), claims: null, authError }), vouch, '/activity', NOW), String(status)).toEqual({ kind: 'error' });
    }
    expect(vouch).not.toHaveBeenCalled();
  });
  it('not a coach: /not-a-coach', async () => {
    expect(await runGate(fakeSupabase({ ...base(), members: [] }), answer(200, null), '/activity', NOW)).toEqual({ kind: 'redirect', to: '/not-a-coach' });
  });
  it('no vouch row: asks /api/vouch, and goes on when it vouches', async () => {
    const vouch = answer(200, { ok: true, expiresAt: inAnHour });
    const r = await runGate(fakeSupabase({ ...base(), vouchRow: null, sessionOk: false }), vouch, '/activity', NOW);
    expect(vouch).toHaveBeenCalledOnce();
    expect(r).toMatchObject({ kind: 'ready', vouchedUntil: inAnHour });
  });
  it('a row the database refuses, or one about to run out, is vouched again', async () => {
    const vouch = answer(200, { ok: true, expiresAt: inAnHour });
    await runGate(fakeSupabase({ ...base(), sessionOk: false }), vouch, '/activity', NOW);
    await runGate(fakeSupabase({ ...base(), vouchRow: { expires_at: new Date(NOW + 60_000).toISOString() } }), vouch, '/activity', NOW);
    expect(vouch).toHaveBeenCalledTimes(2);
  });
  it('vouch refused as not secure: /security, coming back to the page (with its query)', async () => {
    const r = await runGate(fakeSupabase({ ...base(), vouchRow: null, sessionOk: false }), answer(403, { ok: false, error: 'not_secure' }), '/activity?client=x&page=2', NOW);
    expect(r).toEqual({ kind: 'redirect', to: '/security?next=%2Factivity%3Fclient%3Dx%26page%3D2' });
  });
  it('vouch says signed out: /sign-in; not a coach: /not-a-coach', async () => {
    const f = { ...base(), vouchRow: null, sessionOk: false };
    expect(await runGate(fakeSupabase(f), answer(401, { ok: false, error: 'signed_out' }), '/activity', NOW)).toEqual({ kind: 'redirect', to: '/sign-in?next=%2Factivity' });
    expect(await runGate(fakeSupabase(f), answer(403, { ok: false, error: 'not_a_coach' }), '/activity', NOW)).toEqual({ kind: 'redirect', to: '/not-a-coach' });
  });
  it('vouch unavailable or unreadable: an error to retry, never "ready" and never a redirect loop', async () => {
    const f = { ...base(), vouchRow: null, sessionOk: false };
    expect(await runGate(fakeSupabase(f), answer(503, { ok: false, error: 'unavailable' }), '/activity', NOW)).toEqual({ kind: 'error' });
    expect(await runGate(fakeSupabase(f), answer(200, null), '/activity', NOW)).toEqual({ kind: 'error' });
    expect(await runGate(fakeSupabase(f), () => Promise.reject(new Error('offline')), '/activity', NOW)).toEqual({ kind: 'error' });
  });
  it('a read that fails is an error, not a pass', async () => {
    expect(await runGate(fakeSupabase({ ...base(), fail: 'workspace_members' }), answer(200, null), '/activity', NOW)).toEqual({ kind: 'error' });
    expect(await runGate(fakeSupabase({ ...base(), fail: 'rpc' }), answer(200, null), '/activity', NOW)).toEqual({ kind: 'error' });
  });
});

describe('heartbeat', () => {
  it('leaves a row with 15+ minutes left alone', async () => {
    const vouch = answer(200, { ok: true, expiresAt: inAnHour });
    expect(await heartbeat(fakeSupabase(base()), 's1', vouch, '/activity', NOW)).toEqual({ kind: 'ok', vouchedUntil: inAnHour });
    expect(vouch).not.toHaveBeenCalled();
  });
  it('vouches again before the row runs out', async () => {
    const later = new Date(NOW + 7 * 86_400_000).toISOString();
    const vouch = answer(200, { ok: true, expiresAt: later });
    const r = await heartbeat(fakeSupabase({ ...base(), vouchRow: { expires_at: new Date(NOW + 10 * 60_000).toISOString() } }), 's1', vouch, '/activity', NOW);
    expect(r).toEqual({ kind: 'ok', vouchedUntil: later });
  });
  it('sends the coach away when the rule now fails (signed out everywhere, cookie expired)', async () => {
    const f = { ...base(), sessionOk: false };
    expect(await heartbeat(fakeSupabase(f), 's1', answer(403, { ok: false, error: 'not_secure' }), '/activity', NOW)).toEqual({ kind: 'redirect', to: '/security?next=%2Factivity' });
    expect(await heartbeat(fakeSupabase(f), 's1', answer(401, { ok: false, error: 'signed_out' }), '/activity', NOW)).toEqual({ kind: 'redirect', to: '/sign-in?next=%2Factivity' });
  });
  it('a refresh that can\'t reach Supabase Auth is retried on the next beat, though /api/vouch would call the old token signed out', async () => {
    const vouch = answer(401, { ok: false, error: 'signed_out' });
    const f = { ...base(), sessionOk: false, authError: new AuthRetryableFetchError('Failed to fetch', 0) };
    expect(await heartbeat(fakeSupabase(f), 's1', vouch, '/activity', NOW)).toEqual({ kind: 'error' });
    expect(vouch).not.toHaveBeenCalled();
  });
  it('an outage is retried on the next beat (no redirect)', async () => {
    expect(await heartbeat(fakeSupabase({ ...base(), sessionOk: false }), 's1', answer(503, null), '/activity', NOW)).toEqual({ kind: 'error' });
  });
});

describe('afterVouch / securityPath', () => {
  it('maps every refusal', () => {
    expect(afterVouch({ status: 403, body: { error: 'not_secure' } }, '/activity')).toEqual({ kind: 'redirect', to: '/security?next=%2Factivity' });
    // Cross-site refusal: /security can't fix it, so no redirect (it would loop).
    expect(afterVouch({ status: 403, body: { error: 'forbidden' } }, '/activity')).toEqual({ kind: 'error' });
    expect(afterVouch({ status: 500, body: null }, '/activity')).toEqual({ kind: 'error' });
    expect(securityPath('/home')).toBe('/security');
  });
});
