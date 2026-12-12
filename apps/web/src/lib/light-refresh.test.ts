import { colors } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { LIGHT_REFRESH_EVERYONE, REFRESH_TOKENS, lightRefreshCss, lightRefreshOn, lookCookie, lookOnFromCookie } from './light-refresh';
import { appearanceFromCookie, defaultAppearance, hasSavedAppearance } from './theme';

describe('light refresh switch', () => {
  it('is for internal accounts only until rolled out', () => {
    expect(LIGHT_REFRESH_EVERYONE).toBe(false);
    expect(lightRefreshOn({ everyone: false, internal: true })).toBe(true);
    expect(lightRefreshOn({ everyone: false, internal: false })).toBe(false);
    expect(lightRefreshOn({ everyone: true, internal: false })).toBe(true);
  });

  it('the paint hint cookie', () => {
    expect(lookOnFromCookie('refresh')).toBe(true);
    expect(lookOnFromCookie(undefined)).toBe(false);
    expect(lookOnFromCookie('1')).toBe(false);
    expect(lookCookie(true)).toMatch(/^ct-look=refresh; Path=\/; Max-Age=\d+; SameSite=Lax$/);
    expect(lookCookie(false)).toContain('Max-Age=0');
  });

  it('default appearance: Dark, or Match my device while on; a saved choice always wins', () => {
    expect(defaultAppearance(false)).toBe('dark');
    expect(defaultAppearance(true)).toBe('system');
    expect(appearanceFromCookie(undefined)).toBe('dark');
    expect(appearanceFromCookie(undefined, 'refresh')).toBe('system');
    expect(appearanceFromCookie('dark', 'refresh')).toBe('dark');
    expect(appearanceFromCookie('light', undefined)).toBe('light');
    expect(hasSavedAppearance('system')).toBe(true);
    expect(hasSavedAppearance(undefined)).toBe(false);
  });
});

describe('light refresh CSS', () => {
  const css = lightRefreshCss();

  it('applies only under data-look="refresh", in Light or a light device', () => {
    expect(css.startsWith(':root[data-look="refresh"][data-theme="light"]{')).toBe(true);
    expect(css).toContain('@media (prefers-color-scheme: light){:root[data-look="refresh"][data-theme="system"]{');
    expect(css).not.toContain('data-theme="dark"');
  });

  it('carries the Moonstone palette (the theme roles themselves are the shared tokens now, so only the --ctx hooks differ)', () => {
    expect(REFRESH_TOKENS).toEqual({});
    expect(colors.light.bg).toBe('#F0F0ED');
    expect(colors.light.card).toBe('#FFFFFF');
    expect(colors.light.primary).toBe('#4E6275');
    expect(css).toContain('--ctx-primary-big:#4E6275;');
    expect(css).toContain('--ctx-elevated:#FFFFFF;');
    expect(css).toContain('--ctx-feature:#292D32;');
  });

  it('keeps Done green and every other unchanged token out', () => {
    expect(REFRESH_TOKENS.success).toBeUndefined();
    expect(REFRESH_TOKENS.successText).toBeUndefined();
    expect(REFRESH_TOKENS.error).toBeUndefined();
    for (const [k, v] of Object.entries(REFRESH_TOKENS)) expect(v).not.toBe(colors.light[k as keyof typeof colors.light]);
  });

  it('overrides no shared theme token (DT-1: the refresh is the shared palette)', () => {
    expect(Object.keys(REFRESH_TOKENS)).toHaveLength(0);
  });
});
