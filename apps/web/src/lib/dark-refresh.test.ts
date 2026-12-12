import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { colors } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import {
  DARK_REFRESH_EVERYONE,
  DARK_REFRESH_EXTRA,
  DARK_REFRESH_TOKENS,
  DARK_SIDEBAR,
  DARK_SIDEBAR_EDGE,
  clearLookHints,
  darkLookCookie,
  darkLookOnFromCookie,
  darkRefreshCss,
  darkRefreshOn,
} from './dark-refresh';
import { lightRefreshCss } from './light-refresh';
import { themeChrome } from './theme';

describe('dark refresh switch (its own, beside the light refresh\'s)', () => {
  it('is for internal accounts only until rolled out', () => {
    expect(DARK_REFRESH_EVERYONE).toBe(false);
    expect(darkRefreshOn({ everyone: false, internal: true })).toBe(true);
    expect(darkRefreshOn({ everyone: false, internal: false })).toBe(false);
    expect(darkRefreshOn({ everyone: true, internal: false })).toBe(true);
  });

  it('the paint hint cookie', () => {
    expect(darkLookOnFromCookie('refresh')).toBe(true);
    expect(darkLookOnFromCookie(undefined)).toBe(false);
    expect(darkLookCookie(true)).toMatch(/^ct-look-dark=refresh; Path=\/; Max-Age=\d+; SameSite=Lax$/);
    expect(darkLookCookie(false)).toContain('Max-Age=0');
  });
});

describe('dark refresh CSS', () => {
  const css = darkRefreshCss();

  it('applies only under data-look-dark="refresh", in Dark or a dark device', () => {
    expect(css.startsWith(':root[data-look-dark="refresh"][data-theme="dark"]{')).toBe(true);
    expect(css).toContain('@media (prefers-color-scheme: dark){:root[data-look-dark="refresh"][data-theme="system"]{');
    expect(css).not.toContain('[data-look="refresh"]');
    expect(css).not.toContain('data-theme="light"');
    expect(css).not.toContain('prefers-color-scheme: light');
  });

  it('carries the Sumi Copper palette (the theme roles themselves are the shared tokens now, so only the --ctx hooks differ)', () => {
    expect(DARK_REFRESH_TOKENS).toEqual({});
    expect(colors.dark.bg).toBe('#17191B');
    expect(colors.dark.card).toBe('#232527');
    expect(colors.dark.primary).toBe('#E27D3D');
    expect(colors.dark.onPrimary).toBe('#17191B');
    expect(css).toContain('--ctx-elevated:#2C2E30;');
    expect(css).toContain('--ctx-primary-big:#E27D3D;');
    expect(css).toContain('--ctx-primary-pressed:#8E5030;');
    expect(css).toContain('--ctx-selected-ring:inset 0 0 0 1px #E27D3D;');
  });

  it('keeps the sidebar and its edge as two tokens (sidebar, phone tab bar)', () => {
    expect(DARK_SIDEBAR).toBe('#1D1F21');
    expect(DARK_SIDEBAR_EDGE).toBe('#2C2E30');
    expect(DARK_REFRESH_EXTRA.sidebar).toBe(DARK_SIDEBAR);
    expect(DARK_REFRESH_EXTRA['tab-bar']).toBe(DARK_SIDEBAR);
    expect(DARK_REFRESH_EXTRA['sidebar-edge']).toBe(DARK_SIDEBAR_EDGE);
    expect(DARK_REFRESH_EXTRA['tab-bar-edge']).toBe(DARK_SIDEBAR_EDGE);
  });

  it('overrides no shared theme token (DT-1: the refresh is the shared palette)', () => {
    for (const [k, v] of Object.entries(DARK_REFRESH_TOKENS)) expect(v).not.toBe(colors.dark[k as keyof typeof colors.dark]);
  });

  it('no glow, gradients or glass', () => {
    expect(css).not.toMatch(/gradient|blur\(|backdrop/);
  });

  it('leaves the light refresh alone', () => {
    expect(lightRefreshCss()).not.toContain('data-theme="dark"');
  });

  it('browser bar: Obsidian with or without the dark look', () => {
    expect(themeChrome('dark', false, true).themeColor).toBe('#17191B');
    expect(themeChrome('dark', true, false).themeColor).toBe('#17191B');
    expect(themeChrome('dark').themeColor).toBe('#17191B');
  });
});

describe('sign-outs clear both looks\' paint hints', () => {
  it('clearLookHints deletes ct-look and ct-look-dark', () => {
    const deleted: string[] = [];
    clearLookHints({ delete: (name: string) => deleted.push(name) });
    expect(deleted).toEqual(['ct-look', 'ct-look-dark']);
  });

  // Every place that ends this browser's session: the coach's own sign-out, Sign out everywhere, the stale-session page
  // and the two forced sign-outs of the code / passkey checks.
  it.each([
    'app/auth/sign-out/route.ts',
    'app/(coach)/profile/security-actions.ts',
    'app/security/signed-out/route.ts',
    'app/security/actions.ts',
    'app/security/check/route.ts',
  ])('%s calls clearLookHints', (file) => {
    expect(readFileSync(join(__dirname, '..', file), 'utf8')).toContain('clearLookHints(');
  });
});
