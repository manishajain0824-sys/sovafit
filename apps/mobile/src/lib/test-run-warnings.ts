// Test runs only: hides React Native's bar at the bottom of a development build ("Open debugger to view warnings"). It
// lies over the bottom buttons and takes the taps of the Maestro flows.
//
// On only when BOTH hold: a development build, and EXPO_PUBLIC_E2E=1, which only scripts/mobile-e2e.sh and scripts like
// it set. A release build has no such bar and does nothing here. Warnings and console errors still go to the Metro log,
// and an uncaught error still opens React Native's full red screen (LogBox.ignoreAllLogs hides only the bar).
import { LogBox } from 'react-native';

export function hidesWarningsBar({ dev, e2e }: { dev: boolean; e2e: string | undefined }): boolean {
  return dev && e2e === '1';
}

if (hidesWarningsBar({ dev: __DEV__, e2e: process.env.EXPO_PUBLIC_E2E as string | undefined })) LogBox.ignoreAllLogs();
