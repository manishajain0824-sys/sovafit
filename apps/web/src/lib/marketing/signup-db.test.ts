import { beforeEach, describe, expect, it, vi } from 'vitest';

// createCoachAccount and the record of what the form showed. The record itself is lib/join-consent.test.ts.
const calls: string[] = [];
const rpc = vi.fn<(...a: unknown[]) => Promise<unknown>>();
const auth = { createUser: vi.fn(), updateUserById: vi.fn(), deleteUser: vi.fn() };
vi.mock('./service', () => ({ siteServiceClient: () => ({ auth: { admin: auth }, rpc }) }));
const record = vi.hoisted(() => vi.fn<(db: unknown, userId: string, shown: unknown) => Promise<boolean>>());
vi.mock('@/lib/join-consent', () => ({ recordSignupAgreement: record }));

import { completeSignup, createCoachAccount } from './signup-db';

const input = { email: 'a@t.local', password: 'a-good-long-password', firstName: 'A', lastName: 'B', dateOfBirth: null, agreementShown: 'S' };

beforeEach(() => {
  calls.length = 0;
  auth.createUser.mockImplementation(() => {
    calls.push('create');
    return Promise.resolve({ data: { user: { id: 'u1' } }, error: null });
  });
  auth.updateUserById.mockImplementation((id: string) => {
    calls.push(`release email ${id}`);
    return Promise.resolve({ error: null });
  });
  auth.deleteUser.mockImplementation((id: string) => {
    calls.push(`delete ${id}`);
    return Promise.resolve({ error: null });
  });
  record.mockImplementation((_db, id, shown) => {
    calls.push(`record ${id} ${String(shown)}`);
    return Promise.resolve(true);
  });
});

describe('createCoachAccount', () => {
  it('records what the form showed for the new account', async () => {
    expect(await createCoachAccount(input)).toEqual({ ok: true, userId: 'u1' });
    expect(calls).toEqual(['create', 'record u1 S']);
  });
  it('removes the account again when the agreement can’t be recorded, so the same email can try again', async () => {
    record.mockImplementation(() => Promise.resolve(false));
    expect(await createCoachAccount(input)).toEqual({ ok: false, reason: 'unavailable' });
    expect(calls).toEqual(['create', 'release email u1', 'delete u1']);
  });
  it('the agreement can’t be recorded and the account can’t be removed either: the caller is told it is still there', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    record.mockImplementation(() => Promise.resolve(false));
    auth.updateUserById.mockImplementation(() => Promise.resolve({ error: { message: 'down' } }));
    expect(await createCoachAccount(input)).toEqual({ ok: false, reason: 'not_undone' });
    expect(calls).toEqual(['create']);
  });
  it('records nothing when no account was made', async () => {
    auth.createUser.mockImplementation(() => Promise.resolve({ data: { user: null }, error: { code: 'email_exists', message: 'x' } }));
    expect(await createCoachAccount(input)).toEqual({ ok: false, reason: 'exists' });
    expect(calls).toEqual([]);
  });
});

describe('completeSignup', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each([
    ['the connection dropped', { data: null, error: { message: 'TypeError: fetch failed', code: '' }, status: 0 }],
    ['the connection dropped, with a short system code', { data: null, error: { message: 'write', code: 'EPIPE' }, status: 0 }],
    ['the gateway gave up', { data: null, error: { message: 'Bad gateway' }, status: 502 }],
    ['the API lost its database', { data: null, error: { message: 'x', code: 'PGRST001' }, status: 503 }],
  ])('%s: no_answer', async (_name, response) => {
    rpc.mockResolvedValue(response);
    expect(await completeSignup('s1', 'u1')).toEqual({ ok: false, reason: 'no_answer' });
  });

  it('a thrown request is no_answer too', async () => {
    rpc.mockRejectedValue(new Error('aborted'));
    expect(await completeSignup('s1', 'u1')).toEqual({ ok: false, reason: 'no_answer' });
  });

  it.each([
    ['55000', 'signup_closed', 'closed'],
    ['23505', 'trial_used', 'trial_used'],
    ['22023', 'signup_not_verified', 'not_verified'],
    ['22023', 'signup_wrong_account', 'unavailable'],
    ['57014', 'canceling statement due to statement timeout', 'unavailable'],
  ])('the database refused with %s %s: %s', async (code, message, reason) => {
    rpc.mockResolvedValue({ data: null, error: { code, message }, status: 400 });
    expect(await completeSignup('s1', 'u1')).toEqual({ ok: false, reason });
  });
});
