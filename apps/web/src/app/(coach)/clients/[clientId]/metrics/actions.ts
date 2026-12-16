'use server';

import { revalidatePath } from 'next/cache';
import { billingRefusal, isAppleHealthOnlyKey, isMetricInRange, isMetricKey, isMetricTileKey, validateCustomMetric, validateCustomMetricName, type CustomMetricInput, type MetricTileKey } from '@caltracker/shared';
import { fail, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// The coach logs, changes and deletes manual Metrics entries (body_metrics). Every action starts with requireCoach();
// the workspace id never comes from the browser. RLS does the real checking: the coach may add entries only for a
// current client of this workspace, marked as the coach's; may change every manual entry of an active client (the
// coach's own and the ones the client typed in); and may delete any entry, Apple Health imports too. InBody scans keep
// going through the scan form (progress/actions.ts).

export type Outcome = { ok: true } | ActionFailure;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const refresh = () => revalidatePath('/clients/[clientId]', 'layout');

export type SaveMetricInput = {
  /** Made in the browser when the form opens, so a retry edits the same entry instead of adding another. */
  id: string;
  clientId: string;
  /** A built-in metric or a custom one (custom:<uuid>; its range is checked by the database). */
  metricKey: MetricTileKey;
  measuredOn: string;
  /** Stored value (kg, %, mL/kg/min, cm, bpm): convert with metricFromDisplay / parseMetricInput first. */
  value: number;
};

export async function saveMetricEntry(input: SaveMetricInput): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  const { id, clientId, metricKey, measuredOn, value } = input;
  if (
    !isUuid(id) || !isUuid(clientId) || !isMetricTileKey(metricKey) || isAppleHealthOnlyKey(metricKey) || typeof measuredOn !== 'string' ||
    !DATE.test(measuredOn) || typeof value !== 'number' || !Number.isFinite(value) ||
    (isMetricKey(metricKey) && !isMetricInRange(metricKey, value))
  ) {
    return fail('metric_invalid', 'action:metrics.saveMetricEntry');
  }

  const supabase = await createServerSupabase();
  // An edit (or a retry of a save that already went through): RLS lets the update touch any manual entry of the
  // client, whoever typed it in; who entered it stays as it was.
  const updated = await supabase
    .from('body_metrics')
    .update({ value, measured_on: measuredOn })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .eq('metric_key', metricKey)
    .select('id');
  if (updated.error) return failFor(updated.error);
  if (updated.data.length > 0) {
    refresh();
    return { ok: true };
  }

  const { error } = await supabase.from('body_metrics').insert({
    id,
    workspace_id: workspaceId,
    client_id: clientId,
    metric_key: metricKey,
    value,
    measured_on: measuredOn,
    source: 'manual',
    entered_by_role: 'coach',
  });
  if (error) {
    // The id exists but can't be changed here (an Apple Health import, a scan value, or another metric).
    if (error.code === '23505') return fail('metric_edit_denied', 'action:metrics.saveMetricEntry');
    return failFor(error);
  }
  refresh();
  return { ok: true };
}

function failFor(error: { code?: string; message?: string; hint?: string }): ActionFailure {
  // A paused client (billing enforced): its own message, not "try again".
  if (billingRefusal(error) === 'client_paused') return fail('client_paused', 'action:metrics.saveMetricEntry');
  if (error.code === '42501') return fail('metric_save_denied', 'action:metrics.saveMetricEntry');
  if (error.code === '23514' || error.code === '22P02') return fail('metric_invalid', 'action:metrics.saveMetricEntry');
  return fail('metric_save_failed', 'action:metrics.saveMetricEntry');
}

export async function deleteMetricEntry(id: string): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return fail('metric_invalid', 'action:metrics.deleteMetricEntry');
  const supabase = await createServerSupabase();
  const row = await supabase.from('body_metrics').select('id').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
  if (row.error) return fail('metric_delete_failed', 'action:metrics.deleteMetricEntry');
  if (!row.data) return fail('metric_already_gone', 'action:metrics.deleteMetricEntry');
  const { data, error } = await supabase.from('body_metrics').delete().eq('id', id).eq('workspace_id', workspaceId).select('id');
  if (error) return fail('metric_delete_failed', 'action:metrics.deleteMetricEntry');
  if (data.length === 0) return fail('metric_edit_denied', 'action:metrics.deleteMetricEntry');
  refresh();
  return { ok: true };
}

