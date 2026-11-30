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
 * Analytics properties naming the running update (on `app_opened` and every error report), so a problem can be traced
 * to the update that shipped it. When a downloaded update crashes before its first screen draws, expo-updates starts
 * the previous update (or the build's own JS): that shows up as phones staying on the earlier `ota_update_id`.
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
