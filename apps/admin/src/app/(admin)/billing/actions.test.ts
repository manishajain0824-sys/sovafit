import { FunctionsHttpError } from '@supabase/supabase-js';
import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ requireAdmin: vi.fn(), fresh: vi.fn(), rpc: vi.fn(), invoke: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/admin', () => ({ requireAdmin: m.requireAdmin }));
vi.mock('@/lib/admin-security/verify', () => ({ ensureFreshCode: m.fresh }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc: m.rpc, functions: { invoke: m.invoke } }) }));

import { revalidatePath } from 'next/cache';
import { checkSubscription, markHandled } from './actions';

const ID = '11111111-1111-4111-8111-111111111111';
const NEEDS = { ok: false, error: 'code', needsCode: true };
const http = (status: number) => ({ data: null, error: new FunctionsHttpError(new Response(null, { status })) });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdmin.mockResolvedValue({ userId: 'adm' });
  m.fresh.mockResolvedValue({ ok: true });
  m.rpc.mockResolvedValue({ error: null });
});

it('both buttons need an owner admin before anything else', async () => {
  m.requireAdmin.mockRejectedValue(new Error('redirect'));
  await expect(checkSubscription('sub_1')).rejects.toThrow('redirect');
  await expect(markHandled({ kind: 'event', id: ID, note: 'done' })).rejects.toThrow('redirect');
  expect(m.requireAdmin).toHaveBeenCalledWith('owner');
  expect(m.fresh).not.toHaveBeenCalled();
});

it('both ask for a new code when the last one is old, and do nothing until then', async () => {
  m.fresh.mockResolvedValue(NEEDS);
  expect(await checkSubscription('sub_1')).toEqual(NEEDS);
  expect(await markHandled({ kind: 'event', id: ID, note: 'done', code: '000000' })).toEqual(NEEDS);
  expect(m.fresh).toHaveBeenLastCalledWith(expect.anything(), 'adm', '000000');
  expect(m.invoke).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
});

it('a check passes the answer on; no answer changes nothing', async () => {
  m.invoke.mockResolvedValueOnce({ data: { answer: 'there', status: 'active', saved: false, deleteAllowedUntil: null }, error: null });
  expect(await checkSubscription('sub_1')).toEqual({ ok: true, answer: 'there', status: 'active', saved: false });
  m.invoke.mockResolvedValueOnce({ data: { answer: 'unreadable', status: null, saved: false, deleteAllowedUntil: null }, error: null });
  expect(await checkSubscription('sub_1')).toEqual({ ok: false, error: 'Couldn’t check: Razorpay didn’t answer. Nothing changed. Try again in a few minutes.', noAnswer: true });
});

it.each([[428, true], [403, undefined], [404, undefined], [500, undefined]])('a refused check (%i) is an error; only 428 asks for a code', async (status, needsCode) => {
  m.invoke.mockResolvedValueOnce(http(status));
  const r = await checkSubscription('sub_1');
  expect(r.ok).toBe(false);
  expect('needsCode' in r ? r.needsCode : undefined).toBe(needsCode);
});

it('bad input never reaches the database or the function', async () => {
  expect((await checkSubscription('sub/../x')).ok).toBe(false);
  expect((await markHandled({ kind: 'plan', id: ID, note: 'done' })).ok).toBe(false);
  expect((await markHandled({ kind: 'event', id: 'x', note: 'done' })).ok).toBe(false);
  expect(await markHandled({ kind: 'event', id: ID, note: ' a ' })).toEqual({ ok: false, error: 'Write at least 3 letters.' });
  expect((await markHandled({ kind: 'event', id: ID, note: 'x'.repeat(501) })).ok).toBe(false);
  expect(m.invoke).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
});

it('a handled row saves the trimmed note; a note with contact details is refused', async () => {
  expect((await markHandled({ kind: 'receipt', id: ID, note: ' Refunded it. ' })).ok).toBe(true);
  expect(m.rpc).toHaveBeenCalledWith('admin_billing_mark_handled', { p_kind: 'receipt', p_id: ID, p_note: 'Refunded it.' });
  m.rpc.mockResolvedValueOnce({ error: { code: '22023', message: 'note_private' } });
  expect(await markHandled({ kind: 'receipt', id: ID, note: 'ann@x.y' })).toEqual({ ok: false, error: 'No card or contact details.' });
});

it('a row somebody else just handled says so, and the list is read again', async () => {
  m.rpc.mockResolvedValueOnce({ error: { code: '55000', message: 'not_on_the_list' } });
  expect(await markHandled({ kind: 'event', id: ID, note: 'Refunded it.' })).toEqual({ ok: false, error: 'Someone already handled this.', gone: true });
  expect(revalidatePath).toHaveBeenCalledWith('/billing');
});
