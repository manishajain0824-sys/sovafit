import { describe, expect, it } from 'vitest';
import { APPLE_HEALTH_ONLY_KEYS, MANUAL_METRIC_KEYS, METRIC_KEYS } from '../../src/metrics/catalogue';
import type { CustomMetricRecord } from '../../src/metrics/catalogue';
import { clientCustomTiles, metricLayoutOf, metricLayoutShowingForAll, moveMetricTile, resolveMetricLayout, setMetricTileShown, shownMetricTiles } from '../../src/metrics/layout';

const A = '0b7a3c4e-1f2d-4a5b-9c8d-7e6f5a4b3c2d';
const B = '1c8b4d5f-2a3e-4b6c-8d9e-8f7a6b5c4d3e';
const C = '2d9c5e6a-3b4f-4c7d-9eaf-9a8b7c6d5e4f';
const custom = (id: string, name: string, archived = false, scope: Partial<CustomMetricRecord> = {}): CustomMetricRecord => ({
  id, name, kind: 'number', unit_label: 'cm', min: 1, max: 100, decimals: 1, archived_at: archived ? '2026-11-01T00:00:00Z' : null, ...scope,
});
const customs = [custom(A, 'Hip'), custom(B, 'Neck'), custom(C, 'Calf', true)];
const keys = (tiles: { def: { key: string } }[]) => tiles.map((t) => t.def.key);

