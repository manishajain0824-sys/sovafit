// Health Connect import (Android), the parts that need no phone: which Health Connect record type feeds which metric,
// the permissions asked for, and how Health Connect records turn into the same readings Apple Health gives (stored
// units, one id per record, one reading per day for the daily metrics). Pure, so it is unit tested. The Health Connect
// calls are in health-connect.ts; the sync run (shared with Apple Health) is in apple-health-sync.ts.
import { localDateOf } from '@caltracker/shared';
import {
  APPLE_HEALTH_METRICS,
  dailySamples,
  type AppleHealthMetric,
  type DailyBucket,
  type DailyKind,
  type HealthQuantitySample,
  type HealthRead,
  type SleepSample,
} from './apple-health-logic';

export type HealthConnectRecordType =
  | 'Weight'
  | 'BodyFat'
  | 'Vo2Max'
  | 'RestingHeartRate'
  | 'Steps'
  | 'SleepSession'
  | 'RespiratoryRate'
  | 'LeanBodyMass'
  | 'HeartRateVariabilityRmssd';

/**
 * The Health Connect record type for each metric and how it is read (as HEALTH_TYPES does for Apple Health). Health
 * Connect has no waist circumference, so waist stays typed in on Android. HRV is RMSSD here (Apple Health gives SDNN):
 * both are milliseconds, from different methods.
 */
export const HEALTH_CONNECT_TYPES: Partial<Record<AppleHealthMetric, { recordType: HealthConnectRecordType; daily?: DailyKind }>> = {
  weight_kg: { recordType: 'Weight' },
  body_fat_pct: { recordType: 'BodyFat' },
  vo2_max: { recordType: 'Vo2Max' },
  resting_hr_bpm: { recordType: 'RestingHeartRate' },
  steps_count: { recordType: 'Steps', daily: 'sum' },
  sleep_hours: { recordType: 'SleepSession', daily: 'sleep' },
  resp_rate_bpm: { recordType: 'RespiratoryRate', daily: 'avg' },
  lean_mass_kg: { recordType: 'LeanBodyMass', daily: 'avg' },
  hrv_ms: { recordType: 'HeartRateVariabilityRmssd', daily: 'avg' },
};

/** The metrics Health Connect can bring, in the same order as Apple Health's switches. */
export const HEALTH_CONNECT_METRICS: readonly AppleHealthMetric[] = APPLE_HEALTH_METRICS.filter((m) => HEALTH_CONNECT_TYPES[m] !== undefined);

/** A note under a switch, Android wording. */
export const HEALTH_CONNECT_NOTES: Partial<Record<AppleHealthMetric, string>> = {
  vo2_max: 'From your watch',
  resting_hr_bpm: 'From your watch',
  steps_count: 'Daily total',
  sleep_hours: 'Hours asleep per night',
  resp_rate_bpm: 'Daily average',
  lean_mass_kg: 'Estimate from your scale or app. Not your InBody muscle mass.',
  hrv_ms: 'Daily average. Needs a watch that measures it.',
};

/** Health Connect's read permission for one record type, as the library names it. */
export interface HealthConnectReadPermission {
  accessType: 'read';
  recordType: HealthConnectRecordType | 'ReadHealthDataHistory';
}

/**
 * What to ask Health Connect for: read access to each metric's record type (never write), plus reading history older
 * than 30 days, so the first import can go a year back like on iPhone (Health Connect otherwise limits it to 30 days).
 */
export function healthConnectPermissions(metrics: readonly AppleHealthMetric[]): HealthConnectReadPermission[] {
  const types = [...new Set(metrics.flatMap((m) => (HEALTH_CONNECT_TYPES[m] ? [HEALTH_CONNECT_TYPES[m].recordType] : [])))];
  if (types.length === 0) return [];
  return [...types.map((recordType) => ({ accessType: 'read' as const, recordType })), { accessType: 'read', recordType: 'ReadHealthDataHistory' }];
}

/** True when Health Connect granted reading this metric (from the granted permissions list). */
export function isGranted(metric: AppleHealthMetric, granted: readonly { accessType?: string; recordType?: string }[]): boolean {
  const type = HEALTH_CONNECT_TYPES[metric]?.recordType;
  return type !== undefined && granted.some((p) => p.accessType === 'read' && p.recordType === type);
}

