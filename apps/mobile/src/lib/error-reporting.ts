import * as Application from 'expo-application';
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

/** The same error at most once every 10 minutes, at most 10 errors a minute. */
let limiter = new ErrorRateLimiter();

/** For tests. */
export function resetErrorReporting(): void {
  limiter = new ErrorRateLimiter();
  installed = false;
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
