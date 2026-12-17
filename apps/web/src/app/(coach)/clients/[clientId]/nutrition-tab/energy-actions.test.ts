import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Energy card's one write: database refusals become codes the card can show.
let rpcError: { code: string; message: string; hint?: string } | null = null;

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc: () => Promise.resolve({ data: null, error: rpcError }) }) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));

import { errorMessage } from '@caltracker/shared';
import { saveBaseFactor } from './energy-actions';

const CLIENT = '11111111-1111-4111-8111-111111111111';

describe('saveBaseFactor', () => {
  beforeEach(() => {
    rpcError = null;
  });

  it('saves', async () => {
    expect(await saveBaseFactor(CLIENT, 1.4)).toEqual({ ok: true });
  });

  it('a paused client gets its own paused message, not "try again"', async () => {
    rpcError = { code: 'PT429', message: 'save_client_energy_settings: client_paused', hint: 'client_paused' };
    expect(await saveBaseFactor(CLIENT, 1.4)).toEqual({ ok: false, code: 'client_paused' });
    expect(errorMessage('client_paused')).toMatch(/This client is paused/);
  });

  it('any other failure stays the generic save error', async () => {
    rpcError = { code: 'XX000', message: 'boom' };
    expect(await saveBaseFactor(CLIENT, 1.4)).toEqual({ ok: false, code: 'energy_factor_failed' });
  });
});
