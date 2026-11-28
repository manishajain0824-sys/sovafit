'use server';

import { revalidatePath } from 'next/cache';
import { isMetricInRange, isMetricKey, isMetricTileKey, validateCustomMetric, validateCustomMetricName, type CustomMetricInput, type MetricTileKey } from '@caltracker/shared';
import { fail, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// The coach logs, changes and deletes manual Metrics entries (body_metrics). Every action starts with requireCoach();
// the workspace id never comes from the browser. RLS does the real checking: the coach may add entries only for a
// current client of this workspace, marked as the coach's, and may change or delete only manual entries a coach made.
// InBody scans keep going through the scan form (progress/actions.ts).

export type Outcome = { ok: true } | ActionFailure;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const refresh = () => revalidatePath('/clients/[clientId]', 'layout');

export type SaveMetricInput = {
  /** Made in the browser when the form opens, so a retry edits the same entry instead of adding another. */
  id: string;
  clientId: string;
  /** A built-in metric or the coach's own (custom:<uuid>; its range is checked by the database). */
  metricKey: MetricTileKey;
  measuredOn: string;
  /** Stored value (kg, %, mL/kg/min, cm, bpm): convert with metricFromDisplay / parseMetricInput first. */
  value: number;
};

export async function saveMetricEntry(input: SaveMetricInput): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  const { id, clientId, metricKey, measuredOn, value } = input;
  if (
    !isUuid(id) || !isUuid(clientId) || !isMetricTileKey(metricKey) || typeof measuredOn !== 'string' ||
    !DATE.test(measuredOn) || typeof value !== 'number' || !Number.isFinite(value) ||
    (isMetricKey(metricKey) && !isMetricInRange(metricKey, value))
  ) {
    return fail('metric_invalid', 'action:metrics.saveMetricEntry');
  }

  const supabase = await createServerSupabase();
  // An edit (or a retry of a save that already went through): RLS lets the update touch only the coach's own entry.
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
    // The id exists but is not the coach's to change (the client's entry, or another metric).
    if (error.code === '23505') return fail('metric_edit_denied', 'action:metrics.saveMetricEntry');
    return failFor(error);
  }
  refresh();
  return { ok: true };
}

function failFor(error: { code?: string }): ActionFailure {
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

export type AddCustomMetricInput = CustomMetricInput & {
  /** The layout being edited, so the new metric shows at its end: the default (null) or one client's. */
  layout: MetricLayoutInput;
};

/**
 * Adds a coach's own metric (also on the scan form, as before) and shows it last in the layout being edited. When the
 * metric is made but showing it fails, it still counts as added (`layoutSaved: false`), so trying again never fails
 * with "name taken": the coach switches it on in the list instead.
 */
export async function addCustomMetric(
  input: AddCustomMetricInput,
): Promise<{ ok: true; key: MetricTileKey; layoutSaved: boolean } | ActionFailure> {
  const { workspaceId, units } = await requireCoach();
  // The range comes typed in the coach's units; a length or weight is stored in cm or kg.
  const checked = validateCustomMetric(input, units);
  if (!checked.ok) return fail(checked.code, 'action:metrics.addCustomMetric');
  const { name, kind, unitLabel, min, max, decimals } = checked.value;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('custom_metrics')
    .insert({ workspace_id: workspaceId, name, kind, unit_label: unitLabel, min, max, decimals })
    .select('id')
    .single();
  if (error || !data) {
    if (error?.code === '23505') return fail('measure_name_taken', 'action:metrics.addCustomMetric');
    return fail('measure_add_failed', 'action:metrics.addCustomMetric');
  }
  const key: MetricTileKey = `custom:${data.id}`;
  const layout = input.layout;
  const shown = await saveMetricLayout({
    clientId: layout.clientId,
    order: [...layout.order.filter((k) => k !== key), key],
    hidden: layout.hidden.filter((k) => k !== key),
  });
  refresh();
  return { ok: true, key, layoutSaved: shown.ok };
}

/** Renames a coach's own metric (its values, unit and range stay). */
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
  if (error?.code === '23505') return fail('measure_name_taken', 'action:metrics.renameCustomMetric');
  if (error || data.length === 0) return fail('measure_rename_failed', 'action:metrics.renameCustomMetric');
  refresh();
  return { ok: true };
}

/**
 * "Delete" a coach's own metric: it is archived, so its history stays (on the scan printouts and its own page) but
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
