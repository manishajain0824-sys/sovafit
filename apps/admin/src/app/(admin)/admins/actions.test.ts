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
const revalidatePath = vi.fn<(p: string) => void>();
vi.mock('next/cache', () => ({ revalidatePath: (p: string) => { revalidatePath(p); } }));

import { removeAdmin, setAdmin } from './actions';

const UID = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  role.current = 'owner';
  fake = fakeDb({ admin_set_admin: { data: null }, admin_remove_admin: { data: null } });
  ensureFreshCode.mockClear();
  revalidatePath.mockClear();
});

describe('setAdmin', () => {
  it('is owner-only: other roles are refused before anything is read or written', async () => {
    for (const r of ['support', 'readonly']) {
      role.current = r;
      await expect(setAdmin('a@x.test', 'owner', '123456')).rejects.toThrow(Refused);
    }
    expect(fake.calls).toEqual([]);
    expect(ensureFreshCode).not.toHaveBeenCalled();
  });

  it('checks the input first: non-strings, a non-email and an unknown role never reach the database', async () => {
    expect(await setAdmin(5 as unknown as string, 'owner')).toEqual({ ok: false, error: 'Something went wrong. Please try again.' });
    expect(await setAdmin('nope', 'owner')).toEqual({ ok: false, error: 'Enter the email of their Sovafit account.' });
    expect(await setAdmin('a@x.test', 'god')).toEqual({ ok: false, error: 'Pick a role.' });
    expect(ensureFreshCode).not.toHaveBeenCalled();
    expect(fake.calls).toEqual([]);
  });

  it('needs a fresh code: without one the dialog is asked for it and nothing changes', async () => {
    const r = await setAdmin('a@x.test', 'support');
    expect(r).toEqual({ ok: false, error: 'Enter the code.', needsCode: true });
    expect(fake.calls).toEqual([]);
  });

  it('with a fresh code: trims the email, sets the role, refreshes the page', async () => {
    const r = await setAdmin('  a@x.test ', 'support', '123456');
    expect(r).toEqual({ ok: true, message: 'a@x.test is now support' });
    expect(fake.named('admin_set_admin')[0]!.args).toEqual({ p_email: 'a@x.test', p_role: 'support' });
    expect(ensureFreshCode).toHaveBeenCalledWith(fake.db, 'me', '123456');
    expect(revalidatePath).toHaveBeenCalledWith('/admins');
  });

  it('shows the database\'s refusal as a sentence', async () => {
    fake = fakeDb({ admin_set_admin: { error: { message: 'admin: no account with that email' } } });
    expect(await setAdmin('a@x.test', 'owner', '123456')).toEqual({ ok: false, error: 'No account with that email.' });
  });
});

describe('removeAdmin', () => {
  it('is owner-only', async () => {
    role.current = 'support';
    await expect(removeAdmin(UID)).rejects.toThrow(Refused);
    expect(fake.calls).toEqual([]);
  });

  it('refuses a bad id without asking for a code', async () => {
    expect((await removeAdmin('x')).ok).toBe(false);
    expect(ensureFreshCode).not.toHaveBeenCalled();
  });

  it('needs the code from the dialog form; without it nothing is removed', async () => {
    expect(await removeAdmin(UID)).toMatchObject({ ok: false, needsCode: true });
    const form = new FormData();
    form.set('code', '000000');
    expect(await removeAdmin(UID, form)).toMatchObject({ ok: false, needsCode: true });
    expect(fake.calls).toEqual([]);
  });

  it('with a fresh code it removes that admin', async () => {
    const form = new FormData();
    form.set('code', '123456');
    expect(await removeAdmin(UID, form)).toEqual({ ok: true, message: 'Admin removed' });
    expect(fake.named('admin_remove_admin')[0]!.args).toEqual({ p_user_id: UID });
    expect(revalidatePath).toHaveBeenCalledWith('/admins');
  });

  it('the database can still refuse (e.g. the last owner)', async () => {
    fake = fakeDb({ admin_remove_admin: { error: { message: 'admin: you cannot remove the last owner' } } });
    const form = new FormData();
    form.set('code', '123456');
    expect(await removeAdmin(UID, form)).toEqual({ ok: false, error: 'You cannot remove the last owner.' });
  });
});
