import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ requireAdmin: vi.fn(), rpc: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/admin', () => ({ requireAdmin: m.requireAdmin }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc: m.rpc }) }));

import { decideSharedFood } from './actions';

const ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdmin.mockResolvedValue({ userId: 'adm' });
  m.rpc.mockResolvedValue({ error: null });
});

it('needs the owner or a support helper before anything else', async () => {
  m.requireAdmin.mockRejectedValue(new Error('redirect'));
  await expect(decideSharedFood('held', ID, 'approve')).rejects.toThrow('redirect');
  expect(m.requireAdmin).toHaveBeenCalledWith('support');
  expect(m.rpc).not.toHaveBeenCalled();
});

it('approves and deletes by id; a fix sends the name and the numbers', async () => {
  expect(await decideSharedFood('held', ID, 'approve')).toEqual({ ok: true, message: 'Shared with everyone' });
  expect(m.rpc).toHaveBeenLastCalledWith('admin_decide_community_food', { p_kind: 'held', p_id: ID, p_action: 'approve' });
  await decideSharedFood('hidden', ID, 'delete', new FormData());
  expect(m.rpc).toHaveBeenLastCalledWith('admin_decide_community_food', { p_kind: 'hidden', p_id: ID, p_action: 'delete' });
  const f = new FormData();
  for (const [k, v] of Object.entries({ name: 'Roti', kcal: '297', protein: '9.8', carbs: '46', fat: '7.5' })) f.set(k, v);
  await decideSharedFood('held', ID, 'fix', f);
  expect(m.rpc).toHaveBeenLastCalledWith('admin_decide_community_food', { p_kind: 'held', p_id: ID, p_action: 'fix', p_food: { name: 'Roti', kcal: 297, protein: 9.8, carbs: 46, fat: 7.5 } });
});

it('bad input never reaches the database', async () => {
  for (const [k, i, a] of [['other', ID, 'approve'], ['held', 'x', 'approve'], ['held', ID, 'drop'], ['held', ID, 'fix']] as const) expect((await decideSharedFood(k, i, a)).ok).toBe(false);
  expect(m.rpc).not.toHaveBeenCalled();
});

it("shows the database's own reason", async () => {
  m.rpc.mockResolvedValue({ error: { code: '22023', message: 'admin: calories cannot be over 900 per 100 g' } });
  expect(await decideSharedFood('held', ID, 'approve')).toEqual({ ok: false, error: 'Calories cannot be over 900 per 100 g.' });
});
