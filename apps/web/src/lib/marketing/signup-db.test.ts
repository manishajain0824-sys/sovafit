import { beforeEach, describe, expect, it, vi } from 'vitest';

// createCoachAccount and the record of what the form showed. The record itself is lib/join-consent.test.ts.
const calls: string[] = [];
const auth = { createUser: vi.fn(), updateUserById: vi.fn(), deleteUser: vi.fn() };
vi.mock('./service', () => ({ siteServiceClient: () => ({ auth: { admin: auth } }) }));
const record = vi.hoisted(() => vi.fn<(db: unknown, userId: string, shown: unknown) => Promise<boolean>>());
vi.mock('@/lib/join-consent', () => ({ recordSignupAgreement: record }));

import { createCoachAccount } from './signup-db';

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
