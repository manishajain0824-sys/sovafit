import { beforeEach, describe, expect, it, vi } from 'vitest';

// The coach's Metrics actions: checked input, the workspace from the session, and database refusals as codes.
type Call = { op: string; payload?: unknown; filters: Record<string, unknown> };
const calls: Call[] = [];
let updateRows: unknown[] = [];
let updateError: { code: string; message: string } | null = null;
let insertError: { code: string; message: string } | null = null;
let existing: unknown = { id: 'x' };
let deleteRows: unknown[] = [{ id: 'x' }];
let rpcError: { code: string; message: string } | null = null;
let insertedId = '00000000-0000-4000-8000-0000000000aa';

function query() {
  const call: Call = { op: 'select', filters: {} };
  const result = () => {
    calls.push(call);
    if (call.op === 'update') return { data: updateError ? null : updateRows, error: updateError };
    if (call.op === 'insert') return { data: insertError ? null : { id: insertedId }, error: insertError };
    if (call.op === 'delete') return { data: deleteRows, error: null };
    return { data: existing, error: null };
  };
  const builder = {
    select: () => builder,
    update: (payload: unknown) => ((call.op = 'update'), (call.payload = payload), builder),
    insert: (payload: unknown) => ((call.op = 'insert'), (call.payload = payload), builder),
    delete: () => ((call.op = 'delete'), builder),
    eq: (col: string, v: unknown) => ((call.filters[col] = v), builder),
    is: (col: string, v: unknown) => ((call.filters[col] = v), builder),
    maybeSingle: () => Promise.resolve(result()),
    single: () => Promise.resolve(result()),
    then: (ok: (r: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad),
  };
  return builder;
}

function rpcCall(fn: string, args: unknown) {
  calls.push({ op: `rpc:${fn}`, payload: args, filters: {} });
  return Promise.resolve({ data: null, error: rpcError });
}

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ from: query, rpc: rpcCall }) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));

import {
  addCustomMetric,
  deleteCustomMetric,
  deleteMetricEntry,
  renameCustomMetric,
  resetMetricLayout,
  saveMetricEntry,
  saveMetricLayout,
  showCustomMetricForAll,
} from './actions';

const ID = '00000000-0000-4000-8000-000000000001';
const CLIENT = '00000000-0000-4000-8000-000000000002';
const input = { id: ID, clientId: CLIENT, metricKey: 'vo2_max' as const, measuredOn: '2026-11-10', value: 42.5 };

beforeEach(() => {
  calls.length = 0;
  updateRows = [];
  updateError = null;
  insertError = null;
  existing = { id: 'x' };
  deleteRows = [{ id: 'x' }];
  rpcError = null;
  insertedId = '00000000-0000-4000-8000-0000000000aa';
});

describe('saveMetricEntry', () => {
  it('adds a new manual entry as the coach, in the session workspace', async () => {
    expect(await saveMetricEntry(input)).toEqual({ ok: true });
    const insert = calls.find((c) => c.op === 'insert');
    expect(insert?.payload).toEqual({
      id: ID, workspace_id: 'ws', client_id: CLIENT, metric_key: 'vo2_max', value: 42.5, measured_on: '2026-11-10',
      source: 'manual', entered_by_role: 'coach',
    });
  });

  it('edits the entry when it already exists (a retry adds nothing)', async () => {
    updateRows = [{ id: ID }];
    expect(await saveMetricEntry(input)).toEqual({ ok: true });
    expect(calls.map((c) => c.op)).toEqual(['update']);
    expect(calls[0]!.filters).toMatchObject({ id: ID, workspace_id: 'ws', client_id: CLIENT });
  });

  it("edits a value the client typed in (the coach may change every manual value)", async () => {
    updateRows = [{ id: ID }];
    expect(await saveMetricEntry(input)).toEqual({ ok: true });
    // The update keeps who entered it: only the value and date change.
    expect(calls[0]!.payload).toEqual({ value: 42.5, measured_on: '2026-11-10' });
  });

  it('refuses bad input before touching the database', async () => {
    expect(await saveMetricEntry({ ...input, value: 101 })).toEqual({ ok: false, code: 'metric_invalid' });
    expect(await saveMetricEntry({ ...input, metricKey: 'steps' as never })).toEqual({ ok: false, code: 'metric_invalid' });
    expect(await saveMetricEntry({ ...input, measuredOn: 'today' })).toEqual({ ok: false, code: 'metric_invalid' });
    expect(await saveMetricEntry({ ...input, clientId: 'nope' })).toEqual({ ok: false, code: 'metric_invalid' });
    expect(await saveMetricEntry({ ...input, metricKey: 'custom:nope' })).toEqual({ ok: false, code: 'metric_invalid' });
    // Apple Health readings come only from the client's import (body_metrics_device_only).
    expect(await saveMetricEntry({ ...input, metricKey: 'steps_count', value: 8000 })).toEqual({ ok: false, code: 'metric_invalid' });
    expect(calls).toHaveLength(0);
  });

  it('logs a custom metric (the database checks its range)', async () => {
    const key = `custom:${ID}` as const;
    expect(await saveMetricEntry({ ...input, metricKey: key, value: 1234 })).toEqual({ ok: true });
    expect(calls.find((c) => c.op === 'insert')?.payload).toMatchObject({ metric_key: key, value: 1234, source: 'manual' });
  });

  it('turns database refusals into codes', async () => {
    insertError = { code: '23505', message: 'duplicate key' };
    expect(await saveMetricEntry(input)).toEqual({ ok: false, code: 'metric_edit_denied' });
    insertError = { code: '42501', message: 'row-level security' };
    expect(await saveMetricEntry(input)).toEqual({ ok: false, code: 'metric_save_denied' });
    insertError = { code: '23514', message: 'The date is not valid.' };
    expect(await saveMetricEntry(input)).toEqual({ ok: false, code: 'metric_invalid' });
    insertError = { code: '08006', message: 'gone' };
    expect(await saveMetricEntry(input)).toEqual({ ok: false, code: 'metric_save_failed' });
    // A paused client (billing enforced): its own message, not "try again".
    insertError = { code: 'PT429', message: 'client_paused' };
    expect(await saveMetricEntry(input)).toEqual({ ok: false, code: 'client_paused' });
  });
});

