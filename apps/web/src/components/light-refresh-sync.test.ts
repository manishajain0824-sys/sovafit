// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { syncDarkRefresh, syncLightRefresh } from './light-refresh-sync';

const root = () => document.documentElement;
const clearCookies = () => {
  for (const name of ['ct-look', 'ct-look-dark', 'ct-theme']) document.cookie = `${name}=; Path=/; Max-Age=0`;
};

describe('syncLightRefresh: the light refresh switch in the browser', () => {
  beforeEach(() => {
    clearCookies();
    root().dataset.theme = 'dark';
    delete root().dataset.look;
  });
  afterEach(clearCookies);

  it('on: data-look, the paint hint, and Match my device for a coach who never picked', () => {
    syncLightRefresh(true);
    expect(root().dataset.look).toBe('refresh');
    expect(document.cookie).toContain('ct-look=refresh');
    expect(root().dataset.theme).toBe('system');
  });

  it('on: an explicit Dark (or Light) is kept', () => {
    document.cookie = 'ct-theme=dark; Path=/';
    syncLightRefresh(true);
    expect(root().dataset.look).toBe('refresh');
    expect(root().dataset.theme).toBe('dark');
  });

  it('off: clears a stale hint and goes back to Dark', () => {
    document.cookie = 'ct-look=refresh; Path=/';
    root().dataset.look = 'refresh';
    root().dataset.theme = 'system';
    syncLightRefresh(false);
    expect(root().dataset.look).toBeUndefined();
    expect(document.cookie).not.toContain('ct-look=refresh');
    expect(root().dataset.theme).toBe('dark');
  });

  it('off: a saved Match my device stays', () => {
    document.cookie = 'ct-theme=system; Path=/';
    root().dataset.theme = 'system';
    syncLightRefresh(false);
    expect(root().dataset.theme).toBe('system');
  });
});

describe('syncDarkRefresh: the dark refresh switch, separate from the light one', () => {
  beforeEach(() => {
    clearCookies();
    root().dataset.theme = 'dark';
    delete root().dataset.look;
    delete root().dataset.lookDark;
  });
  afterEach(clearCookies);

  it('on: data-look-dark and its paint hint; the light look and the appearance are left alone', () => {
    syncDarkRefresh(true);
    expect(root().dataset.lookDark).toBe('refresh');
    expect(document.cookie).toContain('ct-look-dark=refresh');
    expect(root().dataset.look).toBeUndefined();
    expect(root().dataset.theme).toBe('dark');
  });

  it('off: clears a stale hint', () => {
    document.cookie = 'ct-look-dark=refresh; Path=/';
    root().dataset.lookDark = 'refresh';
    syncDarkRefresh(false);
    expect(root().dataset.lookDark).toBeUndefined();
    expect(document.cookie).not.toContain('ct-look-dark=refresh');
  });
});
