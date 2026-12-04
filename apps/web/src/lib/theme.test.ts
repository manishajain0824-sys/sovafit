import { describe, expect, it } from 'vitest';
import { appearanceFromCookie, pageViewport, themeChrome, themeCookie } from './theme';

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
    expect(themeChrome('dark')).toEqual({ colorScheme: 'dark', themeColor: '#171717' });
    expect(themeChrome('light')).toEqual({ colorScheme: 'light', themeColor: '#F3E9DE' });
    expect(themeChrome('system').colorScheme).toBe('light dark');
  });

  it('lets the page reach under the status bar, so the safe-area insets are real (iPad home-screen app)', () => {
    expect(pageViewport('dark')).toEqual({ viewportFit: 'cover', ...themeChrome('dark') });
    expect(pageViewport('system', true, true)).toEqual({ viewportFit: 'cover', ...themeChrome('system', true, true) });
  });
});
