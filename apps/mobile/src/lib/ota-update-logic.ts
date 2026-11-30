// Over-the-air updates (EAS Update, docs/runbooks/ota-updates.md). Pure, so it's unit-tested; ota-updates.ts reads
// expo-updates and runs the checks.

/** The app also checks on every cold start (updates.checkAutomatically ON_LOAD); in the foreground, at most this often. */
export const FOREGROUND_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Whether coming back to the foreground should look for a new update now. */
export function shouldCheckOnForeground(lastCheckedAt: number | null, now: number, intervalMs = FOREGROUND_CHECK_INTERVAL_MS): boolean {
  if (lastCheckedAt === null) return true;
  // A clock moved backwards counts as due, so a bad clock never stops checks for good.
  return now - lastCheckedAt >= intervalMs || now < lastCheckedAt;
}

/** What expo-updates says about the JS that is running (Updates.updateId and friends). */
export interface RunningUpdate {
  updateId: string | null;
  channel: string | null;
  isEmbeddedLaunch: boolean;
}

/**
 * Analytics properties naming the running update, so a problem can be traced to the update that shipped it. After a
 * downloaded update crashes on launch, expo-updates starts the one before it (or the build's own JS): that shows up
 * as phones staying on, or going back to, the earlier `ota_update_id`.
 */
export function otaAnalyticsProps(u: RunningUpdate): Record<string, string> {
  return {
    ota_update_id: u.isEmbeddedLaunch || !u.updateId ? 'embedded' : u.updateId,
    ota_channel: u.channel ?? 'none',
  };
}

/** Which step failed, from expo-updates' useUpdates() state (the error text itself never leaves the phone). */
export function otaFailureKinds(state: { checkError?: unknown; downloadError?: unknown }): ('check' | 'download')[] {
  const kinds: ('check' | 'download')[] = [];
  if (state.checkError) kinds.push('check');
  if (state.downloadError) kinds.push('download');
  return kinds;
}

/**
 * expo-updates' error recovery (docs.expo.dev/eas-update/error-recovery): a FATAL JavaScript error before a downloaded
 * update's first screen appeared marks that update as failed and rolls back to the last good one; within 10 seconds
 * after it, expo-updates still looks for a fixed update before crashing. The root ErrorBoundary would catch such a
 * crash and show the crash screen instead, so a bad update would never be rolled back. So: while a downloaded update
 * (not the build's own JS) is in its first seconds, a crash is let through (fatal); after that, or on the build's own
 * JS (nothing to roll back to), the friendly screen is shown. The window counts from when our JS started, a little
 * before the first render, so it stays inside expo-updates' own 10 seconds.
 */
export const UPDATE_RECOVERY_WINDOW_MS = 10_000;

export function shouldLetUpdateRecover(
  u: { updatesEnabled: boolean; isEmbeddedLaunch: boolean },
  startedAt: number,
  now: number,
  windowMs = UPDATE_RECOVERY_WINDOW_MS,
): boolean {
  if (!u.updatesEnabled || u.isEmbeddedLaunch) return false;
  const elapsed = now - startedAt;
  return elapsed >= 0 && elapsed < windowMs;
}
