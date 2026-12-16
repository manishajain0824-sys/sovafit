import { describe, expect, it } from 'vitest';
import { METRIC_CATALOGUE, customMetricDefinition, metricDefinition, type CustomMetricRecord, type MetricEntry, type MetricTileKey } from '@caltracker/shared';
import {
  METRIC_NAME_TAKEN,
  METRIC_NAME_TAKEN_BY_COACH,
  METRIC_OWNER_LINE,
  addMetricHint,
  clientCanDelete,
  clientEditKind,
  earlierEntries,
  lastValueLine,
  logChoices,
  metricChart,
  metricHistory,
  metricLoggable,
  metricRowsOf,
  metricNameTakenText,
  metricRows,
  metricSourceLabel,
  metricsTile,
  pendingLogStep,
  sparklinePoints,
} from './metrics-view';

const TODAY = '2026-11-19';
const e = (over: Partial<MetricEntry>): MetricEntry => ({
  origin: 'body_metrics', id: 'x', metricKey: 'weight_kg', value: 70, measuredOn: '2026-11-10', measuredAt: null,
  createdAt: '2026-11-10T09:00:00Z', source: 'manual', enteredBy: 'client', externalId: null, ...over,
});

describe('source labels', () => {
  it('names who or what each value came from', () => {
    expect(metricSourceLabel(e({}), 'Luca')).toBe('logged by you');
    expect(metricSourceLabel(e({ enteredBy: 'coach' }), 'Luca')).toBe('logged by Luca');
    expect(metricSourceLabel(e({ enteredBy: 'coach' }), null)).toBe('logged by your coach');
    expect(metricSourceLabel(e({ origin: 'body_measurements', source: 'inbody_scan', enteredBy: 'coach' }), 'Luca')).toBe('InBody scan');
    expect(metricSourceLabel(e({ source: 'apple_health', externalId: 'hk' }), 'Luca')).toBe('from Apple Health');
  });
});

describe('what the client may change', () => {
  it('their own entries, and their weigh-ins from before Metrics', () => {
    expect(clientEditKind(e({}))).toBe('metric');
    expect(clientEditKind(e({ origin: 'body_measurements' }))).toBe('weighin');
  });
  it('not the coach’s, scans or Apple Health', () => {
    expect(clientEditKind(e({ enteredBy: 'coach' }))).toBe(null);
    expect(clientEditKind(e({ origin: 'body_measurements', source: 'inbody_scan', enteredBy: 'coach' }))).toBe(null);
    expect(clientEditKind(e({ origin: 'body_measurements', enteredBy: 'coach' }))).toBe(null);
    expect(clientEditKind(e({ source: 'apple_health', externalId: 'hk' }))).toBe(null);
  });
});

const BICEPS_ID = '11111111-1111-4111-8111-111111111111';
const HIPS_ID = '22222222-2222-4222-8222-222222222222';
const custom = (over: Partial<CustomMetricRecord>): CustomMetricRecord => ({
  id: BICEPS_ID, name: 'Biceps', kind: 'length', unit_label: 'cm', min: 1, max: 300, decimals: 1, archived_at: null,
  client_id: null, created_by_role: 'coach', ...over,
});
const bicepsCoach = custom({});
const hipsOwn = custom({ id: HIPS_ID, name: 'Hips', client_id: 'me', created_by_role: 'client' });
const ce = (over: Partial<MetricEntry<MetricTileKey>>): MetricEntry<MetricTileKey> => ({ ...e({}), ...over });
const coachCustomValue = ce({ id: 'cc', metricKey: `custom:${BICEPS_ID}`, value: 35, enteredBy: 'coach' });
const ownCustomValue = ce({ id: 'oc', metricKey: `custom:${HIPS_ID}`, value: 97.028, measuredOn: TODAY });
const ownAppleHealth = e({ id: 'ah', source: 'apple_health', externalId: 'hk' });
const oldWeighIn = e({ id: 'w', origin: 'body_measurements' });

