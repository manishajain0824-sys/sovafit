import { describe, expect, it } from 'vitest';
import { APPLE_HEALTH_METRICS, addRead, connectWith, defaultAppleHealthState, metricsToRead, sleepNightSamples } from './apple-health-logic';
import {
  HEALTH_CONNECT_METRICS,
  HEALTH_CONNECT_TYPES,
  changesRead,
  dailyAverages,
  grantedMetrics,
  healthConnectPermissions,
  healthConnectStatusOf,
  onlyHealthConnectTypes,
  recordSample,
  recordSamples,
  recordValue,
  sleepSpans,
  stepBuckets,
  tokenAnchor,
  tokenOf,
  type ChangesPage,
} from './health-connect-logic';
import { appleHealthBatches } from './metrics-logic';

const TZ = 'Europe/London';

describe('Health Connect types', () => {
  it('reads the same readings as Apple Health, except waist (Health Connect has no waist type)', () => {
    expect(HEALTH_CONNECT_METRICS).toEqual(APPLE_HEALTH_METRICS.filter((m) => m !== 'waist_cm'));
    expect(HEALTH_CONNECT_METRICS).toHaveLength(9);
    expect(HEALTH_CONNECT_TYPES.waist_cm).toBeUndefined();
  });

  it('asks only to read (never write), one permission per type, plus history for the year-back first import', () => {
    const perms = healthConnectPermissions(HEALTH_CONNECT_METRICS);
    expect(perms.every((p) => p.accessType === 'read')).toBe(true);
    expect(perms.map((p) => p.recordType)).toEqual([
      'Weight', 'BodyFat', 'Vo2Max', 'RestingHeartRate', 'Steps', 'SleepSession', 'RespiratoryRate', 'LeanBodyMass',
      'HeartRateVariabilityRmssd', 'ReadHealthDataHistory',
    ]);
    expect(healthConnectPermissions(['waist_cm'])).toEqual([]);
    expect(healthConnectPermissions(['weight_kg']).map((p) => p.recordType)).toEqual(['Weight', 'ReadHealthDataHistory']);
  });

  it('tells which asked metrics were allowed', () => {
    const granted = [{ accessType: 'read', recordType: 'Weight' }, { accessType: 'write', recordType: 'Steps' }];
    expect(grantedMetrics(['weight_kg', 'steps_count'], granted)).toEqual(['weight_kg']);
    expect(grantedMetrics(['steps_count'], [])).toEqual([]);
  });

  it('turns waist off so it is never asked about or read on Android', () => {
    const types = onlyHealthConnectTypes(defaultAppleHealthState().types);
    expect(types.waist_cm).toBe(false);
    expect(HEALTH_CONNECT_METRICS.every((m) => types[m])).toBe(true);
  });

  it('connecting asks Health Connect only for the switched-on metrics it has', async () => {
    let asked: string[] = [];
    const state = await connectWith(defaultAppleHealthState(), onlyHealthConnectTypes(defaultAppleHealthState().types), (m) => {
      asked = m;
      return Promise.resolve(true);
    });
    expect(asked).not.toContain('waist_cm');
    expect(metricsToRead(state)).toEqual(HEALTH_CONNECT_METRICS);
  });

  it('maps the SDK status to what the screen shows', () => {
    expect(healthConnectStatusOf(3)).toBe('ready');
    expect(healthConnectStatusOf(2)).toBe('install');
    expect(healthConnectStatusOf(1)).toBe('unavailable');
    expect(healthConnectStatusOf(null)).toBe('unavailable');
  });
});

