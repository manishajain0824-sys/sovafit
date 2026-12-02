import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { statusBarStyleFor } from '@/theme/status-bar';
import { useTheme } from '@/theme/use-theme';

export const unstable_settings = { initialRouteName: 'sign-in' };

export default function AuthLayout() {
  const { scheme } = useTheme();
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: statusBarStyleFor(scheme, Platform.OS) }} />;
}