describe('custom metrics on the client app', () => {
  const entries = [e({ id: 'b', value: 70, measuredOn: TODAY }), coachCustomValue, ownCustomValue];
  it('metricRows adds custom tiles after the six, with chip and owner', () => {
    const rows = metricRows(entries, '3m', 'lb', TODAY, 'Cora', [customMetricDefinition(bicepsCoach), customMetricDefinition(hipsOwn)]);
    expect(rows.map((r) => r.key).slice(6)).toEqual([`custom:${bicepsCoach.id}`, `custom:${hipsOwn.id}`]);
    expect(rows[7]).toMatchObject({ label: 'Hips', value: '38.2', unit: 'in', chip: 'Added by you', owner: 'you', meta: 'Today · logged by you' });
    expect(rows[6]).toMatchObject({ label: 'Biceps', value: '13.8', unit: 'in', chip: null, owner: 'coach' });
    expect(rows[6].meta).toMatch(/logged by Cora$/);
    expect(rows[6].def.key).toBe(`custom:${BICEPS_ID}`);
    expect([METRIC_OWNER_LINE.you, METRIC_OWNER_LINE.coach]).toEqual(['Your own metric', 'From your coach']);
  });
  it('built-in rows have no chip or owner, and no customs means just the six', () => {
    const rows = metricRows(entries, '3m', 'kg', TODAY, null);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({ chip: null, owner: null });
    expect(rows[0].def.key).toBe('weight_kg');
  });
  it('a number metric shows its own unit label', () => {
    const reps = custom({ id: HIPS_ID, name: 'Push-ups', kind: 'number', unit_label: 'reps', decimals: 0, created_by_role: 'client', client_id: 'me' });
    const rows = metricRows([ce({ metricKey: `custom:${HIPS_ID}`, value: 42 })], '3m', 'lb', TODAY, null, [customMetricDefinition(reps)]);
    expect(rows[6]).toMatchObject({ value: '42', unit: 'reps' });
  });
  it('the client may edit only their own typed values', () => {
    expect(clientEditKind(coachCustomValue)).toBeNull();
    expect(clientEditKind(ownCustomValue)).toBe('metric');
    expect(clientEditKind(ownAppleHealth)).toBeNull();
    expect(clientEditKind(oldWeighIn)).toBe('weighin');
  });
  it('the client may delete their own values (Apple Health too) and old weigh-ins, not the coach’s', () => {
    expect(clientCanDelete(coachCustomValue)).toBe(false);
    expect(clientCanDelete(ownCustomValue)).toBe(true);
    expect(clientCanDelete(ownAppleHealth)).toBe(true);
    expect(clientCanDelete(oldWeighIn)).toBe(true);
    expect(clientCanDelete(e({ origin: 'body_measurements', source: 'inbody_scan', enteredBy: 'coach' }))).toBe(false);
    expect(clientCanDelete(e({ origin: 'body_measurements', enteredBy: 'coach' }))).toBe(false);
  });
  it('the log sheet picks from the six built-in metrics, then every shown custom tile', () => {
    const rows = metricRows(entries, '3m', 'lb', TODAY, 'Cora', [customMetricDefinition(bicepsCoach), customMetricDefinition(hipsOwn)]);
    expect(logChoices(rows).map((c) => c.label)).toEqual(['Weight', 'Body fat', 'Muscle mass', 'VO2 max', 'Waist', 'Resting heart rate', 'Biceps', 'Hips']);
    expect(logChoices(rows).at(-1)).toMatchObject({ key: `custom:${HIPS_ID}`, def: { label: 'Hips', kind: 'length' } });
  });
  it('the last value line and history work for a custom metric', () => {
    const hips = customMetricDefinition(hipsOwn);
    expect(lastValueLine(entries, hips, 'lb', TODAY, null)).toMatch(/^Last: 38\.2 in on .+ \(logged by you\)$/);
    expect(metricHistory(entries, hips.key).map((x) => x.id)).toEqual(['oc']);
  });
});

