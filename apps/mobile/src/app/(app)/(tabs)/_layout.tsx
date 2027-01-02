import { Tabs, useSegments } from 'expo-router';
import { Platform, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { useEffect, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { typeScale } from '@caltracker/design-tokens';
import { GlassTabBar, TabBubbleBackdrop, useTabDrag } from '@/components/glass-tab-bar';
import { TabIcon, type TabIconName } from '@/components/tab-icons';
import { REFRESH_EXTRA_DARK } from '@/theme/dark-refresh';
import { fontFamilyFor } from '@/theme/fonts';
import { useUnreadCount } from '@/lib/use-messages';
import { useGroupUnreadCount } from '@/lib/use-groups';
import { foodDayReset } from '@/lib/food-day-reset';
import { androidTabBarHeight, TAB_LABEL_MAX_SCALE } from '@/lib/android-layout';
import { useTheme } from '@/theme/use-theme';

export const unstable_settings = { initialRouteName: 'today' };

// Today is the tab group's anchor: opening the group without naming a tab (a guard redirect, a deep link into a
// tab) starts on Today, not on whichever tab the router would pick.
// Food took the Zoo's place (2026-11-07); the Zoo book is now a screen opened from Progress (zooHref()).
// 2026-11-23 theme (TH2): Today, Workouts, Community, Food, Progress (renamed You in build 14). The Coach tab is gone: the chat bubble at the top
// of Today opens the Coach screen (app/(app)/coach), and Community is a tab of its own.
export default function TabsLayout() {
  const { colors, scheme, lift } = useTheme();
  const dark = scheme === 'dark';
  // Dual theme (DT-3), both themes always: the bar is the tonal step in Dark and the card colour with a hairline and faint
  // shadow in Light. The selected icon and label: BarIcon, BarLabel.
  // The Coach tab is gone, so unread coach messages show on Today's icon (the chat bubble lives on Today).
  const unread = useUnreadCount() + useGroupUnreadCount();
  const bottomInset = useSafeAreaInsets().bottom;
  const { fontScale } = useWindowDimensions();
  // Android only: room above the system buttons for the whole icon and label (lib/android-layout.ts).
  const androidHeight = androidTabBarHeight(Platform.OS, bottomInset, fontScale, typeScale.caption.size.phone);
  // Your week is a hidden tab with no button of its own: the Food tab stays lit while it is open (mockup v19 screen 5).
  const segments = useSegments() as string[];
  const foodLit = segments.includes('your-week');
  useEffect(() => foodDayReset.route(segments), [segments]);
  return (
    <Tabs
      // A finger can drag a bubble across the bar (glass on iOS 26): components/glass-tab-bar.tsx. Taps are the stock bar's.
      tabBar={(props) => <GlassTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.copperText,
        tabBarInactiveTintColor: colors.text2,
        tabBarShowLabel: true,
        // Phones without a home indicator (iPhone SE) get no bottom inset, and iOS's 49 pt bar cut the labels off under
        // the 34 pt icon pill: give it room there.
        tabBarStyle: [{ backgroundColor: dark ? REFRESH_EXTRA_DARK.tabBar : colors.card, borderTopColor: colors.divider }, lift('tabBar'), bottomInset === 0 && styles.noInsetBar, androidHeight !== null && { height: androidHeight }],
        // The drag's soft highlight (Android, older iPhones) or solid pill (Reduce Transparency) sits behind the tabs.
        tabBarBackground: () => <TabBubbleBackdrop />,
        tabBarIconStyle: { width: 56, height: 30 },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="today"
        listeners={{ tabPress: () => foodDayReset.todayTapped() }}
        options={{
          title: 'Today',
          tabBarButtonTestID: 'tab-today',
          tabBarLabel: ({ focused, children }) => <BarLabel route="today" focused={focused}>{children}</BarLabel>,
          tabBarIcon: ({ focused }) => <BarIcon route="today" name="today" focused={focused} />,
          tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined,
          tabBarBadgeStyle: { backgroundColor: dark ? colors.primary : colors.copperText, color: colors.onPrimary },
        }}
      />
      <Tabs.Screen
        name="workouts"
        options={{
          title: 'Workouts',
          tabBarButtonTestID: 'tab-workouts',
          tabBarLabel: ({ focused, children }) => <BarLabel route="workouts" focused={focused}>{children}</BarLabel>,
          tabBarIcon: ({ focused }) => <BarIcon route="workouts" name="workouts" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="community"
        options={{
          title: 'Community',
          tabBarButtonTestID: 'tab-community',
          tabBarLabel: ({ focused, children }) => <BarLabel route="community" focused={focused}>{children}</BarLabel>,
          tabBarIcon: ({ focused }) => <BarIcon route="community" name="community" focused={focused} />,
        }}
      />
      {/* Food is a stack of its own ((food)/_layout.tsx): My meal plan and the Shopping list keep the tab bar (MJ, 20 Dec). */}
      <Tabs.Screen
        name="(food)"
        options={{
          title: 'Food',
          tabBarButtonTestID: 'tab-food',
          tabBarLabel: ({ focused, children }) => <BarLabel route="(food)" focused={focused || foodLit}>{children}</BarLabel>,
          tabBarIcon: ({ focused }) => <BarIcon route="(food)" name="food" focused={focused || foodLit} />,
        }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          // "You" since build 14 (was Progress). The route and test id stay "progress" so deep links and flows keep working.
          title: 'You',
          tabBarButtonTestID: 'tab-progress',
          tabBarLabel: ({ focused, children }) => <BarLabel route="progress" focused={focused}>{children}</BarLabel>,
          tabBarIcon: ({ focused }) => <BarIcon route="progress" name="progress" focused={focused} />,
        }}
      />
      {/* Your week: opens from the Food Week view, keeps the tab bar (MJ 20 Dec); no tab of its own. */}
      {/* Not href: null: in this expo-router that marks the tab `hidden`, and navigating to a hidden tab redirects to the first
          tab (Today). A tab with no button stays reachable and keeps the bar. */}
      <Tabs.Screen name="your-week" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }} />
    </Tabs>
  );
}

/**
 * A tab's icon: the accent mark when selected (Dark copper brand, Light Slate primary), with the short mark above it.
 * While a finger drags across the bar the drag decides what is lit and the mark is hidden (glass-tab-bar.tsx).
 */
function BarIcon({ route, name, focused }: { route: string; name: TabIconName; focused: boolean }) {
  const { colors, scheme } = useTheme();
  const drag = useTabDrag();
  const on = drag.lit ? drag.lit(route) : focused;
  return <TabIcon name={name} focused={on} mark={drag.marks} color={on ? (scheme === 'dark' ? colors.brand : colors.primary) : colors.text2} />;
}

/**
 * Caption size: bold labels, the selected one heavier and in the accent text colour. Labels stop growing at 1.4× so the
 * five always fit (iOS's own tab bar does the same); the screen reader still reads them in full. A long label
 * ("Community") shrinks a little rather than being cut off.
 */
function BarLabel({ route, focused, children }: { route: string; focused: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  const drag = useTabDrag();
  const on = drag.lit ? drag.lit(route) : focused;
  return (
    <Text maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.label, { color: on ? colors.copperText : colors.text2, fontFamily: fontFamilyFor('sans', on ? 800 : 700) }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: typeScale.caption.size.phone, marginTop: 4 },
  noInsetBar: { height: 64, paddingTop: 4, paddingBottom: 8 },
});
