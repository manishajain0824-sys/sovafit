import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { AgreementGate } from '@/components/consent/agreement-gate';
import { ReactionBubbleProvider } from '@/components/community/reaction-bubble';
import { useAppleHealthAutoSync } from '@/lib/apple-health-sync';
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
import { revealStatusBarStyle, statusBarStyleFor } from '@/theme/status-bar';
import { palette } from '@/theme/theme';
import { useAppearanceKey } from '@/theme/use-appearance';
import { useTheme } from '@/theme/use-theme';

// Chats: a swipe right on a message replies, so the back swipe may only start in this strip at the left edge.
const EDGE_BACK_ONLY = { gestureResponseDistance: { end: 40 } };

/**
 * Signed-in area. With no coach (never invited, or removed) only the "Ask your coach" screen exists;
 * with a coach, the tabs and the workout detail. When a coach removes the client, the next foreground
 * check clears `workspace` and the guards move them back to the "Ask your coach" screen.
 * The active workout (ActiveLogProvider) belongs to the signed-in user, so it wraps every screen here. So does
 * the lock-screen card (LockCardBridge), and PushProvider (device registration, tapped pushes, the app-icon badge), which waits for the session.
 *
 * Each guard names the screen to go to when it closes (Today after joining a coach, "Ask your coach" after removal).
 * A screen name, not a link: with a link the router (58.1) shows an empty screen until the redirect runs.
 */
export default function AppLayout() {
  const { workspace } = useSession();
  const hasCoach = workspace !== null;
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
    {/* "One quick thing": covers every screen once, never a workout (join consent; its switch is off as it ships). */}
    <AgreementGate>
    <Stack
      key={appearanceKey}
      screenOptions={{ headerShown: false, fullScreenGestureEnabled: true, contentStyle: { backgroundColor: palette.bg }, statusBarStyle: statusBarStyleFor(scheme) }}
    >
      <Stack.Protected guard={hasCoach} redirectTo={{ name: 'home' }}>
        <Stack.Screen name="(tabs)" />
        {/* The Coach screen and chat, opened from the chat bubble at the top of Today (a full screen with Back). */}
        <Stack.Screen name="coach" options={EDGE_BACK_ONLY} />
        {/* Shopping list (mockup screen 6 draws no tab bar): over the tabs, Back returns to My meal plan. */}
        <Stack.Screen name="meal-plan/shopping" />
        <Stack.Screen name="messages/index" />
        <Stack.Screen name="messages/group/[groupId]" options={EDGE_BACK_ONLY} />
        <Stack.Screen name="messages/members/[groupId]" />
        <Stack.Screen name="messages/search/[groupId]" />
        <Stack.Screen name="messages/media/[groupId]" />
        <Stack.Screen name="workout/[id]" />
        <Stack.Screen name="plan/[id]" />
        <Stack.Screen name="history" />
        {/* No swipe back: leaving mid-set by accident is easy, and Today's Resume banner brings it back anyway. */}
        {/* One logging screen per workout: a second open (the "Still training?" reminder, the lock-screen card) brings
            the open one forward. Two of them left Done on a dead end (owner, 26 Dec 2026; one-logging-screen.test.ts). */}
        <Stack.Screen name="log/[id]/index" dangerouslySingular options={{ gestureEnabled: false }} />
        {/* The reveal replaces the logging screen and then the summary; no swipe back into either. */}
        {/* Always dark, so light status-bar text in both themes. */}
        <Stack.Screen name="log/[id]/reveal" options={{ gestureEnabled: false, animation: 'fade', statusBarStyle: revealStatusBarStyle(Platform.OS, scheme) }} />
        <Stack.Screen name="log/[id]/summary" />
        <Stack.Screen name="community/new" options={{ presentation: 'modal' }} />
        <Stack.Screen name="community/[id]" />
        <Stack.Screen name="community/notifications" />
        <Stack.Screen name="community/profile-card" />
        <Stack.Screen name="zoo" />
        {/* The year recap story (January): a full screen, fading in, no swipe back mid-story. */}
        <Stack.Screen name="year-recap" options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }} />
        {/* Dev builds only (it redirects away in release): the shared kit gallery. */}
        <Stack.Screen name="kit-gallery" />
        <Stack.Screen name="progress-detail" />
        {/* Logging sheets: over the tabs, so closing returns to the tab they were opened from. */}
        <Stack.Screen name="food/add" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/meal" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/search" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/detail" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/logged-meal" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/custom" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/create" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/scan" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/label" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/goals" options={{ presentation: 'modal' }} />
        <Stack.Screen name="food/notes" />
        <Stack.Screen name="recipes/index" />
        <Stack.Screen name="recipes/[id]" />
        <Stack.Screen name="recipes/shared/[id]" />
        <Stack.Screen name="recipes/edit" />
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
      <Stack.Protected guard={!hasCoach} redirectTo={{ name: '(tabs)', params: { screen: 'today' } }}>
        <Stack.Screen name="home" />
      </Stack.Protected>
    </Stack>
    </AgreementGate>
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
