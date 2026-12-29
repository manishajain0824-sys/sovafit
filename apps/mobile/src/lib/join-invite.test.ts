import { isErrorCode } from '@caltracker/shared';
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { joinInvite, joinMessage, loadInvite, type JoinFailure, joinCode } from './join-invite';

const token = 'A'.repeat(43);
const input = { token, password: 'password-10', firstName: 'Sam', lastName: 'Lee', dateOfBirth: '1990-03-07', adult: true as const };

function fakeClient(opts: {
  preview?: { data: unknown; error: unknown } | Error;
  invoke?: { data: unknown; error: unknown } | Error;
  signIn?: { data?: unknown; error: unknown };
}) {
  const settle = <T>(v: T | Error) => (v instanceof Error ? Promise.reject(v) : Promise.resolve(v));
  const rpc = vi.fn(() => settle(opts.preview ?? { data: [], error: null }));
  const invoke = vi.fn<(name: string, options: unknown) => Promise<{ data: unknown; error: unknown }>>(() => settle(opts.invoke ?? { data: null, error: null }));
  const signInWithPassword = vi.fn(() => Promise.resolve({ data: { user: { id: 'u1' } }, ...(opts.signIn ?? { error: null }) }));
  return {
    client: { rpc, functions: { invoke }, auth: { signInWithPassword } } as never,
    rpc,
    invoke,
    signInWithPassword,
  };
}

