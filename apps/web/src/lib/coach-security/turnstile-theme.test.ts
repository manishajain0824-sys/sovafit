import { describe, expect, it } from 'vitest';
import { siteTurnstileTheme } from './turnstile-theme';

describe('siteTurnstileTheme', () => {
  it('follows the Light/Dark choice pinned on the page', () => {
    expect(siteTurnstileTheme('dark', false)).toBe('dark');
    expect(siteTurnstileTheme('light', true)).toBe('light');
  });
  it('falls back to the device setting when nothing is pinned', () => {
    expect(siteTurnstileTheme(null, true)).toBe('dark');
    expect(siteTurnstileTheme(null, false)).toBe('light');
    expect(siteTurnstileTheme('', true)).toBe('dark');
  });
});
