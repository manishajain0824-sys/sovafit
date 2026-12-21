import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadReferrals } from './load';

type Result = { data: unknown; error: { code?: string; message: string } | null };

function fake(results: Record<string, Result>) {
  const rpc = vi.fn((name: string) => Promise.resolve(results[name] ?? { data: null, error: { message: 'missing' } }));
  return { client: { rpc } as unknown as SupabaseClient<Database>, rpc };
}

const ok = (data: unknown): Result => ({ data, error: null });

describe('loadReferrals', () => {
  it('returns the code, invited coaches and months for the owner', async () => {
    const { client, rpc } = fake({
      my_referral_code: ok('ABCD2345'),
      my_referrals: ok([{ id: 'r1', display_name: 'Priya S.', stage: 'invited', signed_up_at: '2026-12-10T00:00:00Z' }]),
      my_referral_credits: ok([]),
    });
    const r = await loadReferrals(client, 'ws1');
    expect(r).toEqual({
      code: 'ABCD2345',
      referrals: [{ id: 'r1', display_name: 'Priya S.', stage: 'invited', signed_up_at: '2026-12-10T00:00:00Z' }],
      credits: [],
    });
    expect(rpc).toHaveBeenCalledWith('my_referral_code', { p_ws: 'ws1' });
  });

  it('hides the card while referrals are switched off (55000), and does not ask for the list', async () => {
    const { client, rpc } = fake({ my_referral_code: { data: null, error: { code: '55000', message: 'referrals are switched off' } } });
    expect(await loadReferrals(client, 'ws1')).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('hides the card for staff, test and comped workspaces (42501)', async () => {
    const { client } = fake({ my_referral_code: { data: null, error: { code: '42501', message: 'only the workspace owner' } } });
    expect(await loadReferrals(client, 'ws1')).toBeNull();
  });

  it('hides the card (and logs) on any other error, so Subscription still loads', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = fake({
      my_referral_code: ok('ABCD2345'),
      my_referrals: { data: null, error: { code: 'XX000', message: 'boom' } },
      my_referral_credits: ok([]),
    });
    expect(await loadReferrals(client, 'ws1')).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
