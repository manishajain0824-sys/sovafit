import { describe, expect, it } from 'vitest';
import { COACH_VIEWPORT, appearanceFromCookie, themeChrome, themeCookie } from './theme';

describe('coach site appearance', () => {
  it('starts dark when nothing is saved or the cookie is junk', () => {
    expect(appearanceFromCookie(undefined)).toBe('dark');
    expect(appearanceFromCookie('purple')).toBe('dark');
  });

  it('reads a saved choice', () => {
    expect(appearanceFromCookie('light')).toBe('light');
    expect(appearanceFromCookie('system')).toBe('system');
  });

  it('saves for a year on the whole site', () => {
    expect(themeCookie('light')).toBe('ct-theme=light; Path=/; Max-Age=31536000; SameSite=Lax');
  });

  it('gives the browser chrome the page background', () => {
    expect(themeChrome('dark')).toEqual({ colorScheme: 'dark', themeColor: '#17191B' });
    expect(themeChrome('light')).toEqual({ colorScheme: 'light', themeColor: '#F0F0ED' });
    expect(themeChrome('system').colorScheme).toBe('light dark');
  });

  it('lets coach pages reach under the status bar, so the safe-area insets are real (iPad home-screen app)', () => {
    expect(COACH_VIEWPORT).toEqual({ viewportFit: 'cover' });
    // The chrome colours (root layout) say nothing about it: public pages keep Safari's own notch margins.
    expect(themeChrome('dark')).not.toHaveProperty('viewportFit');
  });
});
