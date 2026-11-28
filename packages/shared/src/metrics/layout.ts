import { METRIC_CATALOGUE, METRIC_KEYS, customMetricDefinition } from './catalogue';
import type { AnyMetricDefinition, CustomMetricRecord } from './catalogue';

/**
 * Which Metrics tiles show, and in what order (metric_layouts, migration 20261128110000_metric_layouts.sql). The coach
 * saves a default for every client, and may give one client a layout of their own, which wins.
 *   order   tiles in the order shown
 *   hidden  tiles switched off
 * A built-in tile the layout doesn't mention shows (after the listed ones), so a layout saved before a metric existed
 * never hides it. A custom metric the layout doesn't mention stays hidden: the scan form's custom measures don't
 * suddenly appear on everyone's Metrics tab. Archived custom metrics and keys nobody knows are left out.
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
    tiles.push({ def, shown: !def.custom && !hidden.has(key) });
  }
  return { tiles, source };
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
