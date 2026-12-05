import { isCustomMetricKind, validateCustomMetric, validateCustomMetricName } from './catalogue';
import type { AnyMetricDefinition, CustomMetricInput, CustomMetricKind, CustomMetricRecord, MetricEnteredBy } from './catalogue';
import type { ErrorCode } from '../analytics/error-codes';

/**
 * Who a custom metric is for (custom_metrics.client_id, migration 20261203100000_custom_metric_scope.sql): every client
 * of the workspace (null), or one client. A client may make their own in the app; those are always theirs alone.
 */

/** The custom metrics on one client's Metrics: every all-client one, and the ones for this client. */
export function customMetricsForClient<T extends Pick<CustomMetricRecord, 'client_id'>>(customs: readonly T[], clientId: string): T[] {
  return customs.filter((c) => c.client_id == null || c.client_id === clientId);
}

/**
 * The small chip on a custom metric. The coach sees "Added by <Name>" on one the client made ("Added by client" without a name) and "<Name> only" on one
 * they made for this client ("This client only" without a name); the client sees "Added by you" on their own.
 * Anything else has no chip.
 */
export function metricScopeChip(def: AnyMetricDefinition, viewer: MetricEnteredBy, clientFirstName: string): string | null {
  if (!def.custom) return null;
  if (def.createdBy === 'client') return viewer === 'coach' ? `Added by ${clientFirstName.trim() || 'client'}` : 'Added by you';
  if (viewer === 'coach' && def.clientId) return `${clientFirstName.trim() || 'This client'} only`;
  return null;
}

/** True when the coach may widen this metric to all clients: one they made for one client, still in use. */
export function canShowForAllClients(c: CustomMetricRecord): boolean {
  return (c.created_by_role ?? 'coach') === 'coach' && !!c.client_id && c.archived_at === null;
}

/** The fixed range of a metric a client makes, in stored units (cm, kg, %, own label). */
export const CLIENT_METRIC_RANGES: Record<CustomMetricKind, { min: number; max: number }> = {
  length: { min: 1, max: 300 },
  weight: { min: 1, max: 500 },
  percent: { min: 0, max: 100 },
  number: { min: 0, max: 100000 },
};

/** A metric a client adds in the app: name and kind (and a number's unit), with its kind's range and 1 decimal unless chosen (0-2). */
export function validateClientMetric(input: {
  name: string;
  kind: CustomMetricKind;
  unitLabel?: string;
  decimals?: number;
}): { ok: true; value: CustomMetricInput } | { ok: false; code: ErrorCode } {
  const name = validateCustomMetricName(input.name);
  if (!name.ok) return name;
  if (!isCustomMetricKind(input.kind)) return { ok: false, code: 'measure_invalid' };
  const range = CLIENT_METRIC_RANGES[input.kind];
  return validateCustomMetric({ name: name.value, kind: input.kind, unitLabel: input.unitLabel ?? '', ...range, decimals: input.decimals ?? 1 }, 'kg');
}
