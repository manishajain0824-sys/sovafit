import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';
import { LOG_SHELL_PATH, LOG_SHELL_REWRITES, logShellRoute } from './log-shell-paths';
import { SHELL_PAGES, shellPageAsset, shellPathOf } from './static-pages';

const C = '3f2b8c1e-5d4a-4b6f-9e21-0a7c6d5e4f3b';
const L = 'a0b1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c4d';
const get = (url: string, headers: Record<string, string> = {}, method = 'GET') => new Request(url, { method, headers });

describe('logShellRoute: which addresses are a log page', () => {
  it('/clients/<uuid>/logs/<uuid>', () => {
    expect(logShellRoute(`/clients/${C}/logs/${L}`)).toEqual({ clientId: C, logId: L });
    expect(logShellRoute(`/clients/${C.toUpperCase()}/logs/${L}`)).toEqual({ clientId: C.toUpperCase(), logId: L });
  });
  it('never another page, a non-uuid, or a trailing slash', () => {
    for (const path of [
      '/clients',
      `/clients/${C}`,
      `/clients/${C}/training`,
      `/clients/${C}/log/${L}`,
      `/clients/${C}/logs`,
      `/clients/${C}/logs/nope`,
      `/clients/nope/logs/${L}`,
      `/clients/${C}/logs/${L}/`,
      `/clients/${C}/logs/${L}/x`,
      LOG_SHELL_PATH,
    ]) {
      expect(logShellRoute(path), path).toBeNull();
    }
  });
});

describe('next.config.ts rewrites', () => {
  it('include LOG_SHELL_REWRITES, after real pages', async () => {
    const rules = await nextConfig.rewrites!();
    expect(Array.isArray(rules)).toBe(false);
    if (Array.isArray(rules)) return;
    expect(rules.beforeFiles).toEqual([]);
    expect(rules.afterFiles).toEqual(expect.arrayContaining(LOG_SHELL_REWRITES.map((r) => ({ ...r }))));
  });
});

describe('worker.ts serves the log page shell', () => {
  const asset = { asset: `cdn-cgi/_sovafit_static${LOG_SHELL_PATH}.json` };
  it('is a SHELL_PAGES page', () => {
    expect(SHELL_PAGES).toContain(LOG_SHELL_PATH);
    expect(shellPathOf(`/clients/${C}/logs/${L}`)).toBe(LOG_SHELL_PATH);
    expect(shellPathOf(`/clients/${C}/log/${L}`)).toBeNull();
  });
  it('for a plain load of any log address, any query', () => {
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${C}/logs/${L}`), {}, true)).toEqual(asset);
    expect(shellPageAsset(get(`https://test.sovafit.app/clients/${C}/logs/${L}?award=1`), {}, true)).toEqual(asset);
  });
  it('signed out: sign-in; navigations, actions, the old host and other pages: Next.js', () => {
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${C}/logs/${L}`), {}, false)).toEqual({ redirect: `https://coach.sovafit.app/sign-in?next=%2Fclients%2F${C}%2Flogs%2F${L}` });
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${C}/logs/${L}`, { rsc: '1' }), {}, true)).toBeNull();
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${C}/logs/${L}`, { 'next-action': 'x' }, 'POST'), {}, true)).toBeNull();
    expect(shellPageAsset(get(`https://staging.sovafit.app/clients/${C}/logs/${L}`), {}, true)).toBeNull();
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${C}/logs/nope`), {}, true)).toBeNull();
  });
});