// ---------- Layout: which tiles show, in what order (metric_layouts) ----------

export type MetricLayoutInput = {
  /** null: the coach's default for every client; else that client's own layout. */
  clientId: string | null;
  order: string[];
  hidden: string[];
};

const keysOk = (keys: unknown): keys is string[] =>
  Array.isArray(keys) && keys.length <= 100 && keys.every(isMetricTileKey) && new Set(keys).size === keys.length;

export async function saveMetricLayout(input: MetricLayoutInput): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  const { clientId, order, hidden } = input;
  if ((clientId !== null && !isUuid(clientId)) || !keysOk(order) || !keysOk(hidden)) {
    return fail('metric_invalid', 'action:metrics.saveMetricLayout');
  }
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('save_metric_layout', {
    p_workspace: workspaceId,
    p_order: order,
    p_hidden: hidden,
    ...(clientId ? { p_client: clientId } : {}),
  });
  if (error) {
    if (error.code === '42501') return fail('metric_save_denied', 'action:metrics.saveMetricLayout');
    if (error.code === '23514') return fail('metric_invalid', 'action:metrics.saveMetricLayout');
    return fail('metric_layout_save_failed', 'action:metrics.saveMetricLayout');
  }
  refresh();
  return { ok: true };
}

/** The client goes back to the coach's default layout (their own one is deleted). */
export async function resetMetricLayout(clientId: string): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(clientId)) return fail('metric_invalid', 'action:metrics.resetMetricLayout');
  const supabase = await createServerSupabase();
  const { error } = await supabase.from('metric_layouts').delete().eq('workspace_id', workspaceId).eq('client_id', clientId);
  if (error) return fail('metric_layout_save_failed', 'action:metrics.resetMetricLayout');
  refresh();
  return { ok: true };
}

export type MetricScope = 'client' | 'all';

export type AddCustomMetricInput = CustomMetricInput & {
  /** The client whose Metrics tab the metric is added from. */
  clientId: string;
  /** 'client': only on this client's Metrics; 'all': on every client's (current and future). */
  scope: MetricScope;
};

/**
 * Adds a coach's metric for one client or for all. A one-client metric shows on that client's Metrics by itself (no
 * layout to write). An all-client one is then shown on the default layout and every client's own layout
 * (show_custom_metric_for_all); when that fails it still counts as added (`shownForAll: false`), so trying again never
 * fails with "name taken": the coach switches it on in the list or uses "Show for all clients…" instead.
 */
export async function addCustomMetric(
  input: AddCustomMetricInput,
): Promise<{ ok: true; key: MetricTileKey; shownForAll: boolean } | ActionFailure> {
  const { workspaceId, units } = await requireCoach();
  // The range comes typed in the coach's units; a length or weight is stored in cm or kg.
  const checked = validateCustomMetric(input, units);
  if (!checked.ok) return fail(checked.code, 'action:metrics.addCustomMetric');
  if (!isUuid(input.clientId) || (input.scope !== 'client' && input.scope !== 'all')) {
    return fail('measure_invalid', 'action:metrics.addCustomMetric');
  }
  const { name, kind, unitLabel, min, max, decimals } = checked.value;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('custom_metrics')
    .insert({
      workspace_id: workspaceId,
      // RLS checks this is a client of the workspace.
      client_id: input.scope === 'client' ? input.clientId : null,
      name,
      kind,
      unit_label: unitLabel,
      min,
      max,
      decimals,
    })
    .select('id')
    .single();
  if (error || !data) {
    // A name taken. One client: this client's or an all-client metric has it. All clients: any active name in the
    // workspace clashes, usually another client's own metric. Neither message names the other client.
    if (error?.code === '23505') {
      return fail(input.scope === 'all' ? 'metric_widen_name_taken' : 'measure_name_taken_scope', 'action:metrics.addCustomMetric');
    }
    return fail('measure_add_failed', 'action:metrics.addCustomMetric');
  }
  const key: MetricTileKey = `custom:${data.id}`;
  let shownForAll = false;
  if (input.scope === 'all') {
    const shown = await supabase.rpc('show_custom_metric_for_all', { p_id: data.id });
    shownForAll = !shown.error;
    // Still reported (fail sends *_failed codes to PostHog), though the add itself succeeded.
    if (shown.error) fail('metric_widen_failed', 'action:metrics.addCustomMetric');
  }
  refresh();
  return { ok: true, key, shownForAll };
}

