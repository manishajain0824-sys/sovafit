import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Updates from 'expo-updates';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { CrashScreen } from '@/components/crash-screen';
import { PausedGate } from '@/components/paused-gate';
import { UpdateGate } from '@/components/update-gate';
import { WelcomeOverlay } from '@/components/welcome-overlay';
import { AnalyticsProvider } from '@/lib/analytics/provider';
import { installGlobalErrorHandlers } from '@/lib/error-reporting';
import { useForegroundUpdateCheck } from '@/lib/ota-updates';
import { shouldLetUpdateRecover } from '@/lib/ota-update-logic';
import { SessionProvider, useSession } from '@/lib/session';
import { loadAppearance } from '@/theme/use-appearance';
import { FONT_ASSETS } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import '@/lib/weight-wording';

// Keep the native splash up until the fonts and the Appearance setting are ready, so text never flashes in the system
// font and the first screen is already in the chosen theme.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Uncaught errors and promise rejections go to PostHog error tracking (no message text; usage switch respected).
installGlobalErrorHandlers();

/** When this JS started, for the update-recovery window below. */
const JS_STARTED_AT = Date.now();

/**
 * True while a crash is left fatal in a downloaded over-the-air update's first seconds (ota-update-logic.ts). Note:
 * expo-updates only rolls back crashes from before the first screen drew; later ones crash on every launch until fixed.
 */
function updateMustRecover(): boolean {
  try {
    return shouldLetUpdateRecover({ updatesEnabled: Updates.isEnabled, isEmbeddedLaunch: Updates.isEmbeddedLaunch }, JS_STARTED_AT, Date.now());
  } catch {
    return false;
  }
}

/**
 * expo-router shows this instead of the app when anything below threw while drawing: a friendly screen with
 * "Try again" (and "Restart Sovafit"), and the crash is reported. The splash is hidden so it is visible.
 * Exception: in the first seconds of a downloaded update, the crash is thrown on (fatal) and the app closes. It is
 * not reported (React hands it to React Native directly, not to our global handler) and, since the first screen has
 * already drawn by then, expo-updates does not roll it back (ota-update-logic.ts, docs/runbooks/monitoring.md).
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const [recover] = useState(updateMustRecover);
  useEffect(() => {
    if (!recover) void SplashScreen.hideAsync().catch(() => undefined);
  }, [recover]);
  if (recover) throw error;
  return <CrashScreen error={error} retry={() => void retry()} />;
}

/** Reads the stored Appearance (Light / Dark / Match my phone) and applies it before anything is drawn. */
function useStoredAppearance(): boolean {
  const [applied, setApplied] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadAppearance().then(() => {
      if (alive) setApplied(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return applied;
}

/** React Navigation's own colours (screen backgrounds during transitions) follow the theme too. */
function NavigationTheme({ children }: { children: ReactNode }) {
  const { colors, scheme } = useTheme();
  const value = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: colors.copperText, background: colors.bg, card: colors.bg, text: colors.text, border: colors.divider, notification: colors.primary },
    };
  }, [scheme, colors]);
  return <ThemeProvider value={value}>{children}</ThemeProvider>;
}

/** Never hold the app on the splash longer than this, even if font loading stalls. */
const FONT_TIMEOUT_MS = 3000;

function RootStack() {
  const { loading, session } = useSession();
  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: palette.bg }}>
        <ActivityIndicator color={palette.ink} />
      </View>
    );
  }
  const signedIn = session !== null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.bg } }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Screen name="index" />
      <Stack.Screen name="auth/confirmed" />
      {/* After "Delete my account": stays up while it signs out, then opens sign-in. No swipe back into the app. */}
      <Stack.Screen name="account-deleted" options={{ gestureEnabled: false }} />
      {/* Reachable signed in or out: it handles both (see the screen). */}
      <Stack.Screen name="invite/[token]" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS);
  const [timedOut, setTimedOut] = useState(false);
  const appearanceApplied = useStoredAppearance();
  useForegroundUpdateCheck();
  // If loading fails or stalls, carry on with the system font (and the phone's theme) rather than hang on the splash.
  const ready = ((fontsLoaded || fontError !== null) && appearanceApplied) || timedOut;

  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), FONT_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, []);

  // The welcome (WelcomeOverlay) is drawn in the same frame, with the splash's logo in the same spot, so the hand-over
  // is seamless; it then stays only while Today's first load is pending.
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null;
  return (
    <NavigationTheme>
    <SessionProvider>
      <StatusBar style="auto" />
      <AnalyticsProvider>
        {/* A build below app_config.ios_min_build sees only the update screen, signed in or out. */}
        <View style={{ flex: 1 }}>
          <UpdateGate>
            {/* Coach billing: a client their coach paused sees only the paused screen (server-gated, off by default). */}
            <PausedGate>
              <RootStack />
            </PausedGate>
          </UpdateGate>
          <WelcomeOverlay />
        </View>
      </AnalyticsProvider>
    </SessionProvider>
    </NavigationTheme>
  );
}