describe('deleteMetricEntry', () => {
  it('deletes an entry the coach may delete', async () => {
    expect(await deleteMetricEntry(ID)).toEqual({ ok: true });
    expect(calls.find((c) => c.op === 'delete')?.filters).toEqual({ id: ID, workspace_id: 'ws' });
  });

  it('says when it is gone or not the coach to delete', async () => {
    existing = null;
    expect(await deleteMetricEntry(ID)).toEqual({ ok: false, code: 'metric_already_gone' });
    existing = { id: ID };
    deleteRows = [];
    expect(await deleteMetricEntry(ID)).toEqual({ ok: false, code: 'metric_edit_denied' });
    expect(await deleteMetricEntry('x')).toEqual({ ok: false, code: 'metric_invalid' });
  });
});

describe('saveMetricLayout', () => {
  it('saves the default or a client layout through the RPC, in the session workspace', async () => {
    expect(await saveMetricLayout({ clientId: null, order: ['waist_cm', `custom:${ID}`], hidden: ['vo2_max'] })).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ op: 'rpc:save_metric_layout', payload: { p_workspace: 'ws', p_order: ['waist_cm', `custom:${ID}`], p_hidden: ['vo2_max'] } });
    expect(calls[0]!.payload).not.toHaveProperty('p_client');
    expect(await saveMetricLayout({ clientId: CLIENT, order: [], hidden: [] })).toEqual({ ok: true });
    expect(calls[1]!.payload).toMatchObject({ p_client: CLIENT });
  });

  it('refuses bad keys, and turns refusals into codes', async () => {
    expect(await saveMetricLayout({ clientId: null, order: ['steps'], hidden: [] })).toEqual({ ok: false, code: 'metric_invalid' });
    expect(await saveMetricLayout({ clientId: null, order: ['waist_cm', 'waist_cm'], hidden: [] })).toEqual({ ok: false, code: 'metric_invalid' });
    expect(await saveMetricLayout({ clientId: 'nope', order: [], hidden: [] })).toEqual({ ok: false, code: 'metric_invalid' });
    expect(calls).toHaveLength(0);
    rpcError = { code: '42501', message: 'rls' };
    expect(await saveMetricLayout({ clientId: CLIENT, order: [], hidden: [] })).toEqual({ ok: false, code: 'metric_save_denied' });
    rpcError = { code: '08006', message: 'gone' };
    expect(await saveMetricLayout({ clientId: CLIENT, order: [], hidden: [] })).toEqual({ ok: false, code: 'metric_layout_save_failed' });
  });

  it('resets a client to the default by deleting their own layout', async () => {
    expect(await resetMetricLayout(CLIENT)).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ op: 'delete', filters: { workspace_id: 'ws', client_id: CLIENT } });
  });
});

