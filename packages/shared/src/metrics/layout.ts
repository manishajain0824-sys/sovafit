import { METRIC_CATALOGUE, METRIC_KEYS, MANUAL_METRIC_KEYS, customMetricDefinition, isAppleHealthOnlyKey } from './catalogue';
import type { AnyMetricDefinition, CustomMetricRecord } from './catalogue';

/**
 * Which Metrics tiles show, and in what order (metric_layouts, migration 20261128110000_metric_layouts.sql). The coach
 * saves a default for every client, and may give one client a layout of their own, which wins.
 *   order   tiles in the order shown
 *   hidden  tiles switched off
 * A built-in tile the layout doesn't mention shows (after the listed ones), so a layout saved before a metric existed
 * never hides it. An all-client custom metric the layout doesn't mention stays hidden: the scan form's custom measures
 * don't suddenly appear on everyone's Metrics tab. A one-client metric (made for, or by, that client) the layout doesn't
 * mention shows, unless hidden. Archived custom metrics and keys nobody knows are left out.
 */
export interface MetricLayout {
  order: readonly string[];
  hidden: readonly string[];
}

export interface MetricTile {
  def: AnyMetricDefinition;
  shown: boolean;
}

/** Where the tiles came from: the client's own layout, the coach's default, or neither (the standard six). */
export type MetricLayoutSource = 'client' | 'default' | 'standard';

export function resolveMetricLayout(
  defaultLayout: MetricLayout | null,
  clientLayout: MetricLayout | null,
  customs: readonly CustomMetricRecord[],
): { tiles: MetricTile[]; source: MetricLayoutSource } {
  const layout = clientLayout ?? defaultLayout;
  const source: MetricLayoutSource = clientLayout ? 'client' : defaultLayout ? 'default' : 'standard';
  const all = new Map<string, AnyMetricDefinition>();
  for (const k of METRIC_KEYS) all.set(k, METRIC_CATALOGUE[k]);
  for (const c of customs) if (c.archived_at === null) all.set(`custom:${c.id}`, customMetricDefinition(c));

  const hidden = new Set(layout?.hidden ?? []);
  const listed = new Set<string>();
  const tiles: MetricTile[] = [];
  for (const key of layout?.order ?? []) {
    const def = all.get(key);
    if (!def || listed.has(key)) continue;
    listed.add(key);
    tiles.push({ def, shown: !hidden.has(key) });
  }
  for (const [key, def] of all) {
    if (listed.has(key)) continue;
    // Apple Health readings stay off the coach's tiles until a layout lists them (they need the client's import).
    tiles.push({ def, shown: (!def.custom || !!def.clientId) && !isAppleHealthOnlyKey(key) && !hidden.has(key) });
  }
  return { tiles, source };
}

/**
 * The custom tiles the client's app shows, in order: the shown ones in the layout's order (pass the client's own layout,
 * else the coach's default), then every metric the client made that is not already there. A client-made metric always
 * shows in the app, even when the coach hid it on their side. Archived ones never show.
 */
export function clientCustomTiles(layout: MetricLayout | null, customs: readonly CustomMetricRecord[]): AnyMetricDefinition[] {
  const out = resolveMetricLayout(layout, null, customs).tiles.filter((t) => t.shown && t.def.custom).map((t) => t.def);
  const have = new Set(out.map((d) => d.key));
  for (const c of customs) {
    if (c.archived_at !== null || c.created_by_role !== 'client') continue;
    const def = customMetricDefinition(c);
    if (!have.has(def.key)) out.push(def);
  }
  return out;
}

/** The tiles that show, in order. */
export function shownMetricTiles(tiles: readonly MetricTile[]): MetricTile[] {
  return tiles.filter((t) => t.shown);
}

/** The layout to save for these tiles: every tile in order, and the ones switched off. */
export function metricLayoutOf(tiles: readonly MetricTile[]): { order: string[]; hidden: string[] } {
  return { order: tiles.map((t) => t.def.key), hidden: tiles.filter((t) => !t.shown).map((t) => t.def.key) };
}

/** Moves one tile to place `to` (0 = first; clamped to the ends). An unknown key changes nothing. */
export function moveMetricTile(tiles: readonly MetricTile[], key: string, to: number): MetricTile[] {
  const tile = tiles.find((t) => t.def.key === key);
  if (!tile) return [...tiles];
  const out = tiles.filter((t) => t !== tile);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, tile);
  return out;
}

/** Switches one tile on or off. */
export function setMetricTileShown(tiles: readonly MetricTile[], key: string, shown: boolean): MetricTile[] {
  return tiles.map((t) => (t.def.key === key ? { ...t, shown } : t));
}

/**
 * A layout after show_custom_metric_for_all (migration 20261203100200_metric_layouts_for_all.sql), so the coach site's
 * copy matches the saved one without a reload. The default layout, never saved, starts as the six standard tiles; a
 * client without a layout of their own keeps none. The metric is added last when the layout doesn't list it; a layout
 * that hides it keeps hiding it, unless `unhide` (a one-client metric just shown for all clients).
 */
export function metricLayoutShowingForAll(
  layout: MetricLayout | null,
  key: string,
  unhide: boolean,
  which: 'default' | 'client',
): MetricLayout | null {
  const base = layout ?? (which === 'default' ? { order: [...MANUAL_METRIC_KEYS], hidden: [] } : null);
  if (!base) return null;
  const hidden = base.hidden.includes(key);
  if (hidden && !unhide) return layout ?? base;
  const order = base.order.includes(key) ? [...base.order] : [...base.order, key];
  return { order, hidden: base.hidden.filter((k) => k !== key) };
}
