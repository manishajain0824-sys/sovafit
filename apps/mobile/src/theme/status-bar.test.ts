import { expect, it } from 'vitest';
import { revealStatusBarStyle, statusBarStyleFor } from './status-bar';

it('gives light text on Dark and dark text on Light (iOS and Android)', () => {
  expect(statusBarStyleFor('dark')).toBe('light');
  expect(statusBarStyleFor('light')).toBe('dark');
});

// The sticker reveal sits on the theme's page: fixed light text hid the clock on Android in Light (31 Dec 2026).
it('follows the theme on the Android reveal, and leaves the iPhone as it was', () => {
  expect(revealStatusBarStyle('android', 'light')).toBe('dark');
  expect(revealStatusBarStyle('android', 'dark')).toBe('light');
  expect(revealStatusBarStyle('ios', 'light')).toBe('light');
});
