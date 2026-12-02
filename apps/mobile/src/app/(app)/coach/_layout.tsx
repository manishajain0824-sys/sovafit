import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { statusBarStyleFor } from '@/theme/status-bar';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// The coach area (build 13, chat first): the chat is the root, opened from Today's chat bubble or a tapped message push;
// the Coach screen (profile) is pushed on top of it from the chat header. Back from the Coach screen lands on the chat,
// Back from the chat on Today. Opening /coach directly still keeps the chat underneath it. Rules: lib/coach-nav.ts.
export const unstable_settings = { initialRouteName: 'chat' };

export default function CoachLayout() {
  const { scheme } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, fullScreenGestureEnabled: true, contentStyle: { backgroundColor: palette.bg }, statusBarStyle: statusBarStyleFor(scheme, Platform.OS) }}
    />
  );
}
