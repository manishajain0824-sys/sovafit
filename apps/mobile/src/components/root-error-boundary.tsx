import * as SplashScreen from 'expo-splash-screen';
import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { CrashScreen } from './crash-screen';

/**
 * expo-router's root ErrorBoundary (exported from app/_layout.tsx): shown instead of the app when anything below threw
 * while drawing. Always the friendly screen with "Try again" (and "Restart Sovafit"); CrashScreen reports the crash
 * (`app:boundary`, tagged with the running `ota_update_id`). The splash is hidden so it is visible.
 * It never re-throws, not even in a downloaded update's first seconds: by the time a screen can throw, expo-updates
 * has already marked the update good (first screen drawn), so a fatal crash would not roll back, only close the app on
 * every launch with no report (staging drill 2026-11-30, docs/runbooks/monitoring.md). A bad update is fixed forward.
 */
export function RootErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
  }, []);
  return <CrashScreen error={error} retry={() => void retry()} />;
}
