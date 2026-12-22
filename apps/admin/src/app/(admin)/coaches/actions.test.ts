import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Refused, fakeDb } from '@/test/fake-db';

const role = { current: 'owner' };
const requireAdmin = vi.fn((min: string) => (role.current === 'owner' || min !== 'owner' ? Promise.resolve({ userId: 'me', role: role.current }) : Promise.reject(new Refused('role'))));
vi.mock('@/lib/admin', () => ({ requireAdmin: (min: string) => requireAdmin(min) }));
let fake = fakeDb();
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(fake.db) }));
const ensureFreshCode = vi.fn((_db: unknown, _user: string, code: unknown): Promise<{ ok: true } | { ok: false; error: string; needsCode: true }> =>
  Promise.resolve(code === '123456' ? { ok: true } : { ok: false, error: 'Enter the code.', needsCode: true }));
vi.mock('@/lib/admin-security/verify', () => ({ ensureFreshCode: (db: unknown, u: string, c: unknown) => ensureFreshCode(db, u, c) }));
const invokeAdminCoach = vi.fn<(db: unknown, body: unknown) => Promise<unknown>>(() => Promise.resolve({ ok: true, data: { created: true } }));
vi.mock('@/lib/admin-coach', async (orig) => ({ ...(await orig<typeof import('@/lib/admin-coach')>()), invokeAdminCoach: (db: unknown, b: unknown) => invokeAdminCoach(db, b) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { addCoach, deleteCoach, loadDeletePreview } from './actions';

const WS = '33333333-3333-4333-8333-333333333333';
const GOOD = { firstName: 'Ann', lastName: 'Lee', email: 'ann@x.test', workspaceName: 'Ann Fit' };

beforeEach(() => {
  role.current = 'owner';
  fake = fakeDb();
  ensureFreshCode.mockClear();
  invokeAdminCoach.mockClear();
  invokeAdminCoach.mockImplementation(() => Promise.resolve({ ok: true, data: { created: true } }));
});

describe('owner-only', () => {
  it('addCoach, loadDeletePreview and deleteCoach refuse support and readonly before doing anything', async () => {
    for (const r of ['support', 'readonly']) {
      role.current = r;
      await expect(addCoach(GOOD)).rejects.toThrow(Refused);
      await expect(loadDeletePreview(WS)).rejects.toThrow(Refused);
      await expect(deleteCoach(WS, 'Ann Fit', '123456')).rejects.toThrow(Refused);
    }
    expect(fake.calls).toEqual([]);
    expect(invokeAdminCoach).not.toHaveBeenCalled();
  });
});

describe('addCoach', () => {
  it('says which field is wrong and never calls the function', async () => {
    expect(await addCoach({ ...GOOD, email: 'nope' })).toEqual({ ok: false, error: 'Enter a valid email.' });
    expect(await addCoach({ ...GOOD, firstName: '' })).toEqual({ ok: false, error: 'Enter their first name.' });
    expect(await addCoach({ ...GOOD, workspaceName: '' })).toEqual({ ok: false, error: 'Enter a workspace name (up to 80 characters).' });
    expect(invokeAdminCoach).not.toHaveBeenCalled();
  });

  it('creates the coach and names them in the message', async () => {
    expect(await addCoach(GOOD)).toEqual({ ok: true, message: 'Ann Lee added. They got an email to set a password.' });
    expect(invokeAdminCoach.mock.calls[0]![1]).toMatchObject({ action: 'create', email: 'ann@x.test', workspaceName: 'Ann Fit' });
  });

  it('passes a refusal from the function through', async () => {
    invokeAdminCoach.mockResolvedValueOnce({ ok: false, error: 'That email already has an account.' });
    expect(await addCoach(GOOD)).toEqual({ ok: false, error: 'That email already has an account.' });
  });
});

describe('loadDeletePreview', () => {
  it('refuses a bad id; returns the preview; shows the database\'s refusal', async () => {
    expect((await loadDeletePreview('x')).ok).toBe(false);
    expect(fake.calls).toEqual([]);
    fake = fakeDb({ admin_coach_delete_preview: { data: { workspace_name: 'Ann Fit' } } });
    expect(await loadDeletePreview(WS)).toEqual({ ok: true, preview: { workspace_name: 'Ann Fit' } });
    fake = fakeDb({ admin_coach_delete_preview: { error: { code: '42501', message: 'x' } } });
    expect(await loadDeletePreview(WS)).toEqual({ ok: false, error: "You don't have permission to do that." });
  });
});

describe('deleteCoach', () => {
  it('refuses a bad id or a non-string name without asking for a code', async () => {
    expect((await deleteCoach('x', 'Ann Fit', '123456')).ok).toBe(false);
    expect((await deleteCoach(WS, 5 as unknown as string, '123456')).ok).toBe(false);
    expect(ensureFreshCode).not.toHaveBeenCalled();
  });

  it('needs a fresh code first: without it the function is never called', async () => {
    expect(await deleteCoach(WS, 'Ann Fit')).toMatchObject({ ok: false, needsCode: true });
    expect(invokeAdminCoach).not.toHaveBeenCalled();
  });

  it('with a code it sends the typed name to the function, which checks it', async () => {
    invokeAdminCoach.mockResolvedValueOnce({ ok: true, data: { deleted: true, workspaceName: 'Ann Fit', clientsEmailed: 2, emailsFailed: 0, accountsNotDeleted: 0 } });
    expect(await deleteCoach(WS, 'Ann Fit', '123456')).toEqual({ ok: true, message: 'Ann Fit deleted · 2 clients emailed' });
    expect(invokeAdminCoach.mock.calls[0]![1]).toEqual({ action: 'delete', workspaceId: WS, confirmName: 'Ann Fit' });
  });

  it('a wrong name or any refusal from the function is shown, never "deleted"', async () => {
    invokeAdminCoach.mockResolvedValueOnce({ ok: false, error: 'The name does not match.' });
    expect(await deleteCoach(WS, 'Wrong', '123456')).toEqual({ ok: false, error: 'The name does not match.' });
  });

  it('an answer that is not a delete result is the generic error', async () => {
    invokeAdminCoach.mockResolvedValueOnce({ ok: true, data: { created: true } });
    expect(await deleteCoach(WS, 'Ann Fit', '123456')).toEqual({ ok: false, error: 'Something went wrong. Please try again.' });
  });
});