describe('rows', () => {
  const entries = [
    e({ id: 'a', value: 72, measuredOn: '2026-10-01' }),
    e({ id: 'b', value: 70, measuredOn: TODAY }),
    e({ id: 'c', metricKey: 'body_fat_pct', value: 24.1, measuredOn: '2026-11-12', origin: 'body_measurements', source: 'inbody_scan', enteredBy: 'coach' }),
    e({ id: 'd', metricKey: 'waist_cm', value: 78, measuredOn: '2026-11-12', enteredBy: 'coach' }),
  ];
  it('shows all six, with latest, unit, meta and change in the client’s units', () => {
    const rows = metricRows(entries, '3m', 'lb', TODAY, 'Luca');
    expect(rows.map((r) => r.key)).toEqual(['weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm']);
    expect(rows[0]).toMatchObject({ value: '154.3', unit: 'lb', meta: 'Today · logged by you', change: '−4.4 lb' });
    expect(rows[0].points).toHaveLength(2);
    expect(rows[1]).toMatchObject({ value: '24.1', unit: '%', change: null });
    expect(rows[1].meta).toMatch(/InBody scan$/);
    expect(rows[4]).toMatchObject({ value: '30.7', unit: 'in' });
    expect(rows[4].meta).toMatch(/logged by Luca$/);
    expect(rows[5]).toMatchObject({ value: '', unit: 'bpm', meta: 'Not logged yet', change: null, latest: null });
  });
  it('keeps the latest value when the range has none', () => {
    const rows = metricRows([e({ value: 70, measuredOn: '2025-01-01' })], '3m', 'kg', TODAY, null);
    expect(rows[0]).toMatchObject({ value: '70.0', unit: 'kg', change: null, points: [] });
  });
});

describe('history, last value and the Progress tile', () => {
  it('lists one metric newest first', () => {
    const h = metricHistory([e({ id: 'old', measuredOn: '2026-01-01' }), e({ id: 'new', measuredOn: '2026-11-01' }), e({ id: 'bf', metricKey: 'body_fat_pct' })], 'weight_kg');
    expect(h.map((x) => x.id)).toEqual(['new', 'old']);
  });
  it('says the last value and where it came from', () => {
    const line = lastValueLine([e({ value: 70.5, measuredOn: '2026-11-12', origin: 'body_measurements', source: 'inbody_scan', enteredBy: 'coach' })], 'weight_kg', 'kg', TODAY, 'Luca');
    expect(line).toMatch(/^Last: 70\.5 kg on .+ \(InBody scan\)$/);
    expect(lastValueLine([], 'vo2_max', 'kg', TODAY, null)).toBe(null);
  });
  it('the tile shows the latest weight and its 3-month change', () => {
    expect(metricsTile([], 'kg', TODAY)).toEqual({ value: 'Log a metric', sub: 'No weigh-ins yet' });
    expect(metricsTile([e({ value: 70, measuredOn: TODAY })], 'kg', TODAY)).toEqual({ value: '70.0 kg', sub: 'Weight · latest weigh-in' });
    expect(metricsTile([e({ id: 'a', value: 72, measuredOn: '2026-10-01' }), e({ id: 'b', value: 70, measuredOn: TODAY })], 'kg', TODAY)).toEqual({
      value: '70.0 kg',
      sub: 'Weight · −2.0 kg in 3 months',
    });
    expect(metricsTile([e({ value: 70, measuredOn: TODAY, source: 'apple_health' })], 'kg', TODAY).sub).toBe('Weight · latest weigh-in · from Apple Health');
  });
});

describe('sparkline', () => {
  it('scales points into the box, highest at the top', () => {
    expect(sparklinePoints([{ date: '2026-01-01', value: 10 }, { date: '2026-01-02', value: 20 }], 100, 20, 0)).toBe('0,20 100,0');
    expect(sparklinePoints([{ date: '2026-01-01', value: 5 }, { date: '2026-01-02', value: 5 }], 100, 20, 0)).toBe('0,10 100,10');
    expect(sparklinePoints([{ date: '2026-01-01', value: 5 }], 100, 20)).toBe('');
  });
});

