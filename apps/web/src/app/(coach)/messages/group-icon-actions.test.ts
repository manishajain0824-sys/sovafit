import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ userId: 'u', workspaceId: 'w' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc }) }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { setGroupIcon } from './group-actions';

const G = '00000000-0000-4000-8000-000000000001';
const W = '00000000-0000-4000-8000-000000000002';
const I = '00000000-0000-4000-8000-000000000003';

beforeEach(() => rpc.mockReset());

describe('setGroupIcon', () => {
  it('stores an uploaded icon path', async () => {
    rpc.mockResolvedValue({ error: null });
    await expect(setGroupIcon(G, `${W}/${G}/${I}.webp`)).resolves.toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('set_group_chat_icon', { p_group_id: G, p_path: `${W}/${G}/${I}.webp` });
  });

  it('removes the icon with null', async () => {
    rpc.mockResolvedValue({ error: null });
    await expect(setGroupIcon(G, null)).resolves.toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('set_group_chat_icon', { p_group_id: G, p_path: null });
  });

  it('refuses a bad group id, a thumbnail or a path of another group without asking the database', async () => {
    for (const [g, p] of [['x', null], [G, `${W}/${G}/${I}-thumb.webp`], [G, `${W}/${I}/${I}.webp`], [G, 'a/b.png']] as const) {
      const out = await setGroupIcon(g, p);
      expect(out.ok).toBe(false);
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it('turns a database refusal into a named code', async () => {
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'bad_icon', message: 'Upload the icon first' } });
    const out = await setGroupIcon(G, `${W}/${G}/${I}.webp`);
    expect(out).toMatchObject({ ok: false, code: 'group_icon_invalid' });
    rpc.mockResolvedValue({ error: { code: '42501', message: 'Not allowed' } });
    expect(await setGroupIcon(G, null)).toMatchObject({ ok: false, code: 'group_not_allowed' });
  });
});
