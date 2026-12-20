// The client's own Metrics. Reads come from the metric_entries view (new Metrics entries plus InBody scan values and
// weigh-ins from the older body tables), through RLS: a client sees only their own entries while still a client.
// Writes go to body_metrics, which RLS limits to the client's own entries marked as theirs; scans and old weigh-ins
// stay where they are (body-api.ts). Apple Health samples go through sync_apple_health_metrics, so a re-sync updates
// instead of adding duplicates.
// Custom metrics (custom_metrics): RLS shows the client every all-client one and their own; a client adds their own
// (client_id = themselves; the database marks it as client-made) and may only rename or archive those.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import {
  readAllPages,
  toClientMetricPrefs,
  toMetricEntries,
  toMetricTileEntries,
  validateClientMetric,
  validateCustomMetricName,
  type ClientMetricPrefs,
  type CustomMetricKind,
  type CustomMetricRecord,
  type DeviceMetricSource,
  type IsoDate,
  type MetricEntry,
  type MetricGroupId,
  type MetricEntryRow,
  type MetricTileKey,
} from '@caltracker/shared';
import { progressCachePrefix } from './device-cache-keys';
import {
  DELETE_CHUNK,
  appleHealthBatches,
  chunk,
  sendBatches,
  parseCachedMetrics,
  parseCachedMetricsBundle,
  serializeMetrics,
  serializeMetricsBundle,
  toCustomMetricRecord,
  toMetricLayout,
  type AppleHealthSample,
  type MetricsBundle,
} from './metrics-logic';
import { requireMyId } from './me';
import { METRIC_NAME_TAKEN, metricNameTakenText } from './metrics-view';
import { supabase } from './supabase';

export const METRICS_LOAD_FAILED = 'Something went wrong. Pull down to try again.';
export const METRIC_SAVE_FAILED = 'Could not save that. Check your connection and try again.';
export const METRIC_DELETE_FAILED = 'Could not delete that entry. Check your connection and try again.';
export const APPLE_HEALTH_SYNC_FAILED = 'Could not bring in your Apple Health data. Try again later.';
export const HEALTH_CONNECT_SYNC_FAILED = 'Could not bring in your Health Connect data. Try again later.';
export const METRIC_ADD_FAILED = 'Could not add that metric. Check your connection and try again.';
export const METRIC_INVALID = 'Enter a name of up to 40 characters, and a unit of up to 10.';
export const METRIC_RENAME_FAILED = 'Could not rename that metric. Check your connection and try again.';
export const METRIC_REGROUP_FAILED = 'Could not change the group. Check your connection and try again.';
export const METRIC_REMOVE_FAILED = 'Could not remove that metric. Check your connection and try again.';
export const METRIC_PREFS_FAILED = 'Could not save your Metrics. Check your connection and try again.';
export const METRIC_DELETE_METRIC_FAILED = 'Could not delete that metric. Check your connection and try again.';

/** Adding or renaming a metric to a name the client (or every client) already has: metricNameTakenText says whose. */
export class MetricNameTakenError extends Error {
  constructor() {
    super(METRIC_NAME_TAKEN);
    this.name = 'MetricNameTakenError';
  }
}

export type { MetricsBundle };

// Under the Progress prefix, so Sign out forgets them (keysToForget). The first copy (built-in metrics only) stays as
// it is for the Progress tab and older builds; the bundle (custom metrics and layout too) has its own versioned key.
const cacheKey = (userId: string, workspaceId: string) => `${progressCachePrefix(userId)}metrics.${workspaceId}`;
const bundleCacheKey = (userId: string, workspaceId: string) => `${progressCachePrefix(userId)}metrics:v2:${workspaceId}`;

/** The custom metric columns the app reads (with its scope and who made it). Older builds read fewer; that is fine. */
const CUSTOM_COLUMNS = 'id, name, kind, unit_label, min, max, decimals, archived_at, client_id, created_by_role, metric_group';

function warn(what: string, error: { message: string }): void {
  console.warn(`[metrics] ${what}: ${error.message}`);
}

/** The plain message, keeping the database's error code (so the Apple Health sync can tell a refusal from no signal). */
function withCode(message: string, error: { code?: string; message: string }): Error & { code?: string; cause?: unknown } {
  return Object.assign(new Error(message), { code: error.code, cause: error });
}

