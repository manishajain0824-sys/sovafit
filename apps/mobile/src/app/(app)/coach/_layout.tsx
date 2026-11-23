import { Stack } from 'expo-router';
import { palette } from '@/theme/theme';

// The Coach screen (opened from Today's chat bubble): the coach's profile first, the chat on top of it. A tapped message
// push opens /coach/chat with the profile underneath, so Back always lands on the profile, and Back from there on Today.
export const unstable_settings = { initialRouteName: 'index' };

export default function CoachLayout() {
  return <Stack screenOptions={{ headerShown: false, fullScreenGestureEnabled: true, contentStyle: { backgroundColor: palette.bg } }} />;
}