describe('unit conversion', () => {
  it('gives stored units: kg, percent 0–100, mL/kg/min, bpm, breaths/min, ms', () => {
    expect(recordValue('weight_kg', { weight: { inKilograms: 72.4 } })).toBe(72.4);
    expect(recordValue('lean_mass_kg', { mass: { inKilograms: 55.1 } })).toBe(55.1);
    expect(recordValue('body_fat_pct', { percentage: 22.5 })).toBe(22.5); // not a fraction (HealthKit's 0.225)
    expect(recordValue('vo2_max', { vo2MillilitersPerMinuteKilogram: 44 })).toBe(44);
    expect(recordValue('resting_hr_bpm', { beatsPerMinute: 58 })).toBe(58);
    expect(recordValue('resp_rate_bpm', { rate: 14.5 })).toBe(14.5);
    expect(recordValue('hrv_ms', { heartRateVariabilityMillis: 41 })).toBe(41);
    expect(recordValue('weight_kg', { weight: { inKilograms: NaN } })).toBeNull();
    expect(recordValue('weight_kg', {})).toBeNull();
  });

  it('a record becomes a sample keyed by its Health Connect id, which the database dedupes on', () => {
    expect(recordSample('weight_kg', { time: '2026-12-01T07:00:00Z', weight: { inKilograms: 72 }, metadata: { id: 'rec-1' } })).toEqual({
      uuid: 'rec-1',
      quantity: 72,
      startDate: '2026-12-01T07:00:00Z',
    });
    expect(recordSample('weight_kg', { time: '2026-12-01T07:00:00Z', weight: { inKilograms: 72 } })).toBeNull();
    expect(recordSample('weight_kg', { time: 'nope', weight: { inKilograms: 72 }, metadata: { id: 'x' } })).toBeNull();
  });

  it('skips records of other types in a mixed list', () => {
    const out = recordSamples('weight_kg', [
      { recordType: 'Weight', time: '2026-12-01T07:00:00Z', weight: { inKilograms: 72 }, metadata: { id: 'a' } },
      { recordType: 'BodyFat', time: '2026-12-01T07:00:00Z', percentage: 20, metadata: { id: 'b' } },
    ]);
    expect(out.map((s) => s.uuid)).toEqual(['a']);
  });

  it('readings pass the batches for the health_connect source (and waist would not)', () => {
    let state = { ...defaultAppleHealthState(), enabled: true };
    state = addRead(state, { metric: 'weight_kg', samples: [{ uuid: 'rec-1', quantity: 72, startDate: '2026-12-01T07:00:00Z' }], deleted: [], newAnchor: 'hc1:t' }, TZ);
    const now = new Date('2026-12-08T12:00:00Z');
    expect(appleHealthBatches(state.pending, now, undefined, 'health_connect').flat()).toHaveLength(1);
    const waist = [{ externalId: 'w', metricKey: 'waist_cm' as const, value: 80, measuredOn: '2026-12-01', measuredAt: null }];
    expect(appleHealthBatches(waist, now, undefined, 'health_connect').flat()).toHaveLength(0);
    expect(appleHealthBatches(waist, now).flat()).toHaveLength(1); // Apple Health unchanged
  });
});

