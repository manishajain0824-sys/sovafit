import { describe, expect, it } from 'vitest';
import { METRIC_KEYS } from '../../src/metrics/catalogue';
import type { CustomMetricRecord } from '../../src/metrics/catalogue';
import { metricLayoutOf, moveMetricTile, resolveMetricLayout, setMetricTileShown, shownMetricTiles } from '../../src/metrics/layout';

const A = '0b7a3c4e-1f2d-4a5b-9c8d-7e6f5a4b3c2d';
const B = '1c8b4d5f-2a3e-4b6c-8d9e-8f7a6b5c4d3e';
const C = '2d9c5e6a-3b4f-4c7d-9eaf-9a8b7c6d5e4f';
const custom = (id: string, name: string, archived = false): CustomMetricRecord => ({
  id, name, kind: 'number', unit_label: 'cm', min: 1, max: 100, decimals: 1, archived_at: archived ? '2026-11-01T00:00:00Z' : null,
});
const customs = [custom(A, 'Hip'), custom(B, 'Neck'), custom(C, 'Calf', true)];
const keys = (tiles: { def: { key: string } }[]) => tiles.map((t) => t.def.key);

describe('resolveMetricLayout', () => {
  it('with no layout: the six standard tiles, then the custom ones hidden (archived left out)', () => {
    const r = resolveMetricLayout(null, null, customs);
    expect(r.source).toBe('standard');
    expect(keys(r.tiles)).toEqual([...METRIC_KEYS, `custom:${A}`, `custom:${B}`]);
    expect(keys(shownMetricTiles(r.tiles))).toEqual([...METRIC_KEYS]);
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
    expect(keys(r.tiles)).toEqual(['waist_cm', 'weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'resting_hr_bpm', `custom:${A}`, `custom:${B}`]);
  });
});

describe('editing a layout', () => {
  const start = resolveMetricLayout(null, null, customs).tiles;

  it('metricLayoutOf stores every tile in order and the hidden ones, so it resolves back the same', () => {
    const tiles = setMetricTileShown(setMetricTileShown(moveMetricTile(start, `custom:${A}`, 0), `custom:${A}`, true), 'smm_kg', false);
    const layout = metricLayoutOf(tiles);
    expect(layout.order[0]).toBe(`custom:${A}`);
    expect(layout.hidden).toEqual(['smm_kg', `custom:${B}`]);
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
