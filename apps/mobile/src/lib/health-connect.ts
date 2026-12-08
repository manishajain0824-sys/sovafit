// The Health Connect calls (Android; read only: nothing is ever written to Health Connect). The library is loaded
// lazily and only on Android, and every call is guarded, so iOS, a build without the native part, or a phone without
// Health Connect simply reports "not available" instead of crashing. The pure parts are in health-connect-logic.ts.
import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import { dailyWindowStart, firstSyncStart, sleepNightSamples, dailySamples, type AppleHealthMetric, type HealthRead } from './apple-health-logic';
import {
  HEALTH_CONNECT_TYPES,
  changesRead,
  dailyAverages,
  grantedMetrics,
  healthConnectPermissions,
  healthConnectStatusOf,
  isGranted,
  recordSamples,
  sleepSpans,
  stepBuckets,
  tokenAnchor,
  tokenOf,
  type ChangesPage,
  type HealthConnectRecord,
  type HealthConnectRecordType,
  type HealthConnectStatus,
} from './health-connect-logic';
import { reportError } from './error-reporting';

type HealthConnectModule = typeof import('react-native-health-connect');

/** Health Connect's page on Google Play (it opens Health Connect's own set-up once installed). */
export const HEALTH_CONNECT_PLAY_URL = 'market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding';

let loaded: HealthConnectModule | null | undefined;

function module(): HealthConnectModule | null {
  if (loaded !== undefined) return loaded;
  if (Platform.OS !== 'android') return (loaded = null);
  try {
    // An Android build made before Health Connect was added (it can still get this JS over the air) has no native
    // module: report "not available" so the rows stay hidden there.
    if (!TurboModuleRegistry.get('HealthConnect') && !NativeModules.HealthConnect) return (loaded = null);
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded on first use, Android only, so iOS and a build without the native part never fail at start-up
    loaded = require('react-native-health-connect') as HealthConnectModule;
  } catch {
    loaded = null;
  }
  return loaded;
}

/** True on an Android build that has the Health Connect library (whether Health Connect itself is installed is `healthConnectStatus`). */
export function healthConnectAvailable(): boolean {
  return module() !== null;
}

/** Ready, needs installing or updating from Google Play (Android 9–13), or not possible on this device. */
export async function healthConnectStatus(): Promise<HealthConnectStatus> {
  const hc = module();
  if (!hc) return 'unavailable';
  try {
    return healthConnectStatusOf(await hc.getSdkStatus());
  } catch {
    return 'unavailable';
  }
}

let initialized: Promise<boolean> | null = null;

/** The library, once Health Connect is installed and the client is set up. Throws otherwise. */
async function ready(): Promise<HealthConnectModule> {
  const hc = module();
  if (!hc) throw new Error('Health Connect is not available.');
  if ((await healthConnectStatus()) !== 'ready') throw new Error('Health Connect is not available. Install or update it from Google Play.');
  initialized ??= hc.initialize();
  if (!(await initialized.catch(() => false))) {
    initialized = null;
    throw new Error('Health Connect is not available.');
  }
  return hc;
}

/**
 * Shows Health Connect's "allow Sovafit to read" screen for these metrics (read only), plus reading history older than
 * 30 days. Call it only from a tap. True when at least one of them was allowed; false when the person allowed none.
 */
export async function askHealthConnect(metrics: readonly AppleHealthMetric[]): Promise<boolean> {
  const permissions = healthConnectPermissions(metrics);
  if (permissions.length === 0) return true;
  try {
    const hc = await ready();
    const granted = await hc.requestPermission(permissions);
    grantedCache = null;
    return grantedMetrics(metrics, granted).length > 0;
  } catch (e) {
    console.warn(`[health connect] ask: ${e instanceof Error ? e.message : String(e)}`);
    reportError('health', e, { step: 'ask', source: 'health_connect' });
    throw e;
  }
}

/** Opens Health Connect's own settings (where the person allows or removes access). */
export function openHealthConnect(): void {
  try {
    module()?.openHealthConnectSettings();
  } catch {
    // Nothing to open: the screens offer Google Play instead.
  }
}

// The granted list, read at most every few seconds (a sync reads it once per metric).
let grantedCache: { at: number; list: Awaited<ReturnType<HealthConnectModule['getGrantedPermissions']>> } | null = null;

async function granted(hc: HealthConnectModule) {
  if (grantedCache && Date.now() - grantedCache.at < 10_000) return grantedCache.list;
  const list = await hc.getGrantedPermissions();
  grantedCache = { at: Date.now(), list };
  return list;
}

/** Every record of a type in a time range, page by page. */
async function readAll(hc: HealthConnectModule, recordType: HealthConnectRecordType, start: Date, end: Date): Promise<HealthConnectRecord[]> {
  const out: HealthConnectRecord[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 100; page++) {
    const res = await hc.readRecords(recordType, {
      timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() },
      ascendingOrder: true,
      pageSize: 1000,
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...(res.records as unknown as HealthConnectRecord[]));
    pageToken = res.pageToken || undefined;
    if (!pageToken) break;
  }
  return out;
}

/**
 * New, changed and deleted records of one metric since `anchor`, as the sync expects them (the same shape as Apple
 * Health's read). A metric the person didn't allow reads nothing and keeps its marker. Throws when Health Connect
 * can't be read.
 */
export async function readHealthConnect(metric: AppleHealthMetric, anchor: string | undefined, now = new Date()): Promise<HealthRead> {
  const type = HEALTH_CONNECT_TYPES[metric];
  const nothing: HealthRead = { metric, samples: [], deleted: [], newAnchor: anchor ?? '' };
  if (!type) return nothing;
  const hc = await ready();
  if (!isGranted(metric, await granted(hc))) return nothing;

  if (type.daily) {
    const start = dailyWindowStart(anchor, now);
    let samples;
    if (type.daily === 'sum') {
      const groups = await hc.aggregateGroupByPeriod({
        recordType: 'Steps',
        timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: now.toISOString() },
        timeRangeSlicer: { period: 'DAYS', length: 1 },
      });
      samples = dailySamples(metric, stepBuckets(groups));
    } else if (type.daily === 'sleep') {
      // A night that began the evening before the first day still belongs to it.
      const sessions = await readAll(hc, 'SleepSession', new Date(start.getTime() - 86_400_000), now);
      samples = sleepNightSamples(sleepSpans(sessions)).filter((s) => new Date(s.startDate).getTime() >= start.getTime());
    } else {
      samples = dailyAverages(metric, await readAll(hc, type.recordType, start, now));
    }
    return { metric, samples, deleted: [], newAnchor: now.toISOString() };
  }

  // Point-in-time metrics: the changes since the saved token; the first time (or after the token expired), the last year.
  const token = tokenOf(anchor);
  if (token) {
    const pages: ChangesPage[] = [];
    let next: string = token;
    for (let page = 0; page < 50; page++) {
      const res = (await hc.getChanges({ changesToken: next })) as unknown as ChangesPage;
      pages.push(res);
      if (res.changesTokenExpired || !res.hasMore) break;
      next = res.nextChangesToken;
    }
    const read = changesRead(metric, pages);
    if (read) return read;
  }
  // The token is taken before the read, so nothing added in between is missed (a record read twice is updated in place).
  const fresh = (await hc.getChanges({ recordTypes: [type.recordType] })) as unknown as ChangesPage;
  const records = await readAll(hc, type.recordType, firstSyncStart(now), now);
  return { metric, samples: recordSamples(metric, records), deleted: [], newAnchor: tokenAnchor(fresh.nextChangesToken) };
}
