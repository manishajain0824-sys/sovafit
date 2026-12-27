'use server';

import { revalidatePath } from 'next/cache';
import { BUILT_IN_METRIC_KEYS, scanFieldChoice } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { addCustomMetric, type MetricScope } from '../metrics/actions';

// Every action starts with requireCoach(). The database does the real checking: save_body_measurement validates the
// ranges and who may write what, and RLS limits deletes and custom measure changes to this workspace's coach. The
// workspace id is never taken from the browser. Printout files are removed through the Storage API, never by SQL on
// storage.objects (that would leave the real file behind).

export type Outcome<T extends object = object> = ({ ok: true } & T) | (ActionFailure & { warning?: string });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BUCKET = 'scan-attachments';
const UPLOAD_LEFT_BEHIND = "The scan wasn't saved, and the uploaded printout file could not be removed.";
const refresh = () => {
  revalidatePath('/clients/[clientId]', 'layout');
  // InBody scans, all clients (under Clients and under Assessments) shows the same scans.
  revalidatePath('/clients/inbody');
  revalidatePath('/assessments/inbody');
};
/** More measures than any scan form has (built-ins plus custom ones); the database checks each key. */
const MAX_SCAN_VALUES = 200;
const PRINTOUT_PATH = (ws: string, client: string) =>
  new RegExp(`^${ws}/${client}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(webp|jpg|pdf)$`, 'i');

export type SaveScanInput = {
  /** Made in the browser when the form opens, so a retry edits the same scan instead of adding another. */
  id: string;
  clientId: string;
  measuredOn: string;
  /** Stored values: kg for mass measures. */
  values: Record<string, number>;
  /** undefined keeps the current printout, null removes it, a path replaces it (the file is already uploaded). */
  attachmentPath?: string | null;
};

/** Does any scan the caller can see point at this printout? On a read error, assume yes (keep the file). */
async function printoutInUse(supabase: Awaited<ReturnType<typeof createServerSupabase>>, path: string): Promise<boolean> {
  const { data, error } = await supabase.from('body_measurements').select('id').eq('attachment_path', path).limit(1);
  return Boolean(error) || (data ?? []).length > 0;
}

/**
 * Removes the printout a scan no longer uses (its row is already deleted or changed). Another scan may use the same file:
 * then it stays, and that is fine. True when the file should be gone but isn't: storage refused, or we couldn't check
 * (then it is kept, because a lost printout can't be brought back).
 */
async function printoutLeftBehind(supabase: Awaited<ReturnType<typeof createServerSupabase>>, path: string): Promise<boolean> {
  const others = await supabase.from('body_measurements').select('id').eq('attachment_path', path).limit(1);
  if (others.error) return true;
  if (others.data.length > 0) return false;
  return Boolean((await supabase.storage.from(BUCKET).remove([path])).error);
}

export async function saveScan(input: SaveScanInput): Promise<Outcome<{ warning?: string }>> {
  const { workspaceId } = await requireCoach();
  const { id, clientId, measuredOn, values, attachmentPath } = input;
  if (!isUuid(id) || !isUuid(clientId) || typeof measuredOn !== 'string' || !DATE.test(measuredOn)) {
    return fail('scan_invalid', 'action:progress.saveScan');
  }
  if (
    typeof values !== 'object' || values === null || Array.isArray(values) ||
    Object.keys(values).length > MAX_SCAN_VALUES ||
    Object.entries(values).some(([k, v]) => k.length > 100 || typeof v !== 'number' || !Number.isFinite(v))
  ) {
    return fail('scan_invalid', 'action:progress.saveScan');
  }
  if (attachmentPath != null && (typeof attachmentPath !== 'string' || !PRINTOUT_PATH(workspaceId, clientId).test(attachmentPath))) {
    return fail('scan_printout_invalid', 'action:progress.saveScan');
  }

  const supabase = await createServerSupabase();
  const before = await supabase.from('body_measurements').select('attachment_path').eq('id', id).maybeSingle();
  // Without the current printout path, a replaced or cleared file could be left behind unnoticed: stop here.
  if (before.error) return failFor(before.error, 'scan_save_failed', 'action:progress.saveScan');
  const oldPath = before.data?.attachment_path ?? null;

  const p: Record<string, unknown> = { id, workspace_id: workspaceId, client_id: clientId, measured_on: measuredOn, values };
  if (attachmentPath !== undefined) p.attachment_path = attachmentPath;
  const { error } = await supabase.rpc('save_body_measurement', { p: p as never });
  if (error) {
    // A new file was uploaded for a save that did not happen: take it back.
    let warning: string | undefined;
    // Only the exact new-upload shape (checked above) and only when no other scan points at the file, so a forged path
    // can't delete another scan's printout.
    if (typeof attachmentPath === 'string' && attachmentPath !== oldPath && !(await printoutInUse(supabase, attachmentPath))) {
      const removed = await supabase.storage.from(BUCKET).remove([attachmentPath]);
      if (removed.error) warning = UPLOAD_LEFT_BEHIND;
    }
    // Only a code goes back: some database messages name a custom measure the coach typed.
    const code =
      error.code === '42501'
        ? /new scan/i.test(error.message) ? 'scan_edit_denied' : 'scan_save_denied'
        : error.code === '23514'
          ? /printout/i.test(error.message) ? 'scan_printout_invalid' : /at least one/i.test(error.message) ? 'scan_empty' : 'scan_invalid'
          : 'scan_save_failed';
    const failed = fail(code, 'action:progress.saveScan');
    return warning ? { ...failed, warning } : failed;
  }

  let warning: string | undefined;
  if (attachmentPath !== undefined && oldPath && oldPath !== attachmentPath) {
    if (await printoutLeftBehind(supabase, oldPath)) warning = 'Saved, but the old printout could not be removed.';
  }
  refresh();
  return warning ? { ok: true, warning } : { ok: true };
}

