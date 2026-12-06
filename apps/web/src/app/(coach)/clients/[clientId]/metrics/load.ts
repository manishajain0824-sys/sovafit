import type { SupabaseClient } from '@supabase/supabase-js';
import {
  METRIC_CATALOGUE,
  customMetricDefinition,
  isCustomMetricKind,
  isMetricKey,
  isMetricTileKey,
  readAllPages,
  toMetricTileEntries,
  type AnyMetricDefinition,
  type CustomMetricRecord,
  type Database,
  type MetricEntry,
  type MetricLayout,
  type MetricTileKey,
} from '@caltracker/shared';

// The Metrics tab's data: every value of one client from the metric_entries view, which puts the new Metrics entries
// together with InBody scan values and the client's weigh-ins from the older body tables. The view runs with the
// coach's own rights, so RLS limits it to this workspace. Cards, changes and trend lines are worked out from these
// rows with metricsSummary / metricSummary from @caltracker/shared. Read page by page (readAllPages): the server
// returns at most 1000 rows per request, and daily Apple Health values pass that within a couple of years.

export async function loadMetricEntries(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
  /** Only this metric's values (a metric's own page). */
  onlyMetric?: MetricTileKey,
): Promise<MetricEntry<MetricTileKey>[]> {
  const rows = await readAllPages(async (from, to) => {
    let query = supabase
      .from('metric_entries')
      .select('origin, id, metric_key, value, measured_on, measured_at, created_at, source, entered_by_role, external_id')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId);
    if (onlyMetric) query = query.eq('metric_key', onlyMetric);
    const { data, error } = await query
      // A stable order, so pages never skip or repeat a row (a scan's values share its id: metric_key tells them apart).
      .order('measured_on', { ascending: false })
      .order('created_at', { ascending: false })
      .order('origin')
      .order('id')
      .order('metric_key')
      .range(from, to);
    if (error) throw new Error(`Could not load metrics: ${error.message}`);
    return data;
  });
  return toMetricTileEntries(rows);
}

export type MetricLayouts = { defaultLayout: MetricLayout | null; clientLayout: MetricLayout | null };

/** The coach's default tile layout and this client's own one (each null when never saved). RLS: coaches only. */
export async function loadMetricLayouts(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string): Promise<MetricLayouts> {
  const { data, error } = await supabase
    .from('metric_layouts')
    .select('client_id, tile_order, hidden')
    .eq('workspace_id', workspaceId)
    .or(`client_id.is.null,client_id.eq.${clientId}`);
  if (error) throw new Error(`Could not load the Metrics layout: ${error.message}`);
  const of = (row: (typeof data)[number] | undefined): MetricLayout | null => (row ? { order: row.tile_order, hidden: row.hidden } : null);
  return {
    defaultLayout: of(data.find((r) => r.client_id === null)),
    clientLayout: of(data.find((r) => r.client_id === clientId)),
  };
}

/** A metric key from the address: decoded (custom:<uuid> may arrive as custom%3A…), or null when it can't be. */
export function metricKeyFromPath(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The custom metric columns the coach site reads (with its scope: one client or all, and who made it). */
const CUSTOM_COLUMNS = 'id, name, kind, unit_label, min, max, decimals, archived_at, client_id, created_by_role';

/** Only this client's own metrics and the all-client ones: a one-client metric never shows on another client. */
const forClient = (clientId: string) => {
  // Checked before it goes into a PostgREST filter (never a crafted `or`).
  if (!UUID.test(clientId)) throw new Error('Could not load metrics: not a client id');
  return `client_id.is.null,client_id.eq.${clientId}`;
};

type CustomRow = Omit<CustomMetricRecord, 'kind' | 'created_by_role'> & { kind: string; created_by_role: string };

function toRecord(row: CustomRow): CustomMetricRecord {
  return {
    ...row,
    kind: isCustomMetricKind(row.kind) ? row.kind : 'number',
    min: Number(row.min),
    max: Number(row.max),
    created_by_role: row.created_by_role === 'client' ? 'client' : 'coach',
  };
}

/** This client's custom metrics and the all-client ones (archived too: the scan form keeps their old values), oldest first. */
export async function loadCustomMetrics(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string): Promise<CustomMetricRecord[]> {
  const scope = forClient(clientId);
  const { data, error } = await supabase
    .from('custom_metrics')
    .select(CUSTOM_COLUMNS)
    .eq('workspace_id', workspaceId)
    .or(scope)
    .order('created_at');
  if (error) throw new Error(`Could not load custom measures: ${error.message}`);
  return data.map(toRecord);
}

/**
 * A metric's definition from its address: a built-in one, or a custom one of this workspace for this client or for all
 * (archived ones too, so their history stays reachable). Null for anything else, another client's metric included.
 */
export async function loadMetricDefinition(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  key: string,
  clientId: string,
): Promise<AnyMetricDefinition | null> {
  if (isMetricKey(key)) return METRIC_CATALOGUE[key];
  if (!isMetricTileKey(key)) return null;
  const scope = forClient(clientId);
  const { data, error } = await supabase
    .from('custom_metrics')
    .select(CUSTOM_COLUMNS)
    .eq('workspace_id', workspaceId)
    .eq('id', key.slice('custom:'.length))
    .or(scope)
    .maybeSingle();
  if (error) throw new Error(`Could not load the metric: ${error.message}`);
  return data ? customMetricDefinition(toRecord(data)) : null;
}

/** The metrics the coach requires for this client (client_metric_prefs.required); none when no row. RLS: coaches of the workspace. */
export async function loadRequiredMetrics(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('client_metric_prefs')
    .select('required')
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the required metrics: ${error.message}`);
  return data?.required ?? [];
}