describe('earlier entries', () => {
  it('leaves out the latest, which the row already shows', () => {
    const latest = e({ id: 'new', measuredOn: '2026-11-19', source: 'apple_health', externalId: 'hk' });
    const all = [latest, e({ id: 'old', measuredOn: '2026-11-01' }), e({ id: 'bf', metricKey: 'body_fat_pct' })];
    expect(earlierEntries(all, 'weight_kg', latest).map((x) => x.id)).toEqual(['old']);
    expect(earlierEntries([latest], 'weight_kg', latest)).toEqual([]);
  });
  it('keeps a scan value that shares its id with another metric', () => {
    const scanWeight = e({ id: 's', origin: 'body_measurements', source: 'inbody_scan', enteredBy: 'coach' });
    const scanFat = { ...scanWeight, metricKey: 'body_fat_pct' as const };
    expect(earlierEntries([scanWeight, scanFat], 'body_fat_pct', scanWeight)).toEqual([scanFat]);
  });
});

describe('add a metric', () => {
  it('says which unit a kind shows in, in the client’s units', () => {
    expect(addMetricHint('length', 'lb')).toBe('Shown in your units: inches.');
    expect(addMetricHint('length', 'kg')).toBe('Shown in your units: centimetres.');
    expect(addMetricHint('weight', 'lb')).toBe('Shown in your units: pounds.');
    expect(addMetricHint('weight', 'kg')).toBe('Shown in your units: kilograms.');
    expect(addMetricHint('percent', 'kg')).toBe('Shown as a percent.');
    expect(addMetricHint('number', 'kg')).toBe('A plain number, with a unit if you like.');
  });
});

describe('pendingLogStep (the log sheet for a metric just added)', () => {
  const waiting = { key: 'custom:m1' as MetricTileKey, reloadSeen: false };
  const loading = { ...waiting, reloadSeen: true };
  it('opens once the metric is on screen and the Add sheet has gone', () => {
    expect(pendingLogStep(waiting, { onScreen: true, sheetOpen: false, reloading: true })).toBe('open');
    expect(pendingLogStep(loading, { onScreen: true, sheetOpen: false, reloading: false })).toBe('open');
    expect(pendingLogStep(loading, { onScreen: true, sheetOpen: true, reloading: false })).toBe('wait');
  });
  it('waits for the reload to start, then to finish', () => {
    expect(pendingLogStep(waiting, { onScreen: false, sheetOpen: false, reloading: false })).toBe('wait');
    expect(pendingLogStep(waiting, { onScreen: false, sheetOpen: false, reloading: true })).toBe('reload-seen');
    expect(pendingLogStep(loading, { onScreen: false, sheetOpen: false, reloading: true })).toBe('wait');
  });
  it('drops it when the reload failed or finished without the new metric (no surprise sheet later)', () => {
    expect(pendingLogStep(loading, { onScreen: false, sheetOpen: false, reloading: false })).toBe('drop');
  });
});

describe('name clash words (Add a metric, Rename…)', () => {
  const cm = (over: Partial<CustomMetricRecord>): CustomMetricRecord => ({
    id: 'c1', name: 'Waist', kind: 'length', unit_label: 'cm', min: 0, max: 300, decimals: 1, archived_at: null,
    client_id: null, created_by_role: 'coach', ...over,
  });
  it('says the client already has it when one of their own live metrics has that name (any case)', () => {
    expect(metricNameTakenText(' waist ', [cm({ client_id: 'me', created_by_role: 'client' })])).toBe(METRIC_NAME_TAKEN);
  });
  it("says the coach tracks it for a coach metric (every client, this client, or hidden from the app)", () => {
    expect(metricNameTakenText('Waist', [cm({})])).toBe(METRIC_NAME_TAKEN_BY_COACH);
    expect(metricNameTakenText('Waist', [cm({ client_id: 'me' })])).toBe(METRIC_NAME_TAKEN_BY_COACH);
    // A metric the client cannot see (hidden or not read) is not in their list: still the coach's.
    expect(metricNameTakenText('Hip', [cm({})])).toBe(METRIC_NAME_TAKEN_BY_COACH);
    expect(METRIC_NAME_TAKEN_BY_COACH).toBe('Your coach already tracks a metric with that name. Try a different name.');
  });
  it("ignores the client's removed metrics and the one being renamed", () => {
    expect(metricNameTakenText('Waist', [cm({ created_by_role: 'client', archived_at: '2026-12-01T00:00:00Z' })])).toBe(METRIC_NAME_TAKEN_BY_COACH);
    expect(metricNameTakenText('Waist', [cm({ created_by_role: 'client' })], 'c1')).toBe(METRIC_NAME_TAKEN_BY_COACH);
  });
});