describe('daily readings', () => {
  it('averages a day on the phone calendar with the same daily id as iPhone', () => {
    const out = dailyAverages(
      'hrv_ms',
      [
        { time: '2026-12-01T06:00:00Z', heartRateVariabilityMillis: 40 },
        { time: '2026-12-01T22:00:00Z', heartRateVariabilityMillis: 50 },
        { time: '2026-12-02T06:00:00Z', heartRateVariabilityMillis: 30 },
        { time: '2026-12-02T07:00:00Z' },
      ],
      TZ,
    );
    expect(out.map((s) => [s.uuid, s.quantity])).toEqual([
      ['daily:hrv_ms:2026-12-01', 45],
      ['daily:hrv_ms:2026-12-02', 30],
    ]);
  });

  it('reads daily step totals from the per-day aggregate (local date-time, no zone)', () => {
    const buckets = stepBuckets([
      { startTime: '2026-12-07T00:00', result: { COUNT_TOTAL: 8123 } },
      { startTime: '2026-12-08T00:00', result: { COUNT_TOTAL: 0 } },
      { startTime: 'bad', result: { COUNT_TOTAL: 5 } },
    ]);
    expect(buckets).toHaveLength(2);
    expect(buckets[0].start.getFullYear()).toBe(2026);
    expect(buckets[0].start.getMonth()).toBe(11);
    expect(buckets[0].start.getDate()).toBe(7);
    expect(buckets[0].value).toBe(8123);
  });

  it('sleep counts only asleep stages; a session without stages counts whole', () => {
    const spans = sleepSpans([
      {
        startTime: '2026-12-01T22:00:00Z',
        endTime: '2026-12-02T06:00:00Z',
        stages: [
          { startTime: '2026-12-01T22:00:00Z', endTime: '2026-12-01T23:00:00Z', stage: 4 }, // light
          { startTime: '2026-12-01T23:00:00Z', endTime: '2026-12-01T23:30:00Z', stage: 1 }, // awake
          { startTime: '2026-12-01T23:30:00Z', endTime: '2026-12-02T03:30:00Z', stage: 5 }, // deep
          { startTime: '2026-12-02T03:30:00Z', endTime: '2026-12-02T04:00:00Z', stage: 3 }, // out of bed
        ],
      },
      { startTime: '2026-12-02T22:00:00Z', endTime: '2026-12-03T05:00:00Z', stages: [] },
    ]);
    const nights = sleepNightSamples(spans, TZ);
    expect(nights.map((n) => [n.uuid, n.quantity])).toEqual([
      ['daily:sleep_hours:2026-12-02', 5],
      ['daily:sleep_hours:2026-12-03', 7],
    ]);
  });
});

describe('changes token', () => {
  const page = (p: Partial<ChangesPage>): ChangesPage => ({
    upsertionChanges: [],
    deletionChanges: [],
    nextChangesToken: 't2',
    changesTokenExpired: false,
    hasMore: false,
    ...p,
  });

  it('saves the token with a prefix and reads it back', () => {
    expect(tokenOf(tokenAnchor('abc'))).toBe('abc');
    expect(tokenOf(undefined)).toBeNull();
    expect(tokenOf('2026-12-01T00:00:00.000Z')).toBeNull();
    expect(tokenOf('hc1:')).toBeNull();
  });

  it('turns changes pages into one read: upserts, deletions, the last token', () => {
    const read = changesRead('weight_kg', [
      page({
        upsertionChanges: [{ record: { recordType: 'Weight', time: '2026-12-01T07:00:00Z', weight: { inKilograms: 71 }, metadata: { id: 'r1' } } }],
        deletionChanges: [{ recordId: 'r0' }],
        nextChangesToken: 't2',
        hasMore: true,
      }),
      page({ upsertionChanges: [{ record: { recordType: 'Weight', time: '2026-12-02T07:00:00Z', weight: { inKilograms: 70.5 }, metadata: { id: 'r2' } } }], nextChangesToken: 't3' }),
    ]);
    expect(read).toEqual({
      metric: 'weight_kg',
      samples: [
        { uuid: 'r1', quantity: 71, startDate: '2026-12-01T07:00:00Z' },
        { uuid: 'r2', quantity: 70.5, startDate: '2026-12-02T07:00:00Z' },
      ],
      deleted: ['r0'],
      newAnchor: 'hc1:t3',
    });
  });

  it('an expired token means a fresh read (null)', () => {
    expect(changesRead('weight_kg', [page({ changesTokenExpired: true })])).toBeNull();
    expect(changesRead('weight_kg', [])).toBeNull();
  });

  it('a deletion drops the waiting copy and is queued for removal (shared with Apple Health)', () => {
    let state = { ...defaultAppleHealthState(), enabled: true };
    state = addRead(state, { metric: 'weight_kg', samples: [{ uuid: 'r1', quantity: 71, startDate: '2026-12-01T07:00:00Z' }], deleted: [], newAnchor: 'hc1:a' }, TZ);
    state = addRead(state, { metric: 'weight_kg', samples: [], deleted: ['r1'], newAnchor: 'hc1:b' }, TZ);
    expect(state.pending).toEqual([]);
    expect(state.pendingDeletes).toEqual(['r1']);
    expect(state.anchors.weight_kg).toBe('hc1:b');
  });
});
