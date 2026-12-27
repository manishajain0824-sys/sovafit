import { beforeEach, describe, expect, it, vi } from 'vitest';

// "Custom measures" on the scan form adds a metric the same way as Metrics › Customize: for this client only or for
// all clients, through addCustomMetric (so an all-client one is also put on the layouts).
const addCustomMetric = vi.fn<(input: unknown) => Promise<unknown>>();
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));
vi.mock('../metrics/actions', () => ({ addCustomMetric: (input: unknown) => addCustomMetric(input) }));

import { addCustomMeasure, deleteScan, saveScan, saveScanFields } from './actions';

// A small stand-in for the database: `scans` are the live rows (id -> printout), `removeFiles` is storage's remove.
const scans = new Map<string, string | null>();
const removeFiles = vi.fn<(paths: string[]) => Promise<{ error: Error | null }>>();
let checkFails = false;
const supabase = {
  rpc: (_name: string, { p }: { p: { id: string; attachment_path?: string | null } }) => {
    if (p.attachment_path !== undefined) scans.set(p.id, p.attachment_path);
    return Promise.resolve({ error: null });
  },
  storage: { from: () => ({ remove: removeFiles }) },
  from: () => ({
    select: () => ({
      eq: (column: string, value: string) => ({
        // One scan by id.
        maybeSingle: () => Promise.resolve({ data: scans.has(value) ? { attachment_path: scans.get(value) } : null, error: null }),
        // Scans that use a printout.
        limit: () => Promise.resolve(
          checkFails || column !== 'attachment_path'
            ? { data: null, error: new Error('no connection') }
            : { data: [...scans].filter(([, path]) => path === value).slice(0, 1).map(([id]) => ({ id })), error: null },
        ),
      }),
    }),
    delete: () => ({
      eq: (_column: string, id: string) => ({
        select: () => Promise.resolve({ data: scans.delete(id) ? [{ id }] : [], error: null }),
      }),
    }),
  }),
};

const CLIENT = '00000000-0000-4000-8000-000000000002';
const KEY = 'custom:00000000-0000-4000-8000-0000000000aa';

const SCAN = '00000000-0000-4000-8000-000000000011';
const OTHER_SCAN = '00000000-0000-4000-8000-000000000012';
const PRINTOUT = `ws/${CLIENT}/00000000-0000-4000-8000-0000000000f1.webp`;
const NEW_PRINTOUT = `ws/${CLIENT}/00000000-0000-4000-8000-0000000000f2.webp`;

beforeEach(() => {
  addCustomMetric.mockReset();
  removeFiles.mockReset().mockResolvedValue({ error: null });
  scans.clear();
  checkFails = false;
});

describe('deleteScan: its printout', () => {
  it('goes with the scan when no other scan uses it', async () => {
    scans.set(SCAN, PRINTOUT);
    expect(await deleteScan(SCAN)).toEqual({ ok: true });
    expect(removeFiles.mock.calls).toEqual([[[PRINTOUT]]]);
  });

  it('stays when another scan uses it', async () => {
    scans.set(SCAN, PRINTOUT).set(OTHER_SCAN, PRINTOUT);
    expect(await deleteScan(SCAN)).toEqual({ ok: true });
    expect(removeFiles).not.toHaveBeenCalled();
    expect(scans.has(SCAN)).toBe(false);
  });

  it('stays when that cannot be checked, and says the file is still there', async () => {
    scans.set(SCAN, PRINTOUT);
    checkFails = true;
    expect(await deleteScan(SCAN)).toEqual({ ok: true, warning: 'The scan is deleted, but its printout file could not be removed.' });
    expect(removeFiles).not.toHaveBeenCalled();
  });

  it('says so when storage could not remove it', async () => {
    scans.set(SCAN, PRINTOUT);
    removeFiles.mockResolvedValue({ error: new Error('storage') });
    expect(await deleteScan(SCAN)).toMatchObject({ ok: true, warning: expect.stringContaining('could not be removed') as string });
  });
});

describe('saveScan: the printout it replaces or clears', () => {
  const save = (attachmentPath: string | null | undefined) =>
    saveScan({ id: SCAN, clientId: CLIENT, measuredOn: '2026-12-01', values: { weight_kg: 80 }, ...(attachmentPath !== undefined ? { attachmentPath } : {}) });

  it.each([['replaced', NEW_PRINTOUT], ['cleared', null]])('%s: goes when no other scan uses it', async (_name, next) => {
    scans.set(SCAN, PRINTOUT);
    expect(await save(next)).toEqual({ ok: true });
    expect(removeFiles.mock.calls).toEqual([[[PRINTOUT]]]);
  });

  it.each([['replaced', NEW_PRINTOUT], ['cleared', null]])('%s: stays when another scan uses it', async (_name, next) => {
    scans.set(SCAN, PRINTOUT).set(OTHER_SCAN, PRINTOUT);
    expect(await save(next)).toEqual({ ok: true });
    expect(removeFiles).not.toHaveBeenCalled();
  });

  it('stays when that cannot be checked, and says the file is still there', async () => {
    scans.set(SCAN, PRINTOUT);
    checkFails = true;
    expect(await save(null)).toEqual({ ok: true, warning: 'Saved, but the old printout could not be removed.' });
    expect(removeFiles).not.toHaveBeenCalled();
  });

  it('is left alone by a save that keeps it', async () => {
    scans.set(SCAN, PRINTOUT);
    expect(await save(undefined)).toEqual({ ok: true });
    expect(removeFiles).not.toHaveBeenCalled();
  });
});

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