// The user id from supabase-js's auth events (me.ts): no extra session read per request; works without signal.
const myId = (): Promise<string> => requireMyId();

/** The copy saved on the phone by the last successful read, or null. */
export async function readCachedMetrics(userId: string, workspaceId: string): Promise<MetricEntry[] | null> {
  try {
    return parseCachedMetrics(await AsyncStorage.getItem(cacheKey(userId, workspaceId)));
  } catch {
    return null;
  }
}

/** Every metric_entries row of the signed-in client with this coach, newest first. */
function readMyMetricRows(userId: string, workspaceId: string): Promise<MetricEntryRow[]> {
  // Page by page: the server returns at most 1000 rows per request (see readAllPages).
  return readAllPages(async (from, to) => {
    const { data, error } = await supabase
      .from('metric_entries')
      .select('origin, id, metric_key, value, measured_on, measured_at, created_at, source, entered_by_role, external_id')
      .eq('client_id', userId)
      .eq('workspace_id', workspaceId)
      .order('measured_on', { ascending: false })
      .order('created_at', { ascending: false })
      .order('origin')
      .order('id')
      .order('metric_key')
      .range(from, to);
    if (error) {
      warn('load', error);
      throw new Error(METRICS_LOAD_FAILED);
    }
    return data;
  });
}

/** Every built-in Metrics value of the signed-in client with this coach, newest first. Saves a copy on the phone. */
export async function fetchMyMetrics(userId: string, workspaceId: string): Promise<MetricEntry[]> {
  const entries = toMetricEntries(await readMyMetricRows(userId, workspaceId));
  void AsyncStorage.setItem(cacheKey(userId, workspaceId), serializeMetrics(entries)).catch(() => undefined);
  return entries;
}

/** The bundle saved on the phone by the last successful read, or null. */
export async function readCachedMetricsBundle(userId: string, workspaceId: string): Promise<MetricsBundle | null> {
  try {
    return parseCachedMetricsBundle(await AsyncStorage.getItem(bundleCacheKey(userId, workspaceId)));
  } catch {
    return null;
  }
}

/**
 * Everything the Metrics screen shows: every value (custom metrics' too), the custom metrics the client can see
 * (archived ones too, so their history still reads), and the tile layout that applies to them. Saves a copy on the phone.
 */
export async function fetchMyMetricsBundle(userId: string, workspaceId: string): Promise<MetricsBundle> {
  const [rows, customs, layout, prefs] = await Promise.all([
    readMyMetricRows(userId, workspaceId),
    supabase.from('custom_metrics').select(CUSTOM_COLUMNS).eq('workspace_id', workspaceId).order('created_at'),
    supabase.rpc('my_metric_layout', { p_workspace: workspaceId }),
    // The client's own order and hidden rows, and what the coach requires (RLS: their own row only).
    supabase.from('client_metric_prefs').select('tile_order, hidden, required').eq('workspace_id', workspaceId).eq('client_id', userId).maybeSingle(),
  ]);
  if (customs.error || layout.error || prefs.error) {
    warn('load', (customs.error ?? layout.error ?? prefs.error)!);
    throw new Error(METRICS_LOAD_FAILED);
  }
  const bundle: MetricsBundle = {
    entries: toMetricTileEntries(rows),
    customs: customs.data.flatMap((c) => {
      const r = toCustomMetricRecord(c);
      return r ? [r] : [];
    }),
    layout: toMetricLayout(layout.data),
    prefs: toClientMetricPrefs(prefs.data),
  };
  void AsyncStorage.setItem(bundleCacheKey(userId, workspaceId), serializeMetricsBundle(bundle)).catch(() => undefined);
  return bundle;
}

/**
 * Logs (or, with `id`, changes) one of the client's own entries. `value` is in stored units (parseMetricInput). The id
 * is made on the phone, so a retry after a dropped connection changes the same entry instead of adding a second.
 */
