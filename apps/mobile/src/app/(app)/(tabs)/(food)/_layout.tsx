import { Stack } from 'expo-router';
import { statusBarStyleFor } from '@/theme/status-bar';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// The Food tab's own stack (MJ, 20 Dec, Q3): My meal plan, the Shopping list and the plan's other screens open inside
// the tab, so the bottom tab bar stays, and Back goes back within Food. The group name keeps every link as it was
// (/food, /meal-plan, /meal-plan/shopping …). A deep link to a plan screen starts the stack on the Food screen.
// The logging sheets (food/add, search, scan …), recipes and coach meals are NOT here: they stay in the outer (app) stack, presented over the
// tabs, since Today, Community and the coach open them too: there they show over the tabs and Back returns to the tab
// they were opened from (PR 734 review).
export const unstable_settings = { initialRouteName: 'food' };

export default function FoodStackLayout() {
  const { scheme } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, fullScreenGestureEnabled: true, contentStyle: { backgroundColor: palette.bg }, statusBarStyle: statusBarStyleFor(scheme) }}>
      <Stack.Screen name="food" />
      <Stack.Screen name="meal-plan/index" />
      <Stack.Screen name="meal-plan/shopping" />
      {/* Swap sheet: at most 90% of the screen (mockup v19 screen 3, Sheet rules); the grabber is drawn inside. */}
      <Stack.Screen name="meal-plan/swap" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.9], sheetGrabberVisible: false, sheetCornerRadius: 28 }} />
      <Stack.Screen name="meal-plan/from-plan" options={{ presentation: 'modal' }} />
      <Stack.Screen name="meal-plan/pick" />
      <Stack.Screen name="meal-plan/review" />
    </Stack>
  );
}