/** The metrics asked about that Health Connect granted (none means the person said no to all). */
export function grantedMetrics(asked: readonly AppleHealthMetric[], granted: readonly { accessType?: string; recordType?: string }[]): AppleHealthMetric[] {
  return asked.filter((m) => isGranted(m, granted));
}

/** Switches with the metrics Health Connect can't bring turned off (waist), so they are never asked about or read. */
export function onlyHealthConnectTypes(types: Record<AppleHealthMetric, boolean>): Record<AppleHealthMetric, boolean> {
  return Object.fromEntries(APPLE_HEALTH_METRICS.map((m) => [m, types[m] && HEALTH_CONNECT_TYPES[m] !== undefined])) as Record<AppleHealthMetric, boolean>;
}

type Num = number | undefined | null;
/** A Health Connect record as the library returns it, as much of it as the import reads. */
export interface HealthConnectRecord {
  recordType?: string;
  time?: string;
  startTime?: string;
  endTime?: string;
  metadata?: { id?: string | null } | null;
  weight?: { inKilograms?: Num } | null;
  mass?: { inKilograms?: Num } | null;
  percentage?: Num;
  vo2MillilitersPerMinuteKilogram?: Num;
  beatsPerMinute?: Num;
  rate?: Num;
  heartRateVariabilityMillis?: Num;
  stages?: readonly { startTime?: string; endTime?: string; stage?: Num }[] | null;
}

/** One record's number in stored units (kg, % 0–100, mL/kg/min, bpm, breaths/min, ms), or null. */
export function recordValue(metric: AppleHealthMetric, r: HealthConnectRecord): number | null {
  let v: Num;
  switch (metric) {
    case 'weight_kg':
      v = r.weight?.inKilograms;
      break;
    case 'lean_mass_kg':
      v = r.mass?.inKilograms;
      break;
    case 'body_fat_pct':
      v = r.percentage; // Health Connect gives 0–100 (not a fraction like HealthKit)
      break;
    case 'vo2_max':
      v = r.vo2MillilitersPerMinuteKilogram;
      break;
    case 'resting_hr_bpm':
      v = r.beatsPerMinute;
      break;
    case 'resp_rate_bpm':
      v = r.rate;
      break;
    case 'hrv_ms':
      v = r.heartRateVariabilityMillis;
      break;
    default:
      v = undefined;
  }
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** A point-in-time record (weight, body fat, VO2 max, resting heart rate) as a sample: its record id is the external id. */
export function recordSample(metric: AppleHealthMetric, r: HealthConnectRecord): HealthQuantitySample | null {
  const id = r.metadata?.id;
  const value = recordValue(metric, r);
  if (!id || value === null || !r.time || Number.isNaN(Date.parse(r.time))) return null;
  return { uuid: id, quantity: value, startDate: r.time };
}

/** Point-in-time records of one metric as samples (records of another type, e.g. from a shared changes list, skipped). */
export function recordSamples(metric: AppleHealthMetric, records: readonly HealthConnectRecord[]): HealthQuantitySample[] {
  const type = HEALTH_CONNECT_TYPES[metric]?.recordType;
  return records.flatMap((r) => {
    if (r.recordType !== undefined && r.recordType !== type) return [];
    const s = recordSample(metric, r);
    return s ? [s] : [];
  });
}

/**
 * Daily average of a metric (respiratory rate, lean body mass, HRV): one reading per day on the phone's calendar, with
 * the same `daily:<metric>:<date>` id as on iPhone, so a re-read replaces the day.
 */
export function dailyAverages(metric: AppleHealthMetric, records: readonly HealthConnectRecord[], timeZone?: string): HealthQuantitySample[] {
  const days = new Map<string, { sum: number; n: number; start: Date }>();
  for (const r of records) {
    const v = recordValue(metric, r);
    const at = r.time ? new Date(r.time) : null;
    if (v === null || !at || Number.isNaN(at.getTime())) continue;
    const date = localDateOf(at, timeZone);
    const d = days.get(date);
    if (d) {
      d.sum += v;
      d.n += 1;
    } else days.set(date, { sum: v, n: 1, start: at });
  }
  const buckets: DailyBucket[] = [...days.values()].map((d) => ({ start: d.start, value: d.sum / d.n }));
  return dailySamples(metric, buckets, timeZone);
}

/** Health Connect sleep stages counted as asleep: sleeping (unspecified), light, deep, REM. */
const ASLEEP_STAGES = new Set([2, 4, 5, 6]);

/**
 * Sleep sessions as the sleep spans sleepNightSamples (shared with Apple Health) adds up: with stages, the asleep stages
 * (value 1) and the rest awake (value 2); a session without stages counts as asleep from start to end.
 */
export function sleepSpans(sessions: readonly HealthConnectRecord[]): SleepSample[] {
  const out: SleepSample[] = [];
  for (const s of sessions) {
    if (!s.startTime || !s.endTime) continue;
    const stages = s.stages ?? [];
    if (stages.length === 0) {
      out.push({ startDate: s.startTime, endDate: s.endTime, value: 1 });
      continue;
    }
    for (const st of stages) {
      if (!st.startTime || !st.endTime) continue;
      out.push({ startDate: st.startTime, endDate: st.endTime, value: typeof st.stage === 'number' && ASLEEP_STAGES.has(st.stage) ? 1 : 2 });
    }
  }
  return out;
}

/**
 * Daily step totals from Health Connect's per-day aggregate (it already counts phone and watch once). Its day start is
 * a local date-time without a zone ("2026-12-08T00:00"), read as that day on the phone's calendar.
 */
export function stepBuckets(groups: readonly { startTime?: string; result?: { COUNT_TOTAL?: Num } | null }[]): DailyBucket[] {
  const out: DailyBucket[] = [];
  for (const g of groups) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(g.startTime ?? '');
    const total = g.result?.COUNT_TOTAL;
    if (!m) continue;
    out.push({ start: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), value: typeof total === 'number' ? total : undefined });
  }
  return out;
}

