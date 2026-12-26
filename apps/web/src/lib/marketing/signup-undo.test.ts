import { beforeEach, describe, expect, it, vi } from 'vitest';

// What createCoachAccount does when the date of birth is refused and the account can't be removed again. The same on
// the real database: scripts/signup-undo.test.ts.
vi.mock('server-only', () => ({}));
const auth = vi.hoisted(() => ({ createUser: vi.fn(), updateUserById: vi.fn(), deleteUser: vi.fn() }));
const dob = vi.hoisted(() => ({ error: null as null | { message: string; hint?: string } }));
vi.mock('./service', () => ({
  siteServiceClient: () => ({ auth: { admin: auth }, from: () => ({ update: () => ({ eq: () => Promise.resolve({ error: dob.error }) }) }) }),
}));

import { createCoachAccount } from './signup-db';

const create = () => createCoachAccount({ email: 'sam@x.test', password: 'a-good-long-password', firstName: 'Sam', lastName: 'B', dateOfBirth: '2016-01-01', agreementShown: null });

describe('a refused date of birth at coach sign-up', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    auth.createUser.mockReset().mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    auth.updateUserById.mockReset().mockResolvedValue({ error: null });
    auth.deleteUser.mockReset().mockResolvedValue({ error: null });
  });

  it('under 18: the account goes, and nothing more is said', async () => {
    dob.error = { message: 'no', hint: 'under_18' };
    expect(await create()).toStrictEqual({ ok: false, reason: 'under_18' });
    expect(auth.deleteUser).toHaveBeenCalledWith('user-1');
    expect(auth.updateUserById).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['under_18', { ok: false, reason: 'under_18', accountStays: true }],
    [undefined, { ok: false, reason: 'not_undone' }],
  ])('hint %s and the address can’t be released: the account stays, marked without its date, and the caller is told', async (hint, answer) => {
    dob.error = { message: 'no', ...(hint ? { hint } : {}) };
    auth.updateUserById.mockResolvedValueOnce({ error: { message: 'down' } });
    expect(await create()).toStrictEqual(answer);
    expect(auth.deleteUser).not.toHaveBeenCalled();
    expect(auth.updateUserById).toHaveBeenLastCalledWith('user-1', { app_metadata: { dob_pending: true } });
  });

  it('marking it fails too: same answer, nothing thrown', async () => {
    dob.error = { message: 'no', hint: 'under_18' };
    auth.updateUserById.mockResolvedValueOnce({ error: { message: 'down' } }).mockRejectedValueOnce(new Error('down'));
    expect(await create()).toStrictEqual({ ok: false, reason: 'under_18', accountStays: true });
  });
});
