import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { track } from './analytics/client';
import { reportError } from './error-reporting';
import { isNetworkFailure } from './network-failure';
import { otaAnalyticsProps, otaFailureKinds, shouldCheckOnForeground } from './ota-update-logic';

// Over-the-air updates (docs/runbooks/ota-updates.md). expo-updates itself checks on every cold start, starts from
// what the phone already has and downloads a new update in the background for the next start; if a new update
// crashes before its first screen draws it goes back to the previous one (or the build's own JS), while a crash after
// that shows the crash screen until a fixed update arrives (fix forward). This adds a quiet foreground check, at
// most every 6 hours, so people who keep the app open for days still get the update on their next start, and reports
// failed checks/downloads. No prompts, no forced reloads.

/** The running update, for analytics (`app_opened`). Empty when updates are off (Debug, tests, no EAS project). */
export function otaProps(): Record<string, string> {
  try {
    if (!Updates.isEnabled) return {};
    return otaAnalyticsProps({ updateId: Updates.updateId, channel: Updates.channel, isEmbeddedLaunch: Updates.isEmbeddedLaunch });
  } catch {
    return {};
  }
}

let lastCheckedAt: number | null = null;
let checking = false;

async function checkAndDownload(): Promise<void> {
  if (checking) return;
  checking = true;
  lastCheckedAt = Date.now();
  try {
    const result = await Updates.checkForUpdateAsync();
    // Downloaded now, used on the next cold start (never reloads under the person).
    if (result.isAvailable) await Updates.fetchUpdateAsync();
  } catch (e) {
    // Offline or the update server is down: useUpdates() reports it below; try again on a later foreground.
    if (!isNetworkFailure(e)) reportError('ota', e, { step: 'foreground_check' });
  } finally {
    checking = false;
  }
}

/** Mount once (root layout): looks for an update when the app returns to the foreground, at most every 6 hours. */
export function useForegroundUpdateCheck(): void {
  // Also sees the automatic check at launch. The error objects stay on the phone; only which step failed is sent.
  const { checkError, downloadError } = Updates.useUpdates();
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    for (const kind of otaFailureKinds({ checkError })) track('ota_update_failed', { kind, ...otaProps() });
    if (checkError && !isNetworkFailure(checkError)) reportError('ota', checkError, { step: 'check' });
  }, [checkError]);
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    for (const kind of otaFailureKinds({ downloadError })) track('ota_update_failed', { kind, ...otaProps() });
    if (downloadError && !isNetworkFailure(downloadError)) reportError('ota', downloadError, { step: 'download' });
  }, [downloadError]);

  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    // The cold start already checked (checkAutomatically ON_LOAD).
    lastCheckedAt = Date.now();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && shouldCheckOnForeground(lastCheckedAt, Date.now())) void checkAndDownload();
    });
    return () => sub.remove();
  }, []);
}