/** The saved marker of a point-in-time metric: Health Connect's changes token, prefixed so an unknown marker reads afresh. */
const TOKEN_PREFIX = 'hc1:';

export function tokenAnchor(token: string): string {
  return `${TOKEN_PREFIX}${token}`;
}

/** The changes token in a saved marker, or null (first read, or a marker this version can't use). */
export function tokenOf(anchor: string | undefined): string | null {
  return anchor?.startsWith(TOKEN_PREFIX) && anchor.length > TOKEN_PREFIX.length ? anchor.slice(TOKEN_PREFIX.length) : null;
}

/** One page of Health Connect's changes list, as much of it as the import reads. */
export interface ChangesPage {
  upsertionChanges: readonly { record: HealthConnectRecord }[];
  deletionChanges: readonly { recordId: string }[];
  nextChangesToken: string;
  changesTokenExpired: boolean;
  hasMore: boolean;
}

/**
 * Pages of changes since the saved token as one read: new or changed records of this metric, deleted record ids, and
 * the last page's token as the new marker. Null when the token expired (Health Connect keeps changes about 30 days):
 * the caller then reads the last year afresh, which the database updates in place instead of adding twice.
 */
export function changesRead(metric: AppleHealthMetric, pages: readonly ChangesPage[]): HealthRead | null {
  if (pages.length === 0 || pages.some((p) => p.changesTokenExpired)) return null;
  const samples = recordSamples(metric, pages.flatMap((p) => p.upsertionChanges.map((c) => c.record)));
  const deleted = pages.flatMap((p) => p.deletionChanges.map((d) => d.recordId)).filter((id) => typeof id === 'string' && id.length > 0);
  return { metric, samples, deleted, newAnchor: tokenAnchor(pages[pages.length - 1].nextChangesToken) };
}

/** Health Connect's SDK status codes (SdkAvailabilityStatus). */
export const HC_SDK_UNAVAILABLE = 1;
export const HC_SDK_UPDATE_REQUIRED = 2;
export const HC_SDK_AVAILABLE = 3;

export type HealthConnectStatus = 'ready' | 'install' | 'unavailable';

/**
 * What the screens show for an SDK status: ready; "Install Health Connect" (Android 9–13 without it, or it needs an
 * update: Google's "provider update required"); or nothing (a device that can't run it).
 */
export function healthConnectStatusOf(sdkStatus: number | null): HealthConnectStatus {
  if (sdkStatus === HC_SDK_AVAILABLE) return 'ready';
  if (sdkStatus === HC_SDK_UPDATE_REQUIRED) return 'install';
  return 'unavailable';
}
