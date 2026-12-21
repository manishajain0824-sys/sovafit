import { Stack } from 'expo-router';
import { ReactionBubbleProvider } from '@/components/community/reaction-bubble';
import { useAppleHealthAutoSync } from '@/lib/apple-health-sync';
import { landingHref } from '@/lib/landing';
import { DarkThemeSync } from '@/lib/dark-theme-flag';
import { ThemeRestartGuard } from '@/theme/android-follow-phone';
import { LightThemeSync } from '@/lib/light-theme-flag';
import { LockCardBridge } from '@/lib/lock-card-bridge';
import { useSession } from '@/lib/session';
import { MessagesProvider } from '@/lib/use-messages';
import { GroupsProvider } from '@/lib/use-groups';
import { ActiveLogProvider } from '@/lib/use-active-log';
import { CommunityProvider } from '@/lib/use-community';
import { FoodProvider } from '@/lib/use-food';
import { FormsProvider } from '@/lib/use-forms';
import { PushProvider } from '@/lib/use-push';
import { statusBarStyleFor } from '@/theme/status-bar';
import { palette } from '@/theme/theme';
import { useAppearanceKey } from '@/theme/use-appearance';
import { useTheme } from '@/theme/use-theme';

/**
 * Signed-in area. With no coach (never invited, or removed) only the "Ask your coach" screen exists;
 * with a coach, the tabs and the workout detail. When a coach removes the client, the next foreground
 * check clears `workspace` and the guards move them back to the "Ask your coach" screen.
 * The active workout (ActiveLogProvider) belongs to the signed-in user, so it wraps every screen here. So does
 * the lock-screen card (LockCardBridge), and PushProvider (device registration, tapped pushes, the app-icon badge), which waits for the session.
 *
 * Each guard names where to go when it closes (Today after joining a coach, "Ask your coach" after removal).
 * Left to itself the router redirects to the bare tab group, which doesn't pick Today.
 */
export default function AppLayout() {
  const { workspace } = useSession();
  const hasCoach = workspace !== null;
  const landing = landingHref({ signedIn: true, hasCoach });
  // Apple Health readings come in when the app opens or comes back to the front (only once the client connected it).
  useAppleHealthAutoSync();
  const { scheme } = useTheme();
  // Keyed so an Appearance change the screens can't follow by themselves redraws them (see useAppearanceKey). The
  // providers above keep their data and the workout in progress.
  const appearanceKey = useAppearanceKey();
  return (
    <ActiveLogProvider>
    {/* The light-theme refresh's switch (internal accounts first): rewrites the light colours and redraws on a change. */}
    <LightThemeSync />
    {/* The dark-theme refresh's switch (internal accounts first): rewrites the dark colours and redraws on a change. */}
    <DarkThemeSync />
    {/* Android: no restart into the phone's new Light/Dark while a workout is stored (theme/android-follow-phone.ts). */}
    <ThemeRestartGuard />
    {/* The workout on the lock screen (iOS Live Activity), kept in step with the active log. */}
    <LockCardBridge />
    <MessagesProvider>
    <GroupsProvider>
    <CommunityProvider>
    <FoodProvider>
    <FormsProvider>
    <PushProvider>
    {/* The community reaction bubble is drawn over every screen, so a held finger can slide onto it. */}
    <ReactionBubbleProvider>
    <Stack
      key={appearanceKey}
      screenOptions={{ headerShown: false, fullScreenGestureEnabled: true, contentStyle: { backgroundColor: palette.bg }, statusBarStyle: statusBarStyleFor(scheme) }}
    >
      <Stack.Protected guard={hasCoach} redirectTo={landing}>
        <Stack.Screen name="(tabs)" />
        {/* The Coach screen and chat, opened from the chat bubble at the top of Today (a full screen with Back). */}
        <Stack.Screen name="coach" />
        <Stack.Screen name="messages/index" />
        <Stack.Screen name="messages/group/[groupId]" />
        <Stack.Screen name="messages/members/[groupId]" />
        <Stack.Screen name="workout/[id]" />
        <Stack.Screen name="plan/[id]" />
        <Stack.Screen name="history" />
        {/* No swipe back: leaving mid-set by accident is easy, and Today's Resume banner brings it back anyway. */}
        <Stack.Screen name="log/[id]/index" options={{ gestureEnabled: false }} />
        {/* The reveal replaces the logging screen and then the summary; no swipe back into either. */}
        {/* Always dark, so light status-bar text in both themes. */}
        <Stack.Screen name="log/[id]/reveal" options={{ gestureEnabled: false, animation: 'fade', statusBarStyle: 'light' }} />
        <Stack.Screen name="log/[id]/summary" />
        <Stack.Screen name="community/new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="community/[id]" />
        <Stack.Screen name="community/notifications" />
        <Stack.Screen name="community/profile-card" />
        <Stack.Screen name="zoo" />
        {/* Dev builds only (it redirects away in release): the shared kit gallery. */}
        <Stack.Screen name="kit-gallery" />
        <Stack.Screen name="progress-detail" />
        <Stack.Screen name="food/add" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/meal" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/search" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/detail" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/logged-meal" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/custom" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/scan" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/goals" options={{ presentation: 'modal' }} />
        <Stack.Screen name="recipes/index" />
        <Stack.Screen name="recipes/[id]" />
        <Stack.Screen name="recipes/edit" />
        <Stack.Screen name="meal-plan/index" />
        {/* Swap sheet: our own bottom sheet, edge to edge and 90% of the screen (mockup v19 screen 3); the screen only fades (the dim must not slide), the sheet slides in by itself; a native formSheet floats inset on iOS 26. */}
        <Stack.Screen name="meal-plan/swap" options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } }} />
        <Stack.Screen name="meal-plan/from-plan" options={{ presentation: 'modal' }} />
        <Stack.Screen name="meal-plan/pick" />
        <Stack.Screen name="meal-plan/review" />
        <Stack.Screen name="coach-meals/index" />
        <Stack.Screen name="coach-meals/[id]" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="tasks" />
        {/* A form from the coach (QN6, QN7): × asks "Finish later?", so no swipe back past it. */}
        <Stack.Screen name="form/[id]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="apple-health" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="privacy" />
      </Stack.Protected>
      {/* Reached from Settings, with or without a coach. */}
      <Stack.Screen name="delete-account" />
      <Stack.Protected guard={!hasCoach} redirectTo={landing}>
        <Stack.Screen name="home" />
      </Stack.Protected>
    </Stack>
    </ReactionBubbleProvider>
    </PushProvider>
    </FormsProvider>
    </FoodProvider>
    </CommunityProvider>
    </GroupsProvider>
    </MessagesProvider>
    </ActiveLogProvider>
  );
}