/**
 * "Show for all clients…": a coach's one-client metric becomes an all-client one, shown on every client's Metrics.
 * A metric a client made stays theirs (42501); a name another client's or an all-client metric already has is 23505.
 */
export async function showCustomMetricForAll(id: string): Promise<Outcome> {
  await requireCoach();
  if (!isUuid(id)) return fail('measure_invalid', 'action:metrics.showCustomMetricForAll');
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('show_custom_metric_for_all', { p_id: id });
  if (error) {
    if (error.code === '42501') return fail('metric_widen_denied', 'action:metrics.showCustomMetricForAll');
    if (error.code === '23505') return fail('metric_widen_name_taken', 'action:metrics.showCustomMetricForAll');
    return fail('metric_widen_failed', 'action:metrics.showCustomMetricForAll');
  }
  refresh();
  return { ok: true };
}

/**
 * Renames a custom metric, the coach's or one this client made (its values, unit and range stay). A name this client's
 * or an all-client metric already has is 23505 (one message either way, so no other client's name leaks).
 */
export async function renameCustomMetric(id: string, name: string): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  const checked = validateCustomMetricName(name);
  if (!isUuid(id)) return fail('measure_invalid', 'action:metrics.renameCustomMetric');
  if (!checked.ok) return fail(checked.code, 'action:metrics.renameCustomMetric');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('custom_metrics')
    .update({ name: checked.value })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id');
  if (error?.code === '23505') return fail('measure_name_taken_scope', 'action:metrics.renameCustomMetric');
  if (error || data.length === 0) return fail('measure_rename_failed', 'action:metrics.renameCustomMetric');
  refresh();
  return { ok: true };
}

/**
 * "Delete" a custom metric (the coach's, or one this client made): it is archived, so its history stays (on the scan printouts and its own page) but
 * its tile, the Log metric chip and the scan form field disappear. Already archived counts as done.
 */
export async function deleteCustomMetric(id: string): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return fail('measure_invalid', 'action:metrics.deleteCustomMetric');
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from('custom_metrics')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .is('archived_at', null);
  if (error) return fail('measure_archive_failed', 'action:metrics.deleteCustomMetric');
  refresh();
  return { ok: true };
}

// ---------- Required metrics (client_metric_prefs.required) ----------

/**
 * "Client's metrics": the metrics this client must keep on their Metrics (they can't hide or delete them, only move
 * them). The database checks the coach, the client and every key (built-in, or an active coach-made metric for all
 * clients or for this client).
 */
export async function setClientRequiredMetrics(clientId: string, required: string[]): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(clientId) || !keysOk(required)) return fail('metric_invalid', 'action:metrics.setClientRequiredMetrics');
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('set_client_required_metrics', { p_workspace: workspaceId, p_client: clientId, p_required: required });
  if (error) return requiredFailure(error, 'action:metrics.setClientRequiredMetrics');
  refresh();
  return { ok: true };
}

/**
 * "Use for all clients": the same required metrics for every current client of the workspace (a metric made for one
 * client stays required for that client only). Returns how many clients got them.
 */
export async function setRequiredMetricsForAll(required: string[]): Promise<{ ok: true; clients: number } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!keysOk(required)) return fail('metric_invalid', 'action:metrics.setRequiredMetricsForAll');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('set_required_metrics_for_all', { p_workspace: workspaceId, p_required: required });
  if (error) return requiredFailure(error, 'action:metrics.setRequiredMetricsForAll');
  refresh();
  return { ok: true, clients: data };
}

function requiredFailure(error: { code?: string }, where: string): ActionFailure {
  if (error.code === '42501') return fail('metric_save_denied', where);
  if (error.code === '23514') return fail('metric_invalid', where);
  return fail('metric_layout_save_failed', where);
}
