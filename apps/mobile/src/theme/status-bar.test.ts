import { expect, it } from 'vitest';
import { statusBarStyleFor } from './status-bar';

it('gives light text on Dark and dark text on Light on iOS', () => {
  expect(statusBarStyleFor('dark', 'ios')).toBe('light');
  expect(statusBarStyleFor('light', 'ios')).toBe('dark');
});

it('keeps dark text on Android, which draws the light theme only', () => {
  expect(statusBarStyleFor('dark', 'android')).toBe('dark');
  expect(statusBarStyleFor('light', 'android')).toBe('dark');
});