describe('metricChart', () => {
  const row = { label: 'Weight', def: metricDefinition('weight_kg'), points: [{ date: '2026-11-20', value: 80 }, { date: '2026-11-27', value: 79.5 }] };
  it('spans the whole range window, ending today, with texts in the client units', () => {
    const c = metricChart(row, '3m', 'kg', '2026-12-01')!;
    expect(c.xDomain[1] - c.points[1].x).toBe(4);
    expect(c.xDomain[1] - c.xDomain[0]).toBe(91);
    expect(c.points[0].label).toContain('80');
    expect(c.yLabel(79.5)).toContain('kg');
  });
  it('puts the values oldest first, so the chart starts on the newest', () => {
    const c = metricChart({ ...row, points: [...row.points].reverse() }, 'all', 'kg', '2026-12-01')!;
    expect(c.points.at(-1)!.label).toContain('79.5');
  });
  it('runs All from the first value to today, and needs two values', () => {
    const c = metricChart(row, 'all', 'kg', '2026-12-01')!;
    expect(c.xDomain[0]).toBe(c.points[0].x);
    expect(metricChart({ ...row, points: row.points.slice(0, 1) }, 'all', 'kg', '2026-12-01')).toBeNull();
  });
});

describe('daily Apple Health readings (owner, 8 Dec: Steps)', () => {
  const steps = (measuredOn: string, value: number) => e({ id: measuredOn, metricKey: 'steps_count', source: 'apple_health', externalId: `hk-${measuredOn}`, measuredOn, value });
  const entries = [steps('2026-11-17', 10078), steps('2026-11-18', 12597), steps(TODAY, 3088)];

  it("says today's total is so far, and compares the last complete day instead", () => {
    const [row] = metricRowsOf([METRIC_CATALOGUE.steps_count], entries, '3m', 'kg', TODAY, null);
    expect(row.value).toBe('3,088');
    expect(row.meta).toBe('Today so far · from Apple Health');
    expect(row.partialToday).toBe(true);
    expect(row.change).toBe('+2,519 steps');
  });

  it('draws steps as bars with short axis labels, and marks today as so far', () => {
    const [row] = metricRowsOf([METRIC_CATALOGUE.steps_count], entries, '3m', 'kg', TODAY, null);
    const c = metricChart(row, '3m', 'kg', TODAY)!;
    expect(c.variant).toBe('bars');
    expect(c.yTick(12597)).toBe('12.6k steps');
    expect(c.yLabel(12597)).toBe('12,597 steps');
    expect(c.points.at(-1)!.label).toMatch(/\(so far\): 3,088 steps$/);
    expect(c.points[0].label).not.toContain('so far');
    expect(metricChart({ label: 'Weight', def: metricDefinition('weight_kg'), points: row.points }, '3m', 'kg', TODAY)!.variant).toBe('line');
  });

  it('offers + Log only for metrics that can be typed in', () => {
    expect(metricLoggable(METRIC_CATALOGUE.steps_count)).toBe(false);
    expect(metricLoggable(METRIC_CATALOGUE.sleep_hours)).toBe(false);
    expect(metricLoggable(METRIC_CATALOGUE.weight_kg)).toBe(true);
  });
});
