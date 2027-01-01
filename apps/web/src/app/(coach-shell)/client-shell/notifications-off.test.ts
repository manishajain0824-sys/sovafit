import { describe, expect, it, vi } from 'vitest';
import { loadAiOff, loadNotificationsOff } from './load-tabs';

const db = (result: { data: unknown; error: unknown }) => {
  const rpc = vi.fn().mockResolvedValue(result);
  return { supabase: { rpc } as never, rpc };
};

describe('loadNotificationsOff', () => {
  it('asks the database about this workspace and client', async () => {
    const { supabase, rpc } = db({ data: true, error: null });
    await loadNotificationsOff(supabase, 'ws-1', 'client-1');
    expect(rpc).toHaveBeenCalledWith('client_notifications_on', { p_workspace: 'ws-1', p_client: 'client-1' });
  });
  it('is true only when the answer is false (notifications off)', async () => {
    expect(await loadNotificationsOff(db({ data: false, error: null }).supabase, 'w', 'c')).toBe(true);
    expect(await loadNotificationsOff(db({ data: true, error: null }).supabase, 'w', 'c')).toBe(false);
  });
  it('shows no tag when the answer is unknown (null or an error)', async () => {
    expect(await loadNotificationsOff(db({ data: null, error: null }).supabase, 'w', 'c')).toBe(false);
    expect(await loadNotificationsOff(db({ data: false, error: { message: 'x' } }).supabase, 'w', 'c')).toBe(false);
  });
});

describe('loadAiOff', () => {
  it('asks about this workspace and client, and is true only when the answer is "not allowed"', async () => {
    const { supabase, rpc } = db({ data: false, error: null });
    expect(await loadAiOff(supabase, 'ws-1', 'client-1')).toBe(true);
    expect(rpc).toHaveBeenCalledWith('assistant_client_allowed', { p_workspace: 'ws-1', p_client: 'client-1' });
    expect(await loadAiOff(db({ data: true, error: null }).supabase, 'w', 'c')).toBe(false);
  });
  it('shows no tag when the answer is unknown', async () => {
    expect(await loadAiOff(db({ data: null, error: null }).supabase, 'w', 'c')).toBe(false);
    expect(await loadAiOff(db({ data: false, error: { message: 'x' } }).supabase, 'w', 'c')).toBe(false);
  });
});