export async function saveMyMetric(input: {
  workspaceId: string;
  metricKey: MetricTileKey;
  measuredOn: IsoDate;
  value: number;
  id?: string;
}): Promise<string> {
  const id = input.id ?? randomUUID();
  const updated = await supabase
    .from('body_metrics')
    .update({ value: input.value, measured_on: input.measuredOn })
    .eq('id', id)
    .select('id');
  if (updated.error) {
    warn('save', updated.error);
    throw new Error(METRIC_SAVE_FAILED);
  }
  if (updated.data.length > 0) return id;
  const { error } = await supabase.from('body_metrics').insert({
    id,
    workspace_id: input.workspaceId,
    client_id: await myId(),
    metric_key: input.metricKey,
    value: input.value,
    measured_on: input.measuredOn,
    source: 'manual',
    entered_by_role: 'client',
  });
  if (error) {
    warn('save', error);
    throw new Error(METRIC_SAVE_FAILED);
  }
  return id;
}

/** Deletes one of the client's own entries (the database refuses anything else). */
export async function deleteMyMetric(id: string): Promise<void> {
  const { data, error } = await supabase.from('body_metrics').delete().eq('id', id).select('id');
  if (error || data.length === 0) {
    if (error) warn('delete', error);
    throw new Error(METRIC_DELETE_FAILED);
  }
}

/**
 * Adds a metric of the client's own (only they and their coach see it), with its kind's fixed range. Throws
 * MetricNameTakenError when they (or every client) already have one by that name.
 */
export async function addMyMetric(
  workspaceId: string,
  userId: string,
  input: { name: string; kind: CustomMetricKind; unitLabel?: string; decimals?: number; group?: MetricGroupId },
): Promise<{ id: string }> {
  const checked = validateClientMetric(input);
  if (!checked.ok) throw withCode(METRIC_INVALID, { code: checked.code, message: checked.code });
  const m = checked.value;
  const { data, error } = await supabase
    .from('custom_metrics')
    .insert({ workspace_id: workspaceId, client_id: userId, name: m.name, kind: m.kind, unit_label: m.unitLabel, min: m.min, max: m.max, decimals: m.decimals, metric_group: input.group ?? 'other' })
    .select('id')
    .single();
  if (error?.code === '23505') throw new MetricNameTakenError();
  if (error || !data) {
    if (error) warn('add', error);
    throw new Error(METRIC_ADD_FAILED);
  }
  return { id: data.id };
}

/**
 * The words for a name clash (Add a metric, Rename…), from the client's own live metrics read again now: the list on
 * screen can be out of date (a metric added on another device, or an add whose answer was lost and then retried), and
 * then a clash with their own metric would wrongly be blamed on the coach. Without signal it uses `shown` (the list on
 * screen).
 */
export async function nameTakenMessage(name: string, shown: readonly CustomMetricRecord[], renamingId?: string): Promise<string> {
  try {
    const { data, error } = await supabase
      .from('custom_metrics')
      .select('id, name, archived_at, created_by_role')
      .eq('client_id', await myId())
      .eq('created_by_role', 'client')
      .is('archived_at', null);
    if (error || !data) return metricNameTakenText(name, shown, renamingId);
    const own = data.map((c) => ({ id: c.id, name: c.name, archived_at: c.archived_at, created_by_role: 'client' as const }));
    return metricNameTakenText(name, [...own, ...shown], renamingId);
  } catch {
    return metricNameTakenText(name, shown, renamingId);
  }
}

/** Renames one of the client's own metrics (the database refuses anyone else's). */
export async function renameMyMetric(id: string, name: string): Promise<void> {
  const checked = validateCustomMetricName(name);
  if (!checked.ok) throw withCode(METRIC_INVALID, { code: checked.code, message: checked.code });
  const { data, error } = await supabase.from('custom_metrics').update({ name: checked.value }).eq('id', id).select('id');
  if (error?.code === '23505') throw new MetricNameTakenError();
  if (error || data.length === 0) {
    if (error) warn('rename', error);
    throw new Error(METRIC_RENAME_FAILED);
  }
}

/** Puts one of the client's own metrics in a Metrics group (the database refuses anyone else's). */
export async function setMyMetricGroup(id: string, group: MetricGroupId): Promise<void> {
  const { data, error } = await supabase.from('custom_metrics').update({ metric_group: group }).eq('id', id).select('id');
  if (error || data.length === 0) {
    if (error) warn('regroup', error);
    throw new Error(METRIC_REGROUP_FAILED);
  }
}

