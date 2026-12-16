import { METRIC_CATALOGUE, METRIC_KEYS, MANUAL_METRIC_KEYS, customMetricDefinition, customMetricKey, isMetricTileKey } from './catalogue';
import type { AnyMetricDefinition, CustomMetricRecord } from './catalogue';
import { clientCustomTiles, type MetricLayout } from './layout';
import { customMetricsForClient } from './scope';

/**
 * The client's own Metrics setup (client_metric_prefs, migration 20261205400000_client_metric_prefs.sql):
 *   order     the client's order of their Metrics rows and Log a metric chips; keys not listed follow in the usual order
 *   hidden    rows the client switched off (their entries stay)
 *   required  set by the coach: always shown, can't be hidden or deleted, can still be moved
 * No row means nothing required and the usual order (what every client saw before 5 Dec).
 */
export interface ClientMetricPrefs {
  order: readonly string[];
  hidden: readonly string[];
  required: readonly string[];
}

export interface ClientMetricItem {
  def: AnyMetricDefinition;
  shown: boolean;
  /** Required by the coach: shown, with a lock; can be moved only. */
  required: boolean;
  /** A metric the client made: they rename or delete it. */
  own: boolean;
}

const keyList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && isMetricTileKey(k)) : []);

/** A client_metric_prefs row ({tile_order, hidden, required}) or save_my_metric_prefs' answer ({order, hidden, required}); null when neither. */
export function toClientMetricPrefs(row: unknown): ClientMetricPrefs | null {
  if (typeof row !== 'object' || row === null) return null;
  const r = row as Record<string, unknown>;
  return { order: keyList(r.order ?? r.tile_order), hidden: keyList(r.hidden), required: keyList(r.required) };
}

/**
 * Every metric the client can have on their Metrics, in their order, with whether it shows: the six built-in ones, the
 * custom ones the coach's layout shows them and their own (clientCustomTiles), and any required coach metric the
 * layout leaves out. A required one always shows; a client's own metric is never required.
 */
export function clientMetricItems(
  layout: MetricLayout | null,
  customs: readonly CustomMetricRecord[],
  prefs: ClientMetricPrefs | null,
): ClientMetricItem[] {
  const defs: AnyMetricDefinition[] = [...METRIC_KEYS.map((k) => METRIC_CATALOGUE[k]), ...clientCustomTiles(layout, customs)];
  const required = new Set(prefs?.required ?? []);
  const have = new Set<string>(defs.map((d) => d.key));
  for (const c of customs) {
    const key = customMetricKey(c.id);
    if (c.archived_at === null && (c.created_by_role ?? 'coach') === 'coach' && required.has(key) && !have.has(key)) {
      defs.push(customMetricDefinition(c));
      have.add(key);
    }
  }
  const byKey = new Map(defs.map((d) => [d.key as string, d]));
  const ordered: AnyMetricDefinition[] = [];
  const seen = new Set<string>();
  for (const k of prefs?.order ?? []) {
    const def = byKey.get(k);
    if (def && !seen.has(k)) {
      seen.add(k);
      ordered.push(def);
    }
  }
  for (const d of defs) if (!seen.has(d.key)) ordered.push(d);
  const hidden = new Set(prefs?.hidden ?? []);
  return ordered.map((def) => {
    const own = !!def.custom && def.createdBy === 'client';
    const req = !own && required.has(def.key);
    return { def, own, required: req, shown: req || !hidden.has(def.key) };
  });
}

/** The metrics that show, in order (the Metrics rows and the Log a metric chips). */
export function shownClientMetrics(items: readonly ClientMetricItem[]): AnyMetricDefinition[] {
  return items.filter((i) => i.shown).map((i) => i.def);
}

/** What save_my_metric_prefs takes for these items: every key in order, and the ones switched off. */
export function clientPrefsOf(items: readonly ClientMetricItem[]): { order: string[]; hidden: string[] } {
  return { order: items.map((i) => i.def.key), hidden: items.filter((i) => !i.shown).map((i) => i.def.key) };
}

/** Moves one item up (-1) or down (1); at an end, or an unknown key, nothing changes. */
export function moveClientMetric(items: readonly ClientMetricItem[], key: string, by: -1 | 1): ClientMetricItem[] {
  const at = items.findIndex((i) => i.def.key === key);
  const to = at + by;
  if (at < 0 || to < 0 || to >= items.length) return [...items];
  const out = [...items];
  [out[at], out[to]] = [out[to]!, out[at]!];
  return out;
}

/** Drag to reorder (coach, 8 Dec): moves one item to index `to` (clamped to the list); unknown key: nothing changes. */
export function moveClientMetricTo(items: readonly ClientMetricItem[], key: string, to: number): ClientMetricItem[] {
  const at = items.findIndex((i) => i.def.key === key);
  if (at < 0) return [...items];
  const out = [...items];
  const [item] = out.splice(at, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, item!);
  return out;
}

/** Shows or hides one item; a required one always shows. */
export function setClientMetricShown(items: readonly ClientMetricItem[], key: string, shown: boolean): ClientMetricItem[] {
  return items.map((i) => (i.def.key === key && !i.required ? { ...i, shown } : i));
}

/** The items without one (a metric the client is deleting). */
export function withoutClientMetric(items: readonly ClientMetricItem[], key: string): ClientMetricItem[] {
  return items.filter((i) => i.def.key !== key);
}

/**
 * The metrics a coach can require for one client, in the coach's list order: the six built-in ones, then the coach's
 * active custom metrics for all clients or for this client. Never a metric the client made (theirs to delete).
 */
export function requirableMetrics(customs: readonly CustomMetricRecord[], clientId: string): AnyMetricDefinition[] {
  return [
    ...MANUAL_METRIC_KEYS.map((k) => METRIC_CATALOGUE[k]),
    ...customMetricsForClient(customs, clientId)
      .filter((c) => c.archived_at === null && (c.created_by_role ?? 'coach') === 'coach')
      .map(customMetricDefinition),
  ];
}

/** The required keys after switching one on or off, in the order of `list` (keys no longer in the list drop out). */
export function toggleRequired(required: readonly string[], key: string, on: boolean, list: readonly AnyMetricDefinition[]): string[] {
  const set = new Set(required);
  if (on) set.add(key);
  else set.delete(key);
  return list.map((d) => d.key as string).filter((k) => set.has(k));
}
