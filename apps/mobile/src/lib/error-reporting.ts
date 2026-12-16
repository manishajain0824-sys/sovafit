import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import { Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { ErrorRateLimiter, buildClientErrorProps, clientErrorKey, type ClientErrorWhere } from '@caltracker/shared';
import { captureErrorEvent, currentScreen, flushAnalytics, usageSharingOff } from './analytics/client';
import { otaProps } from './ota-updates';

/**
 * Crash and error reports from the phone app (JavaScript only, so this ships over the air), to PostHog error
 * tracking as `$exception`: the error's type, where it was caught, the scrubbed screen, the stack (file names only,
 * no folders or query strings), and which build and over-the-air update was running. Never the error's message.
 * Same switch as all analytics: nothing before the person's "Share anonymous usage statistics" answer is known,
 * nothing when it is off. Native crashes (outside JavaScript) need the native plan in docs/runbooks/monitoring.md.
 */

type AppWhere = Extract<ClientErrorWhere, `app:${string}`>;

/** Where a caught failure happened (a critical path that used to end in console.warn or a silent catch). */
export type ErrorArea = 'push' | 'health' | 'sync' | 'photo' | 'auth' | 'live-activity' | 'ota' | 'other';

/**
 * PostHog free tier (posthog.com/pricing, checked 4 Dec 2026): 100,000 exceptions and 1,000,000 events a month.
 * Area reports are capped far below that: the same failure once per app session, at most 5 a minute, and
 * DAILY_CAP a day per install (kept across launches).
 */
export const DAILY_CAP = 20;
export const DAILY_KEY = 'caltracker.errorReports.day';

/** The same error at most once every 10 minutes, at most 10 errors a minute. */
let limiter = new ErrorRateLimiter();

/** For tests. */
export function resetErrorReporting(): void {
  limiter = new ErrorRateLimiter();
  areaLimiter = newAreaLimiter();
  seenThisSession.clear();
  daily = null;
  loading = null;
  installed = false;
}

const newAreaLimiter = () => new ErrorRateLimiter({ sameEveryMs: Number.MAX_SAFE_INTEGER, maxPerWindow: 5, windowMs: 60_000 });
let areaLimiter = newAreaLimiter();
const seenThisSession = new Set<string>();
let daily: { day: string; count: number } | null = null;
let loading: Promise<{ day: string; count: number }> | null = null;

const today = () => new Date().toISOString().slice(0, 10);

/** One shared load, so reports racing on first use all see the saved count. */
function loadDaily(): Promise<{ day: string; count: number }> {
  loading ??= (async () => {
    try {
      const raw = JSON.parse((await AsyncStorage.getItem(DAILY_KEY)) ?? 'null') as { day?: unknown; count?: unknown } | null;
      return raw && typeof raw.day === 'string' && typeof raw.count === 'number' ? { day: raw.day, count: raw.count } : { day: today(), count: 0 };
    } catch {
      return { day: today(), count: 0 };
    }
  })();
  return loading;
}

async function takeDailySlot(): Promise<boolean> {
  daily ??= await loadDaily();
  if (daily.day !== today()) daily = { day: today(), count: 0 };
  if (daily.count >= DAILY_CAP) return false;
  daily.count += 1;
  void Promise.resolve(AsyncStorage.setItem(DAILY_KEY, JSON.stringify(daily))).catch(() => undefined);
  return true;
}

/** Which app build and update the error came from. Missing values are left out. */
export function errorTags(): Record<string, string | null | undefined> {
  const tags: Record<string, string | null | undefined> = {};
  try {
    tags.app_build = Application.nativeBuildVersion;
    tags.app_version = Application.nativeApplicationVersion;
  } catch {
    // ignore
  }
  try {
    Object.assign(tags, otaProps());
    if (Updates.isEnabled) tags.ota_runtime_version = Updates.runtimeVersion;
  } catch {
    // ignore
  }
  tags.ios_version = Platform.OS === 'ios' ? String(Platform.Version) : null;
  // Android reports have no ios_version: tag the OS and its API level (e.g. "35") instead. Numbers only, no user text.
  if (Platform.OS === 'android') {
    tags.os = 'android';
    tags.os_version = String(Platform.Version);
  }
  return tags;
}

/** Reports one error. Never throws. */
export function reportAppError(error: unknown, where: AppWhere): void {
  try {
    // Switched off: nothing is sent, and nothing counts against the rate limit.
    if (usageSharingOff()) return;
    const props = buildClientErrorProps({ error, where, screen: currentScreen(), tags: errorTags() });
    if (!props || !limiter.allow(clientErrorKey(props), Date.now())) return;
    captureErrorEvent(props);
  } catch {
    // Error reporting must never cause an error.
  }
}

/**
 * Reports a failure caught on a critical path, next to its console.warn. Never throws, never blocks.
 * - Opt-out: same switch as all analytics (nothing when "Share anonymous usage statistics" is off; held until the
 *   answer is known).
 * - Privacy: no error message text is ever sent: only the area, error class, code/status, a fixed kind from a table of known failures and a fingerprint
 *   (hash of the error class and top in-app frame, or class + area + code; never of the message);
 *   `extra` takes small facts only (e.g. { permission: 'denied' }), never workout, meal or message content.
 * - Cost: the same failure once per app session, 5 a minute, DAILY_CAP a day per install.
 */
export function reportError(area: ErrorArea, error: unknown, extra?: Record<string, string | number | boolean | null | undefined>): void {
  try {
    if (usageSharingOff()) return;
    const props = buildClientErrorProps({
      error: error ?? new Error('unknown'),
      where: `app:${area}`,
      screen: currentScreen(),
      tags: errorTags(),
      extra,
    });
    if (!props) return;
    const key = clientErrorKey(props);
    if (seenThisSession.has(key)) return;
    if (!areaLimiter.allow(key, Date.now())) return;
    seenThisSession.add(key);
    void takeDailySlot().then((ok) => {
      if (ok) captureErrorEvent(props);
    });
  } catch {
    // Error reporting must never cause an error.
  }
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
interface ErrorUtilsLike {
  getGlobalHandler(): GlobalHandler | undefined;
  setGlobalHandler(handler: GlobalHandler): void;
}
interface HermesLike {
  enablePromiseRejectionTracker?: (opts: {
    allRejections: boolean;
    onUnhandled: (id: number, error: unknown) => void;
    onHandled: (id: number) => void;
  }) => void;
}

/** A fatal error closes the app; give the report this long to leave first. */
export const FATAL_FLUSH_MS = 1500;

let installed = false;

/**
 * Mount once at start-up. Uncaught errors are reported, then handed to the handler that was there before (so a fatal
 * error still closes the app and expo-updates can still roll back an update that crashes before its first screen).
 * A fatal report raised before the usage-statistics answer has loaded (the first moments of a cold start) only waits
 * in memory and is lost when the app closes. Unhandled promise rejections are reported in release builds only (in
 * development React Native shows them itself).
 */
export function installGlobalErrorHandlers(
  g: { ErrorUtils?: ErrorUtilsLike; HermesInternal?: HermesLike } = globalThis as never,
  dev: boolean = typeof __DEV__ !== 'undefined' && __DEV__,
): void {
  if (installed) return;
  installed = true;
  try {
    const errorUtils = g.ErrorUtils;
    if (errorUtils?.getGlobalHandler && errorUtils.setGlobalHandler) {
      const previous = errorUtils.getGlobalHandler();
      errorUtils.setGlobalHandler((error, isFatal) => {
        reportAppError(error, isFatal ? 'app:fatal' : 'app:global');
        if (!isFatal) {
          previous?.(error, isFatal);
          return;
        }
        void flushAnalytics(FATAL_FLUSH_MS).finally(() => previous?.(error, isFatal));
      });
    }
  } catch {
    // ignore
  }
  if (dev) return;
  try {
    g.HermesInternal?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (_id, error) => reportAppError(error, 'app:rejection'),
      onHandled: () => undefined,
    });
  } catch {
    // ignore
  }
}
