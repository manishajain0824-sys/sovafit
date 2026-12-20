import { Stack } from 'expo-router';
import { statusBarStyleFor } from '@/theme/status-bar';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// The Food tab's own stack (MJ, 20 Dec, Q3): the plan screens, Shopping list, recipes and coach meals open inside
// the tab, so the bottom tab bar stays, and Back goes back within Food. The group name keeps every link as it was
// (/food, /meal-plan, /meal-plan/shopping …). A deep link to a plan screen starts the stack on the Food screen.
// The logging sheets (food/add, search, scan …) are NOT here: they stay in the outer (app) stack, presented over the
// tabs, so a sheet opened from Today closes back to Today (PR 734 review).
export const unstable_settings = { initialRouteName: 'food' };

export default function FoodStackLayout() {
  const { scheme } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, fullScreenGestureEnabled: true, contentStyle: { backgroundColor: palette.bg }, statusBarStyle: statusBarStyleFor(scheme) }}>
      <Stack.Screen name="food" />
      <Stack.Screen name="recipes/index" />
      <Stack.Screen name="recipes/[id]" />
      <Stack.Screen name="recipes/edit" />
      <Stack.Screen name="coach-meals/index" />
      <Stack.Screen name="coach-meals/[id]" />
      <Stack.Screen name="meal-plan/index" />
      <Stack.Screen name="meal-plan/shopping" />
      <Stack.Screen name="meal-plan/swap" options={{ presentation: 'modal' }} />
      <Stack.Screen name="meal-plan/from-plan" options={{ presentation: 'modal' }} />
      <Stack.Screen name="meal-plan/pick" />
      <Stack.Screen name="meal-plan/review" />
    </Stack>
  );
}
