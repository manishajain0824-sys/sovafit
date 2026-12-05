import { beforeEach, describe, expect, it, vi } from 'vitest';

// "Custom measures" on the scan form adds a metric the same way as Metrics › Customize: for this client only or for
// all clients, through addCustomMetric (so an all-client one is also put on the layouts).
const addCustomMetric = vi.fn<(input: unknown) => Promise<unknown>>();
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.reject(new Error('not used')) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));
vi.mock('../metrics/actions', () => ({ addCustomMetric: (input: unknown) => addCustomMetric(input) }));

import { addCustomMeasure, saveScanFields } from './actions';

const CLIENT = '00000000-0000-4000-8000-000000000002';
const KEY = 'custom:00000000-0000-4000-8000-0000000000aa';

beforeEach(() => addCustomMetric.mockReset());

describe('addCustomMeasure', () => {
  it('adds a number measure for the chosen scope through addCustomMetric', async () => {
    addCustomMetric.mockResolvedValue({ ok: true, key: KEY, shownForAll: false });
    // Only for this client: it isn't shown for all clients.
    expect(await addCustomMeasure({ name: 'Neck', unitLabel: 'in', min: 10, max: 30, clientId: CLIENT, scope: 'client' })).toEqual({ ok: true, shownForAll: false });
    expect(addCustomMetric).toHaveBeenCalledWith({ name: 'Neck', kind: 'number', unitLabel: 'in', min: 10, max: 30, decimals: 1, clientId: CLIENT, scope: 'client' });
  });

  it('all clients: says when it could not be shown for all', async () => {
    addCustomMetric.mockResolvedValue({ ok: true, key: KEY, shownForAll: false });
    expect(await addCustomMeasure({ name: 'Neck', unitLabel: '', min: 10, max: 30, clientId: CLIENT, scope: 'all' })).toEqual({ ok: true, shownForAll: false });
    addCustomMetric.mockResolvedValue({ ok: true, key: KEY, shownForAll: true });
    expect(await addCustomMeasure({ name: 'Neck', unitLabel: '', min: 10, max: 30, clientId: CLIENT, scope: 'all' })).toEqual({ ok: true, shownForAll: true });
  });

  it('passes a refusal on (a name taken for this client or all clients)', async () => {
    addCustomMetric.mockResolvedValue({ ok: false, code: 'measure_name_taken_scope' });
    expect(await addCustomMeasure({ name: 'Neck', unitLabel: '', min: 10, max: 30, clientId: CLIENT, scope: 'client' })).toEqual({ ok: false, code: 'measure_name_taken_scope' });
  });
});

describe('saveScanFields', () => {
  it('refuses an empty choice or keys that are not InBody sheet fields before writing anything', async () => {
    expect(await saveScanFields([])).toMatchObject({ ok: false, code: 'scan_invalid' });
    expect(await saveScanFields(['weight_kg', 'custom:00000000-0000-4000-8000-0000000000aa'])).toMatchObject({ ok: false, code: 'scan_invalid' });
    expect(await saveScanFields(['shoe_size'])).toMatchObject({ ok: false, code: 'scan_invalid' });
    expect(await saveScanFields('weight_kg' as unknown as string[])).toMatchObject({ ok: false, code: 'scan_invalid' });
  });
});
