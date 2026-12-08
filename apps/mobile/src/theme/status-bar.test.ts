import { expect, it } from 'vitest';
import { statusBarStyleFor } from './status-bar';

it('gives light text on Dark and dark text on Light (iOS and Android)', () => {
  expect(statusBarStyleFor('dark')).toBe('light');
  expect(statusBarStyleFor('light')).toBe('dark');
});
