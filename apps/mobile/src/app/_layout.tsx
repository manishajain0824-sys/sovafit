import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { EdgeBack } from '@/components/edge-back';
import { PausedGate } from '@/components/paused-gate';
import { UpdateGate } from '@/components/update-gate';
import { NewYearGreeting } from '@/components/new-year-greeting';
import { YearRecapOffer } from '@/components/year-recap/offer';
import { WelcomeOverlay } from '@/components/welcome-overlay';
import { AnalyticsProvider } from '@/lib/analytics/provider';
import { installGlobalErrorHandlers } from '@/lib/error-reporting';
import { useForegroundUpdateCheck } from '@/lib/ota-updates';
import { clearLabelPhotos } from '@/lib/outbox-files';
import { SessionProvider, useSession } from '@/lib/session';
import { useFollowPhoneTheme } from '@/theme/android-follow-phone';
import { START } from '@/theme/android-start';
import { loadAppearance } from '@/theme/use-appearance';
import { FONT_ASSETS } from '@/theme/fonts';
import { statusBarStyleFor } from '@/theme/status-bar';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import '@/lib/weight-wording';
// The light-theme refresh, when rolled out to everyone, is switched on as this loads: before the first frame.
import '@/lib/light-theme-flag';
// The dark-theme refresh likewise (when rolled out to everyone; internal accounts get it once signed in).
import '@/lib/dark-theme-flag';
// Test runs only: no warnings bar over the bottom buttons. Nothing in a normal or release build.
import '@/lib/test-run-warnings';

// Keep the native splash up until the fonts and the Appearance setting are ready, so text never flashes in the system
// font and the first screen is already in the chosen theme.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Uncaught errors and promise rejections go to PostHog error tracking (no message text; usage switch respected).
installGlobalErrorHandlers();

/**
 * Something below threw while drawing: the friendly crash screen with "Try again", and the crash is reported. Never
 * re-thrown, even in a downloaded update's first seconds (src/components/root-error-boundary.tsx says why).
 */
export { RootErrorBoundary as ErrorBoundary } from '@/components/root-error-boundary';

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
  const { scheme } = useTheme();
  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: palette.bg }}>
        <ActivityIndicator color={palette.ink} />
      </View>
    );
  }
  const signedIn = session !== null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.bg }, statusBarStyle: statusBarStyleFor(scheme) }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* Signing out goes straight to sign-in by name: left to itself the router (58.1) left an empty screen. */}
      <Stack.Protected guard={signedIn} redirectTo={{ name: '(auth)' }}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Screen name="index" />
      <Stack.Screen name="auth/confirmed" />
      {/* After "Delete my account": stays up while it signs out, then opens sign-in. No swipe back into the app. */}
      <Stack.Screen name="account-deleted" options={{ gestureEnabled: false }} />
      {/* Reachable signed in or out: it handles both (see the screen). */}
      <Stack.Screen name="invite/[token]" />
      {/* A client's password-reset email link (https://sovafit.app/app/reset?token_hash=...), signed in or out. */}
      <Stack.Screen name="app/reset" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS);
  const [timedOut, setTimedOut] = useState(false);
  const appearanceApplied = useStoredAppearance();
  useForegroundUpdateCheck();
  // Android, Match my phone: the phone's switch to Light or Dark restarts the app's code into it (see the hook).
  useFollowPhoneTheme();
  // Set once the New Year greeting has gone: the year recap offer (YearRecapOffer) waits for it on 1 January.
  const [greetingClosed, setGreetingClosed] = useState(false);
  const onGreetingDone = useCallback(() => setGreetingClosed(true), []);
  // If loading fails or stalls, carry on with the system font (and the phone's theme) rather than hang on the splash.
  const ready = ((fontsLoaded || fontError !== null) && appearanceApplied) || timedOut;

  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), FONT_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, []);

  // A label photo left in the camera's cache folder when the app was closed while reading: deleted at every start.
  useEffect(() => {
    clearLabelPhotos();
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
      {/* Android draws the theme its code started in (theme/android-start.ts), which can differ from the phone's
          setting, so its icons follow that theme; "auto" followed the phone (white icons on light screens, the Android
          emulator check, 1 Dec 2026). iOS: each screen sets it (statusBarStyle), "auto" is ignored. */}
      <StatusBar style={Platform.OS === 'android' ? statusBarStyleFor(START.scheme) : 'auto'} />
      <AnalyticsProvider>
        {/* A build below app_config.ios_min_build (Android: android_min_build) sees only the update screen, signed in or out. */}
        <View style={{ flex: 1 }}>
          <UpdateGate>
            {/* Coach billing: a client their coach paused sees only the paused screen (server-gated, off by default). */}
            <PausedGate>
              {/* Android, 3-button navigation: swipe from the left edge to go back. */}
              <EdgeBack>
                <RootStack />
              </EdgeBack>
            </PausedGate>
          </UpdateGate>
          {/* The year recap offer follows the New Year greeting (on 1 January it waits for it to close). */}
          <NewYearGreeting onDone={onGreetingDone} />
          <YearRecapOffer greetingClosed={greetingClosed} />
          <WelcomeOverlay />
        </View>
      </AnalyticsProvider>
    </SessionProvider>
    </NavigationTheme>
  );
}
