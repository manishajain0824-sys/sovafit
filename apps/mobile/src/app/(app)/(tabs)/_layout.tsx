import { Tabs, useSegments } from 'expo-router';
import { StyleSheet, Text, type ColorValue } from 'react-native';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { typeScale } from '@caltracker/design-tokens';
import { TabIcon } from '@/components/tab-icons';
import { REFRESH_EXTRA_DARK } from '@/theme/dark-refresh';
import { fontFamilyFor } from '@/theme/fonts';
import { useUnreadCount } from '@/lib/use-messages';
import { useGroupUnreadCount } from '@/lib/use-groups';
import { foodDayReset } from '@/lib/food-day-reset';
import { useTheme } from '@/theme/use-theme';

/** Tab labels, like iOS's, stop growing past this text size. */
const TAB_LABEL_MAX_SCALE = 1.4;

export const unstable_settings = { initialRouteName: 'today' };

// Today is the tab group's anchor: opening the group without naming a tab (a guard redirect, a deep link into a
// tab) starts on Today, not on whichever tab the router would pick.
// Food took the Zoo's place (2026-11-07); the Zoo book is now a screen opened from Progress (zooHref()).
// 2026-11-23 theme (TH2): Today, Workouts, Community, Food, Progress (renamed You in build 14). The Coach tab is gone: the chat bubble at the top
// of Today opens the Coach screen (app/(app)/coach), and Community is a tab of its own.
export default function TabsLayout() {
  const { colors, scheme, lift } = useTheme();
  const dark = scheme === 'dark';
  // Dual theme (DT-3), both themes always: the selected icon is the accent mark (Dark copper brand, Light Slate primary) and
  // its label the accent text; the bar is the tonal step in Dark and the card colour with a hairline and faint shadow in Light.
  const iconColor = (focused: boolean, color: ColorValue) => (focused ? (dark ? colors.brand : colors.primary) : color);
  // The Coach tab is gone, so unread coach messages show on Today's icon (the chat bubble lives on Today).
  const unread = useUnreadCount() + useGroupUnreadCount();
  const bottomInset = useSafeAreaInsets().bottom;
  // Your week is a hidden tab with no button of its own: the Food tab stays lit while it is open (mockup v19 screen 5).
  const segments = useSegments() as string[];
  const foodLit = segments.includes('your-week');
  useEffect(() => foodDayReset.route(segments), [segments]);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.copperText,
        tabBarInactiveTintColor: colors.text2,
        tabBarShowLabel: true,
        // Phones without a home indicator (iPhone SE) get no bottom inset, and iOS's 49 pt bar cut the labels off under
        // the 34 pt icon pill: give it room there.
        tabBarStyle: [{ backgroundColor: dark ? REFRESH_EXTRA_DARK.tabBar : colors.card, borderTopColor: colors.divider }, lift('tabBar'), bottomInset === 0 && styles.noInsetBar],
        // Caption size: bold labels, the active one heavier. Colour comes from the tint.
        tabBarLabel: ({ focused, color, children }) => (
          // Labels stop growing at 1.4× so the five always fit (iOS's own tab bar does the same); the screen reader
          // still reads them in full. A long label ("Community") shrinks a little rather than being cut off.
          <Text maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.label, { color, fontFamily: fontFamilyFor('sans', focused ? 800 : 700) }]}>
            {children}
          </Text>
        ),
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
          tabBarIcon: ({ focused, color }) => <TabIcon name="today" focused={focused} color={iconColor(focused, color)} />,
          tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined,
          tabBarBadgeStyle: { backgroundColor: dark ? colors.primary : colors.copperText, color: colors.onPrimary },
        }}
      />
      <Tabs.Screen
        name="workouts"
        options={{
          title: 'Workouts',
          tabBarButtonTestID: 'tab-workouts',
          tabBarIcon: ({ focused, color }) => <TabIcon name="workouts" focused={focused} color={iconColor(focused, color)} />,
        }}
      />
      <Tabs.Screen
        name="community"
        options={{
          title: 'Community',
          tabBarButtonTestID: 'tab-community',
          tabBarIcon: ({ focused, color }) => <TabIcon name="community" focused={focused} color={iconColor(focused, color)} />,
        }}
      />
      {/* Food is a stack of its own ((food)/_layout.tsx): My meal plan and the Shopping list keep the tab bar (MJ, 20 Dec). */}
      <Tabs.Screen
        name="(food)"
        options={{
          title: 'Food',
          tabBarButtonTestID: 'tab-food',
          tabBarIcon: ({ focused, color }) => <TabIcon name="food" focused={focused || foodLit} color={iconColor(focused || foodLit, color)} />,
          ...(foodLit ? { tabBarLabel: ({ children }: { children: string }) => <Text maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.label, { color: colors.copperText, fontFamily: fontFamilyFor('sans', 800) }]}>{children}</Text> } : {}),
        }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          // "You" since build 14 (was Progress). The route and test id stay "progress" so deep links and flows keep working.
          title: 'You',
          tabBarButtonTestID: 'tab-progress',
          tabBarIcon: ({ focused, color }) => <TabIcon name="progress" focused={focused} color={iconColor(focused, color)} />,
        }}
      />
      {/* Your week: opens from the Food Week view, keeps the tab bar (MJ 20 Dec); no tab of its own. */}
      {/* Not href: null: in this expo-router that marks the tab `hidden`, and navigating to a hidden tab redirects to the first
          tab (Today). A tab with no button stays reachable and keeps the bar. */}
      <Tabs.Screen name="your-week" options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: typeScale.caption.size.phone, marginTop: 4 },
  noInsetBar: { height: 64, paddingTop: 4, paddingBottom: 8 },
});