describe('resolveMetricLayout', () => {
  it('with no layout: the six standard tiles, then the custom ones hidden (archived left out)', () => {
    const r = resolveMetricLayout(null, null, customs);
    expect(r.source).toBe('standard');
    expect(keys(r.tiles)).toEqual([...METRIC_KEYS, `custom:${A}`, `custom:${B}`]);
    expect(keys(shownMetricTiles(r.tiles))).toEqual([...MANUAL_METRIC_KEYS]);
  });

  it('the coach default orders and hides; built-ins it does not mention still show, after', () => {
    const r = resolveMetricLayout({ order: [`custom:${A}`, 'body_fat_pct', 'weight_kg'], hidden: ['weight_kg'] }, null, customs);
    expect(r.source).toBe('default');
    expect(keys(r.tiles).slice(0, 3)).toEqual([`custom:${A}`, 'body_fat_pct', 'weight_kg']);
    expect(keys(shownMetricTiles(r.tiles))).toEqual([`custom:${A}`, 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm']);
    // Neck is not in the layout: it stays hidden, at the end.
    expect(r.tiles.at(-1)).toMatchObject({ def: { key: `custom:${B}` }, shown: false });
  });

  it('a client layout wins over the default', () => {
    const r = resolveMetricLayout({ order: ['waist_cm'], hidden: [] }, { order: [`custom:${B}`], hidden: ['vo2_max'] }, customs);
    expect(r.source).toBe('client');
    expect(keys(shownMetricTiles(r.tiles))[0]).toBe(`custom:${B}`);
    expect(keys(shownMetricTiles(r.tiles))).not.toContain('vo2_max');
  });

  it('ignores archived, unknown and repeated keys', () => {
    const r = resolveMetricLayout({ order: [`custom:${C}`, 'steps', 'waist_cm', 'waist_cm', `custom:${'9'.repeat(8)}-1111-4111-8111-111111111111`], hidden: [] }, null, customs);
    expect(keys(r.tiles)).toEqual(['waist_cm', 'weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'resting_hr_bpm', ...APPLE_HEALTH_ONLY_KEYS, `custom:${A}`, `custom:${B}`]);
  });

  it('keeps the Apple Health readings off until a layout lists them', () => {
    const r = resolveMetricLayout({ order: ['steps_count'], hidden: [] }, null, []);
    expect(keys(shownMetricTiles(r.tiles))).toEqual(['steps_count', ...MANUAL_METRIC_KEYS]);
  });
});

describe('editing a layout', () => {
  const start = resolveMetricLayout(null, null, customs).tiles;

  it('metricLayoutOf stores every tile in order and the hidden ones, so it resolves back the same', () => {
    const tiles = setMetricTileShown(setMetricTileShown(moveMetricTile(start, `custom:${A}`, 0), `custom:${A}`, true), 'smm_kg', false);
    const layout = metricLayoutOf(tiles);
    expect(layout.order[0]).toBe(`custom:${A}`);
    expect(layout.hidden).toEqual(['smm_kg', ...APPLE_HEALTH_ONLY_KEYS, `custom:${B}`]);
    expect(resolveMetricLayout(layout, null, customs).tiles).toEqual(tiles);
  });

  it('moveMetricTile clamps to the ends; setMetricTileShown changes one tile', () => {
    expect(keys(moveMetricTile(start, 'weight_kg', 99)).at(-1)).toBe('weight_kg');
    expect(keys(moveMetricTile(start, 'nope', 0))).toEqual(keys(start));
    const shown = setMetricTileShown(start, `custom:${B}`, true);
    expect(shown.find((t) => t.def.key === `custom:${B}`)?.shown).toBe(true);
    expect(start.find((t) => t.def.key === `custom:${B}`)?.shown).toBe(false);
  });
});

const D = '3eaf6f7b-4c5a-4d8e-8fb0-ab9c8d7e6f5a';
const E = '4fb07a8c-5d6b-4e9f-9ac1-bcad9e8f7a6b';
const F = '5ac18b9d-6e7c-4fa0-8bd2-cdbeaf9a8b7c';
const forClient = { client_id: 'client-1', created_by_role: 'coach' as const };
const byClient = { client_id: 'client-1', created_by_role: 'client' as const };

describe('one-client metrics', () => {
  const allClients = custom(A, 'Hip', false, { client_id: null, created_by_role: 'coach' });
  const oneClient = custom(D, 'Thigh', false, forClient);

  it('an unlisted one-client metric shows; an unlisted all-client one stays hidden', () => {
    const r = resolveMetricLayout(null, null, [allClients, oneClient]);
    expect(r.tiles.find((t) => t.def.key === `custom:${A}`)?.shown).toBe(false);
    expect(r.tiles.find((t) => t.def.key === `custom:${D}`)?.shown).toBe(true);
    expect(keys(shownMetricTiles(r.tiles))).toEqual([...MANUAL_METRIC_KEYS, `custom:${D}`]);
  });

  it('a hidden one-client metric stays hidden', () => {
    const r = resolveMetricLayout({ order: [], hidden: [`custom:${D}`] }, null, [oneClient]);
    expect(r.tiles.find((t) => t.def.key === `custom:${D}`)?.shown).toBe(false);
  });

  it('clientCustomTiles: layout order first, then client-made ones not listed, never archived', () => {
    const own = custom(E, 'Calf', false, byClient);
    const ownHidden = custom(F, 'Neck', false, byClient);
    const ownArchived = custom(C, 'Old', true, byClient);
    const list = [allClients, oneClient, own, ownHidden, ownArchived, custom(B, 'Wrist', false, { client_id: null, created_by_role: 'coach' })];
    const layout = { order: [`custom:${D}`, 'weight_kg', `custom:${A}`, `custom:${C}`], hidden: [`custom:${F}`] };
    expect(clientCustomTiles(layout, list).map((d) => d.key)).toEqual([`custom:${D}`, `custom:${A}`, `custom:${E}`, `custom:${F}`]);
    // With no layout: one-client and client-made ones show, all-client ones do not.
    expect(clientCustomTiles(null, list).map((d) => d.key)).toEqual([`custom:${D}`, `custom:${E}`, `custom:${F}`]);
  });
});

describe('metricLayoutShowingForAll (what show_custom_metric_for_all writes, kept in step on the coach site)', () => {
  const key = `custom:${A}`;
  it('the default layout, never saved: the six standard tiles, then the metric', () => {
    expect(metricLayoutShowingForAll(null, key, false, 'default')).toEqual({ order: [...MANUAL_METRIC_KEYS, key], hidden: [] });
  });
  it('a client with no layout of their own keeps none', () => {
    expect(metricLayoutShowingForAll(null, key, true, 'client')).toBeNull();
  });
  it('appends it when missing; a layout that already lists it is left alone', () => {
    expect(metricLayoutShowingForAll({ order: ['weight_kg'], hidden: [] }, key, false, 'default')).toEqual({ order: ['weight_kg', key], hidden: [] });
    const listed = { order: [key, 'weight_kg'], hidden: [] };
    expect(metricLayoutShowingForAll(listed, key, false, 'client')).toEqual(listed);
  });
  it('a layout that hides it keeps hiding it, unless the metric was just widened (unhide)', () => {
    const hiding = { order: ['weight_kg'], hidden: [key] };
    expect(metricLayoutShowingForAll(hiding, key, false, 'client')).toEqual(hiding);
    expect(metricLayoutShowingForAll(hiding, key, true, 'client')).toEqual({ order: ['weight_kg', key], hidden: [] });
    expect(metricLayoutShowingForAll({ order: [key], hidden: [key] }, key, true, 'default')).toEqual({ order: [key], hidden: [] });
  });
});
