import { beforeEach, describe, expect, it, vi } from 'vitest';

// createCoachAccount and the record of what the form showed. The record itself is lib/join-consent.test.ts.
const calls: string[] = [];
const auth = { createUser: vi.fn(), deleteUser: vi.fn() };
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
    expect(calls).toEqual(['create', 'delete u1']);
  });
  it('records nothing when no account was made', async () => {
    auth.createUser.mockImplementation(() => Promise.resolve({ data: { user: null }, error: { code: 'email_exists', message: 'x' } }));
    expect(await createCoachAccount(input)).toEqual({ ok: false, reason: 'exists' });
    expect(calls).toEqual([]);
  });
});
