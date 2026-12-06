import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { statusBarStyleFor } from '@/theme/status-bar';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** Progress's section screens (Strength, Body, Personal bests, Consistency, Food), opened from the Progress tab's tiles. */
export default function ProgressDetailLayout() {
  const { scheme } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, fullScreenGestureEnabled: true, contentStyle: { backgroundColor: palette.bg }, statusBarStyle: statusBarStyleFor(scheme, Platform.OS) }}
    />
  );
}