const httpError = (status: number, body: unknown) =>
  new FunctionsHttpError(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

describe('loadInvite', () => {
  it('returns the coach-entered details of a valid invite', async () => {
    const { client, rpc } = fakeClient({
      preview: {
        data: [{ status: 'valid', workspace_name: 'Fit Co', email: 'sam@x.com', first_name: 'Sam', last_name: 'Lee' }],
        error: null,
      },
    });
    expect(await loadInvite(client, token)).toEqual({
      status: 'valid',
      workspaceName: 'Fit Co',
      email: 'sam@x.com',
      firstName: 'Sam',
      lastName: 'Lee',
    });
    expect(rpc).toHaveBeenCalledWith('get_invite_preview', { token });
  });

  it('maps accepted to used, and passes expired and not_found through', async () => {
    for (const [status, expected] of [
      ['accepted', 'used'],
      ['expired', 'expired'],
      ['not_found', 'not_found'],
    ] as const) {
      const { client } = fakeClient({ preview: { data: [{ status }], error: null } });
      expect(await loadInvite(client, token)).toEqual({ status: expected });
    }
  });

  it('never calls the database for a malformed token', async () => {
    const { client, rpc } = fakeClient({});
    expect(await loadInvite(client, 'short')).toEqual({ status: 'not_found' });
    expect(await loadInvite(client, undefined)).toEqual({ status: 'not_found' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('reports offline when the request fails', async () => {
    expect(await loadInvite(fakeClient({ preview: new TypeError('Network request failed') }).client, token)).toEqual({
      status: 'offline',
    });
    expect(
      await loadInvite(fakeClient({ preview: { data: null, error: { message: 'TypeError: Network request failed', code: '' } } }).client, token),
    ).toEqual({ status: 'offline' });
  });

  it('reports a server refusal as server, not as a connection problem', async () => {
    const refused = { message: 'permission denied for function get_invite_preview', code: '42501' };
    expect(await loadInvite(fakeClient({ preview: { data: null, error: refused } }).client, token)).toEqual({ status: 'server' });
  });
});

describe('joinInvite', () => {
  it('joins, then signs in with the invited email and the chosen password', async () => {
    const { client, invoke, signInWithPassword } = fakeClient({ invoke: { data: { ok: true, email: 'sam@x.com' }, error: null } });
    expect(await joinInvite(client, input)).toEqual({ ok: true, email: 'sam@x.com', userId: 'u1' });
    expect(invoke).toHaveBeenCalledWith('accept-invite', { body: input });
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'sam@x.com', password: 'password-10' });
  });

  it('passes a refusal reason through without signing in', async () => {
    const { client, signInWithPassword } = fakeClient({ invoke: { data: { ok: false, reason: 'account_exists' }, error: null } });
    expect(await joinInvite(client, input)).toEqual({ ok: false, reason: 'account_exists' });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('reads the reason from a 400 response', async () => {
    const { client } = fakeClient({ invoke: { data: null, error: httpError(400, { ok: false, reason: 'invalid_request' }) } });
    expect(await joinInvite(client, input)).toEqual({ ok: false, reason: 'invalid_request' });
  });

  it('treats a server error or an unknown body as a retryable failure', async () => {
    expect(await joinInvite(fakeClient({ invoke: { data: null, error: httpError(500, { error: 'x' }) } }).client, input)).toEqual({
      ok: false,
      reason: 'server',
    });
    expect(await joinInvite(fakeClient({ invoke: { data: { what: 1 }, error: null } }).client, input)).toEqual({
      ok: false,
      reason: 'server',
    });
  });

  it('reports offline when the request never got through', async () => {
    const fetchFailed = new FunctionsFetchError(new TypeError('Network request failed'));
    expect(await joinInvite(fakeClient({ invoke: { data: null, error: fetchFailed } }).client, input)).toEqual({
      ok: false,
      reason: 'offline',
    });
    expect(await joinInvite(fakeClient({ invoke: new TypeError('Network request failed') }).client, input)).toEqual({
      ok: false,
      reason: 'offline',
    });
  });

  it('joined but sign-in failed: sends them to sign in with their new password', async () => {
    const { client } = fakeClient({
      invoke: { data: { ok: true, email: 'sam@x.com' }, error: null },
      signIn: { error: { message: 'network' } },
    });
    expect(await joinInvite(client, input)).toEqual({ ok: false, reason: 'joined_sign_in_failed', email: 'sam@x.com' });
  });
});

describe('joinInvite with the agreement (join consent)', () => {
  const agreement = { terms: 'v1', privacy: 'v1', health_data: 'v1' };
  const joinedBody = { data: { ok: true, email: 'sam@x.com' }, error: null };
  const invalid = () => ({ data: null, error: httpError(400, { ok: false, reason: 'invalid_request' }) });

  it('sends what the screen showed', async () => {
    const { client, invoke } = fakeClient({ invoke: joinedBody });
    expect(await joinInvite(client, { ...input, agreement })).toMatchObject({ ok: true });
    expect(invoke.mock.calls).toEqual([['accept-invite', { body: { ...input, agreement } }]]);
  });

  it('a server that doesn’t know this text yet never keeps anyone from joining: it joins without it', async () => {
    const { client, invoke } = fakeClient({ invoke: joinedBody });
    invoke.mockImplementationOnce(() => Promise.resolve(invalid()));
    expect(await joinInvite(client, { ...input, agreement })).toMatchObject({ ok: true });
    expect(invoke.mock.calls).toEqual([
      ['accept-invite', { body: { ...input, agreement } }],
      ['accept-invite', { body: input }],
    ]);
  });

  it('tries once more only for that refusal, and only once', async () => {
    const bad = fakeClient({});
    bad.invoke.mockImplementation(() => Promise.resolve(invalid()));
    expect(await joinInvite(bad.client, { ...input, agreement })).toEqual({ ok: false, reason: 'invalid_request' });
    expect(bad.invoke).toHaveBeenCalledTimes(2);
    const other = fakeClient({ invoke: { data: { ok: false, reason: 'account_exists' }, error: null } });
    await joinInvite(other.client, { ...input, agreement });
    expect(other.invoke).toHaveBeenCalledTimes(1);
    const plain = fakeClient({ invoke: invalid() });
    await joinInvite(plain.client, input);
    expect(plain.invoke).toHaveBeenCalledTimes(1);
  });
});

describe('joinMessage', () => {
  it('has plain-language copy for every failure', () => {
    const reasons: JoinFailure['reason'][] = [
      'not_found',
      'expired',
      'used',
      'account_exists',
      'coach_account',
      'other_coach',
      'weak_password',
      'invalid_request',
      'under_18',
      'offline',
      'server',
      'joined_sign_in_failed',
    ];
    for (const r of reasons) expect(joinMessage(r, 'Fit Co').length).toBeGreaterThan(10);
    expect(joinMessage('account_exists', 'Fit Co')).toBe('You already have an account. Sign in to join Fit Co.');
    expect(joinMessage('expired', 'Fit Co')).toBe('This invite has expired. Ask your coach to send a new one.');
    expect(joinMessage('offline', 'Fit Co')).toBe('No connection. Check your internet and try again.');
    expect(joinMessage('under_18', 'Fit Co')).toBe('Sovafit is for adults 18 and over.');
  });
});

describe('joinCode', () => {
  it('gives every reason a code from the shared list', () => {
    expect(joinCode('expired')).toBe('join_link_expired');
    expect(joinCode('offline')).toBe('network_offline');
    expect(joinCode('under_18')).toBe('dob_under_18');
    expect(isErrorCode(joinCode('joined_sign_in_failed'))).toBe(true);
  });
});
