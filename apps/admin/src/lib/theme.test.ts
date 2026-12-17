import { describe, expect, it } from 'vitest';
import { adminTokenCss, parseTheme, THEME_COOKIE, themeCookie } from './theme';

describe('parseTheme', () => {
  it('keeps the three choices', () => {
    expect(['light', 'dark', 'system'].map(parseTheme)).toEqual(['light', 'dark', 'system']);
  });
  it('falls back to the phone or computer setting', () => {
    expect(parseTheme(undefined)).toBe('system');
    expect(parseTheme('"><script>')).toBe('system');
  });
});

describe('themeCookie', () => {
  it('is a year-long, same-site cookie for the whole site', () => {
    expect(themeCookie('dark')).toBe(`${THEME_COOKIE}=dark; Path=/; Max-Age=31536000; SameSite=Lax`);
  });
});

describe('adminTokenCss', () => {
  const css = adminTokenCss();
  it('has light as the base', () => expect(css.startsWith(':root{')).toBe(true));
  it('swaps every token for dark, not only the colours', () => {
    const dark = css.slice(css.indexOf(':root[data-theme="dark"]{'));
    for (const name of ['--ct-bg:', '--ct-card:', '--ct-surface-sidebar:', '--ct-shadow-md:', '--ct-card-edge:', 'color-scheme:dark']) expect(dark).toContain(name);
  });
  it('follows the computer setting for "system"', () => {
    expect(css).toContain('@media (prefers-color-scheme: dark){:root[data-theme="system"]{');
  });
});