describe('addCustomMetric', () => {
  const metric = { name: ' Hip ', kind: 'number' as const, unitLabel: 'cm', min: 40, max: 200, decimals: 1 };

  it('adds a this-client-only metric with client_id and no layout write', async () => {
    const out = await addCustomMetric({ ...metric, clientId: CLIENT, scope: 'client' });
    expect(out).toEqual({ ok: true, key: `custom:${insertedId}`, shownForAll: false });
    expect(calls.find((c) => c.op === 'insert')?.payload).toEqual({
      workspace_id: 'ws', client_id: CLIENT, name: 'Hip', kind: 'number', unit_label: 'cm', min: 40, max: 200, decimals: 1,
    });
    expect(calls.some((c) => c.op.startsWith('rpc:'))).toBe(false);
  });

  it('adds an all-clients metric and shows it for all', async () => {
    const out = await addCustomMetric({ ...metric, clientId: CLIENT, scope: 'all' });
    expect(out).toEqual({ ok: true, key: `custom:${insertedId}`, shownForAll: true });
    expect(calls.find((c) => c.op === 'insert')?.payload).toMatchObject({ workspace_id: 'ws', client_id: null });
    expect(calls.find((c) => c.op.startsWith('rpc:'))).toMatchObject({ op: 'rpc:show_custom_metric_for_all', payload: { p_id: insertedId } });
  });

  it('keeps an all-clients metric when showing it fails (a warning, not an error)', async () => {
    rpcError = { code: '23514', message: 'full' };
    expect(await addCustomMetric({ ...metric, clientId: CLIENT, scope: 'all' })).toEqual({ ok: true, key: `custom:${insertedId}`, shownForAll: false });
  });

  it('maps a name clash to measure_name_taken_scope for one client, metric_widen_name_taken for all clients', async () => {
    insertError = { code: '23505', message: 'duplicate' };
    expect(await addCustomMetric({ ...metric, clientId: CLIENT, scope: 'client' })).toEqual({ ok: false, code: 'measure_name_taken_scope' });
    expect(await addCustomMetric({ ...metric, clientId: CLIENT, scope: 'all' })).toEqual({ ok: false, code: 'metric_widen_name_taken' });
    insertError = { code: '08006', message: 'gone' };
    expect(await addCustomMetric({ ...metric, clientId: CLIENT, scope: 'client' })).toEqual({ ok: false, code: 'measure_add_failed' });
  });

  it('checks the metric, the client and the scope before any query', async () => {
    expect(await addCustomMetric({ ...metric, min: 5, max: 1, clientId: CLIENT, scope: 'client' })).toEqual({ ok: false, code: 'measure_range_invalid' });
    expect(await addCustomMetric({ ...metric, clientId: 'nope', scope: 'client' })).toEqual({ ok: false, code: 'measure_invalid' });
    expect(await addCustomMetric({ ...metric, clientId: CLIENT, scope: 'everyone' as never })).toEqual({ ok: false, code: 'measure_invalid' });
    expect(calls).toHaveLength(0);
  });
});

describe('showCustomMetricForAll', () => {
  it('widens through the RPC', async () => {
    expect(await showCustomMetricForAll(ID)).toEqual({ ok: true });
    expect(calls).toEqual([{ op: 'rpc:show_custom_metric_for_all', payload: { p_id: ID }, filters: {} }]);
  });

  it('showCustomMetricForAll maps 42501 to metric_widen_denied', async () => {
    rpcError = { code: '42501', message: 'Metrics a client made stay theirs.' };
    expect(await showCustomMetricForAll(ID)).toEqual({ ok: false, code: 'metric_widen_denied' });
    rpcError = { code: '23505', message: 'duplicate' };
    expect(await showCustomMetricForAll(ID)).toEqual({ ok: false, code: 'metric_widen_name_taken' });
    rpcError = { code: '23514', message: 'full' };
    expect(await showCustomMetricForAll(ID)).toEqual({ ok: false, code: 'metric_widen_failed' });
  });

  it('refuses a bad id before any query', async () => {
    expect(await showCustomMetricForAll('x')).toMatchObject({ ok: false, code: 'measure_invalid' });
    expect(calls).toHaveLength(0);
  });
});

describe('renameCustomMetric and deleteCustomMetric', () => {
  it('renames in the session workspace, and names a taken name', async () => {
    updateRows = [{ id: ID }];
    expect(await renameCustomMetric(ID, ' Hips ')).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ op: 'update', payload: { name: 'Hips' }, filters: { id: ID, workspace_id: 'ws' } });
    expect(await renameCustomMetric(ID, ' ')).toEqual({ ok: false, code: 'measure_name_invalid' });
    updateRows = [];
    expect(await renameCustomMetric(ID, 'Hips')).toEqual({ ok: false, code: 'measure_rename_failed' });
  });
  it('a name this client or all clients already have is measure_name_taken_scope', async () => {
    updateError = { code: '23505', message: 'duplicate' };
    expect(await renameCustomMetric(ID, 'Hips')).toEqual({ ok: false, code: 'measure_name_taken_scope' });
  });
  it('deletes by archiving (history kept)', async () => {
    expect(await deleteCustomMetric(ID)).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ op: 'update', filters: { id: ID, workspace_id: 'ws' } });
    expect(calls[0]!.payload).toHaveProperty('archived_at');
    expect(await deleteCustomMetric('x')).toEqual({ ok: false, code: 'measure_invalid' });
  });
});
