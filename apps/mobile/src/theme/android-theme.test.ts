import { describe, expect, it } from 'vitest';
import { choiceNeedsRestart, colorFor, darkRefreshStep, followPhoneNow, schemeOf, startThemeFor } from './android-theme';

describe('Android start-up theme', () => {
  it('draws the chosen theme, or the phone’s with Match my phone', () => {
    expect(schemeOf('dark', 'light')).toBe('dark');
    expect(schemeOf('light', 'dark')).toBe('light');
    expect(schemeOf('system', 'dark')).toBe('dark');
    expect(schemeOf('system', null)).toBe('light');
  });
  it('reads the saved choice (junk or nothing is Match my phone) and the dark refresh answer', () => {
    expect(startThemeFor({ storedChoice: null, phone: 'dark', storedDarkRefresh: null, darkEveryone: false })).toEqual({ choice: 'system', scheme: 'dark', darkRefresh: false });
    expect(startThemeFor({ storedChoice: 'neon', phone: 'light', storedDarkRefresh: '0', darkEveryone: false })).toEqual({ choice: 'system', scheme: 'light', darkRefresh: false });
    expect(startThemeFor({ storedChoice: 'light', phone: 'dark', storedDarkRefresh: '1', darkEveryone: false })).toEqual({ choice: 'light', scheme: 'light', darkRefresh: true });
    expect(startThemeFor({ storedChoice: 'dark', phone: 'light', storedDarkRefresh: null, darkEveryone: true }).darkRefresh).toBe(true);
  });
});

describe('Android colours', () => {
  const light = { scheme: 'light', darkRefresh: false } as const;
  const dark = { scheme: 'dark', darkRefresh: false } as const;
  const darkRefreshed = { scheme: 'dark', darkRefresh: true } as const;
  it('Light: the refreshed light value while it is rolled out to everyone, else today’s', () => {
    expect(colorFor(light, true, '#L', '#D', '#RL', '#RD')).toBe('#RL');
    expect(colorFor(light, false, '#L', '#D', '#RL', '#RD')).toBe('#L');
    expect(colorFor(light, true, '#L', '#D')).toBe('#L');
  });
  it('Dark: today’s dark value, or the dark refresh’s while its gate is on (the light refresh never applies)', () => {
    expect(colorFor(dark, true, '#L', '#D', '#RL', '#RD')).toBe('#D');
    expect(colorFor(darkRefreshed, true, '#L', '#D', '#RL', '#RD')).toBe('#RD');
    expect(colorFor(darkRefreshed, true, '#L', '#D', '#RL')).toBe('#D');
  });
});

describe('Android theme changes restart the app’s code', () => {
  it('an Appearance choice restarts only when it draws another theme', () => {
    expect(choiceNeedsRestart({ scheme: 'light' }, 'dark', 'light')).toBe(true);
    expect(choiceNeedsRestart({ scheme: 'light' }, 'light', 'dark')).toBe(false);
    expect(choiceNeedsRestart({ scheme: 'dark' }, 'system', 'dark')).toBe(false);
    expect(choiceNeedsRestart({ scheme: 'dark' }, 'system', 'light')).toBe(true);
  });
  it('asks to follow the phone only with Match my phone and when it differs', () => {
    const start = { scheme: 'light' } as const;
    expect(followPhoneNow({ choice: 'system', phone: 'dark', start })).toBe(true);
    expect(followPhoneNow({ choice: 'system', phone: 'light', start })).toBe(false);
    expect(followPhoneNow({ choice: 'light', phone: 'dark', start })).toBe(false);
  });
  it('the dark refresh: saves every new answer, asks for a restart only to turn it on in Dark', () => {
    const dark = { scheme: 'dark', darkRefresh: false } as const;
    expect(darkRefreshStep({ on: true, saved: false, start: dark })).toEqual({ save: true, restart: true });
    expect(darkRefreshStep({ on: true, saved: false, start: { scheme: 'light', darkRefresh: false } })).toEqual({ save: true, restart: false });
    // Already drawn with it: nothing to restart; the brief "no" while the answer loads is saved but never restarts.
    expect(darkRefreshStep({ on: true, saved: true, start: { scheme: 'dark', darkRefresh: true } })).toEqual({ save: false, restart: false });
    expect(darkRefreshStep({ on: false, saved: true, start: { scheme: 'dark', darkRefresh: true } })).toEqual({ save: true, restart: false });
  });
});
