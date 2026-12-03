import { describe, expect, it } from 'vitest';
import { customMetricDefinition } from '../../src/metrics/catalogue';
import type { CustomMetricRecord } from '../../src/metrics/catalogue';
import {
  CLIENT_METRIC_RANGES,
  canShowForAllClients,
  customMetricsForClient,
  metricScopeChip,
  validateClientMetric,
} from '../../src/metrics/scope';

const rec = (id: string, over: Partial<CustomMetricRecord> = {}): CustomMetricRecord => ({
  id, name: id, kind: 'length', unit_label: 'cm', min: 1, max: 300, decimals: 1, archived_at: null, ...over,
});
const all = rec('all', { client_id: null, created_by_role: 'coach' });
const forA1 = rec('forA1', { client_id: 'a1', created_by_role: 'coach' });
const forA2 = rec('forA2', { client_id: 'a2', created_by_role: 'coach' });
const forA1Coach = forA1;
const forA1Own = rec('forA1Own', { client_id: 'a1', created_by_role: 'client' });
const archivedA1Coach = rec('archived', { client_id: 'a1', created_by_role: 'coach', archived_at: '2026-11-01T00:00:00Z' });
const legacy = rec('legacy'); // read with an older select: no client_id / created_by_role
const def = customMetricDefinition;

describe('customMetricsForClient', () => {
  it("keeps all-client and this client's metrics only", () => {
    expect(customMetricsForClient([all, forA1, forA2], 'a1').map((c) => c.id)).toEqual([all.id, forA1.id]);
  });
  it('treats a row without client_id as an all-client metric', () => {
    expect(customMetricsForClient([legacy, forA2], 'a1').map((c) => c.id)).toEqual([legacy.id]);
  });
});

describe('metricScopeChip', () => {
  it('coach: "<Name> only" for a one-client metric, "Added by client" for a client-made one; client: "Added by you"', () => {
    expect(metricScopeChip(def(forA1Coach), 'coach', 'Maya')).toBe('Maya only');
    expect(metricScopeChip(def(forA1Own), 'coach', 'Maya')).toBe('Added by client');
    expect(metricScopeChip(def(forA1Own), 'client', 'Maya')).toBe('Added by you');
    expect(metricScopeChip(def(forA1Coach), 'client', 'Maya')).toBeNull();
    expect(metricScopeChip(def(all), 'coach', 'Maya')).toBeNull();
    expect(metricScopeChip(def(all), 'client', 'Maya')).toBeNull();
    expect(metricScopeChip(def(legacy), 'coach', 'Maya')).toBeNull();
  });
  it('trims the name and says "This client only" when it is blank', () => {
    expect(metricScopeChip(def(forA1Coach), 'coach', '  Maya ')).toBe('Maya only');
    expect(metricScopeChip(def(forA1Coach), 'coach', '')).toBe('This client only');
    expect(metricScopeChip(def(forA1Coach), 'coach', '   ')).toBe('This client only');
  });
});

describe('canShowForAllClients', () => {
  it('only for an active coach-made one-client metric', () => {
    expect([forA1Coach, forA1Own, all, archivedA1Coach].map(canShowForAllClients)).toEqual([true, false, false, false]);
  });
});

describe('validateClientMetric', () => {
  it("fills the kind's range and 1 decimal", () => {
    expect(validateClientMetric({ name: ' Hips ', kind: 'length' })).toEqual({
      ok: true, value: { name: 'Hips', kind: 'length', unitLabel: 'cm', min: 1, max: 300, decimals: 1 },
    });
    expect(validateClientMetric({ name: 'Arm', kind: 'weight' })).toEqual({
      ok: true, value: { name: 'Arm', kind: 'weight', unitLabel: 'kg', min: 1, max: 500, decimals: 1 },
    });
    expect(validateClientMetric({ name: 'Grip', kind: 'percent' })).toEqual({
      ok: true, value: { name: 'Grip', kind: 'percent', unitLabel: '%', min: 0, max: 100, decimals: 1 },
    });
    expect(validateClientMetric({ name: 'Reps', kind: 'number', unitLabel: ' reps ' })).toEqual({
      ok: true, value: { name: 'Reps', kind: 'number', unitLabel: 'reps', min: 0, max: 100000, decimals: 1 },
    });
    expect(validateClientMetric({ name: 'Steps', kind: 'number' })).toMatchObject({ ok: true, value: { unitLabel: '' } });
  });
  it('rejects a long unit, an empty name and an unknown kind', () => {
    expect(validateClientMetric({ name: 'Reps', kind: 'number', unitLabel: 'way too long unit' })).toEqual({ ok: false, code: 'measure_unit_too_long' });
    expect(validateClientMetric({ name: '', kind: 'weight' })).toEqual({ ok: false, code: 'measure_name_invalid' });
    expect(validateClientMetric({ name: 'X', kind: 'steps' as never })).toEqual({ ok: false, code: 'measure_invalid' });
  });
  it('ranges match the spec', () => {
    expect(CLIENT_METRIC_RANGES).toEqual({
      length: { min: 1, max: 300 }, weight: { min: 1, max: 500 }, percent: { min: 0, max: 100 }, number: { min: 0, max: 100000 },
    });
  });
});
