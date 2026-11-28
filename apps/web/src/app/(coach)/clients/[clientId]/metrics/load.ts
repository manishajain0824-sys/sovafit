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

/**
 * A metric's definition from its address: a built-in one, or one of this workspace's own metrics (archived ones too,
 * so their history stays reachable). Null for anything else.
 */
export async function loadMetricDefinition(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  key: string,
): Promise<AnyMetricDefinition | null> {
  if (isMetricKey(key)) return METRIC_CATALOGUE[key];
  if (!isMetricTileKey(key)) return null;
  const { data, error } = await supabase
    .from('custom_metrics')
    .select('id, name, kind, unit_label, min, max, decimals, archived_at')
    .eq('workspace_id', workspaceId)
    .eq('id', key.slice('custom:'.length))
    .maybeSingle();
  if (error) throw new Error(`Could not load the metric: ${error.message}`);
  return data
    ? customMetricDefinition({ ...data, kind: isCustomMetricKind(data.kind) ? data.kind : 'number', min: Number(data.min), max: Number(data.max) })
    : null;
}