/** Removes one of the client's own metrics: archived, so the coach still sees its history; its tile goes away. */
export async function removeMyMetric(id: string): Promise<void> {
  const { data, error } = await supabase.from('custom_metrics').update({ archived_at: new Date().toISOString() }).eq('id', id).select('id');
  if (error || data.length === 0) {
    if (error) warn('remove', error);
    throw new Error(METRIC_REMOVE_FAILED);
  }
}

/**
 * Saves the client's order and hidden rows (save_my_metric_prefs). The database drops a hide of a metric the coach
 * requires; the answer is what was saved, with the coach's required set.
 */
export async function saveMyMetricPrefs(workspaceId: string, prefs: { order: string[]; hidden: string[] }): Promise<ClientMetricPrefs | null> {
  const { data, error } = await supabase.rpc('save_my_metric_prefs', { p_workspace: workspaceId, p_order: prefs.order, p_hidden: prefs.hidden });
  if (error) {
    warn('prefs', error);
    throw withCode(METRIC_PREFS_FAILED, error);
  }
  return toClientMetricPrefs(data);
}

/** Deletes one of the client's own metrics and all its entries (delete_my_metric). Returns how many entries went. */
export async function deleteMyMetricForGood(id: string): Promise<number> {
  const { data, error } = await supabase.rpc('delete_my_metric', { p_id: id });
  if (error) {
    warn('delete metric', error);
    throw withCode(METRIC_DELETE_METRIC_FAILED, error);
  }
  return data;
}

/**
 * Sends Apple Health samples (in stored units), 500 at a time. `stillOk` runs before every batch (the caller checks the
 * same account is still signed in); when it says no, the rest is not sent and this throws SIGNED_OUT_MIDWAY.
 * Returns how many entries were added or changed.
 */
export async function syncAppleHealthMetrics(
  workspaceId: string,
  samples: readonly AppleHealthSample[],
  stillOk: () => Promise<boolean> = () => Promise.resolve(true),
): Promise<number> {
  return syncHealthMetrics(workspaceId, 'apple_health', samples, stillOk);
}

/**
 * Sends health-app samples from `source`. Apple Health keeps its own RPC (sync_apple_health_metrics), so the iPhone app
 * never depends on a newer database; Health Connect uses sync_health_metrics (migration 20261208600000).
 */
export async function syncHealthMetrics(
  workspaceId: string,
  source: DeviceMetricSource,
  samples: readonly AppleHealthSample[],
  stillOk: () => Promise<boolean> = () => Promise.resolve(true),
): Promise<number> {
  return sendBatches(appleHealthBatches(samples, new Date(), undefined, source), stillOk, async (batch) => {
    const { data, error } =
      source === 'apple_health'
        ? await supabase.rpc('sync_apple_health_metrics', { p_workspace_id: workspaceId, p_samples: batch })
        : await supabase.rpc('sync_health_metrics', { p_workspace_id: workspaceId, p_source: source, p_samples: batch });
    if (error) {
      warn(`${source} sync`, error);
      throw withCode(source === 'apple_health' ? APPLE_HEALTH_SYNC_FAILED : HEALTH_CONNECT_SYNC_FAILED, error);
    }
    return data;
  });
}

/**
 * Removes everything imported from Apple Health with this coach (for when the client turns the import off and
 * chooses to remove it, or a sample was deleted in Apple Health: pass its ids).
 */
export async function deleteMyAppleHealthMetrics(workspaceId: string, externalIds?: readonly string[]): Promise<void> {
  return deleteMyHealthMetrics(workspaceId, 'apple_health', externalIds);
}

/** The same for any health app: everything imported from `source` with this coach, or only these ids. */
export async function deleteMyHealthMetrics(workspaceId: string, source: DeviceMetricSource, externalIds?: readonly string[]): Promise<void> {
  // Ids go in the request address, so at most 100 per request.
  const groups = externalIds ? chunk(externalIds, DELETE_CHUNK) : [null];
  for (const ids of groups) {
    let q = supabase.from('body_metrics').delete().eq('workspace_id', workspaceId).eq('source', source);
    if (ids) q = q.in('external_id', ids);
    const { error } = await q;
    if (error) {
      warn(`${source} delete`, error);
      throw withCode(METRIC_DELETE_FAILED, error);
    }
  }
}