export async function deleteScan(id: string): Promise<Outcome<{ warning?: string }>> {
  await requireCoach();
  if (!isUuid(id)) return fail('scan_invalid', 'action:progress.deleteScan');
  const supabase = await createServerSupabase();
  const row = await supabase.from('body_measurements').select('attachment_path').eq('id', id).maybeSingle();
  if (row.error) return failFor(row.error, 'scan_delete_failed', 'action:progress.deleteScan');
  if (!row.data) return fail('scan_already_gone', 'action:progress.deleteScan');

  const { data, error } = await supabase.from('body_measurements').delete().eq('id', id).select('id');
  if (error) return failFor(error, 'scan_delete_failed', 'action:progress.deleteScan');
  if (data.length === 0) return fail('scan_delete_denied', 'action:progress.deleteScan');

  let warning: string | undefined;
  const path = row.data.attachment_path;
  if (path) {
    if (await printoutLeftBehind(supabase, path)) warning = 'The scan is deleted, but its printout file could not be removed.';
  }
  refresh();
  return warning ? { ok: true, warning } : { ok: true };
}

export type CustomMeasureInput = {
  name: string;
  unitLabel: string;
  min: number;
  max: number;
  /** The client whose scan form the measure is added from. */
  clientId: string;
  /** For this client only, or for all clients (then also shown on every Metrics layout). */
  scope: MetricScope;
};

/**
 * A custom measure from the scan form: a number with its own label, added like any custom metric (addCustomMetric), so
 * the same scope rules and name checks apply. `shownForAll`: an all-client one is on every Metrics layout (false for a
 * one-client measure, and for an all-client one that could not be put on the layouts: it is added all the same, and
 * Metrics › Customize can show it).
 */
export async function addCustomMeasure(input: CustomMeasureInput): Promise<Outcome<{ shownForAll: boolean }>> {
  await requireCoach();
  const added = await addCustomMetric({
    name: input.name,
    kind: 'number',
    unitLabel: input.unitLabel,
    min: input.min,
    max: input.max,
    decimals: 1,
    clientId: input.clientId,
    scope: input.scope,
  });
  if (!added.ok) return added;
  return { ok: true, shownForAll: added.shownForAll };
}

/** Archiving hides a measure from the scan form but keeps its history. */
export async function archiveCustomMeasure(id: string): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return fail('measure_invalid', 'action:progress.archiveCustomMeasure');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('custom_metrics')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .is('archived_at', null)
    .select('id');
  if (error || data.length === 0) return fail('measure_archive_failed', 'action:progress.archiveCustomMeasure');
  refresh();
  return { ok: true };
}

/**
 * "Fields": which InBody sheet fields the workspace's scan form shows (the coach's form here and the
 * clients' in the app). Only a coach of the workspace may write it (RLS); the database checks every key.
 */
export async function saveScanFields(fields: string[]): Promise<Outcome> {
  const { workspaceId } = await requireCoach();
  if (!Array.isArray(fields) || fields.length === 0 || fields.length > BUILT_IN_METRIC_KEYS.length) {
    return fail('scan_invalid', 'action:progress.saveScanFields');
  }
  const picked = scanFieldChoice(fields);
  if (picked.length !== new Set(fields).size) return fail('scan_invalid', 'action:progress.saveScanFields');
  const supabase = await createServerSupabase();
  // Update the workspace's row, or add it the first time (no upsert: only `fields` is updatable, not workspace_id).
  const updated = await supabase.from('scan_field_settings').update({ fields: picked }).eq('workspace_id', workspaceId).select('workspace_id');
  if (updated.error) return failFor(updated.error, 'scan_fields_save_failed', 'action:progress.saveScanFields');
  if (updated.data.length === 0) {
    const inserted = await supabase.from('scan_field_settings').insert({ workspace_id: workspaceId, fields: picked });
    // Another coach of the workspace added it a moment ago: write over it.
    const error =
      inserted.error?.code === '23505'
        ? (await supabase.from('scan_field_settings').update({ fields: picked }).eq('workspace_id', workspaceId)).error
        : inserted.error;
    if (error) return failFor(error, 'scan_fields_save_failed', 'action:progress.saveScanFields');
  }
  refresh();
  return { ok: true };
}
