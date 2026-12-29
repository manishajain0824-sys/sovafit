import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';
import { oldLinkTarget, shellTitle } from '@/app/(coach-shell)/client-shell/old-links';
import { CLIENT_SHELL_PATH, CLIENT_SHELL_REWRITES, clientShellRoute } from './client-shell-paths';
import { LOG_SHELL_PATH, LOG_SHELL_REWRITES } from './log-shell-paths';
import { SHELL_PAGES, shellPageAsset, shellPathOf } from './static-pages';

const ID = '3f2b8c1e-5d4a-4b6f-9e21-0a7c6d5e4f3b';
const get = (url: string, headers: Record<string, string> = {}, method = 'GET') => new Request(url, { method, headers });

describe('clientShellRoute: which addresses are the client page', () => {
  it('the Overview, every tab, and one form', () => {
    expect(clientShellRoute(`/clients/${ID}`)).toEqual({ clientId: ID, tab: null, formId: null });
    for (const tab of ['training', 'metrics', 'limitations', 'food', 'nutrition', 'documents', 'forms', 'settings', 'body'] as const) {
      expect(clientShellRoute(`/clients/${ID}/${tab}`)).toEqual({ clientId: ID, tab, formId: null });
    }
    expect(clientShellRoute(`/clients/${ID}/forms/abc`)).toEqual({ clientId: ID, tab: 'forms', formId: 'abc' });
  });
  it('never the other client pages (still rendered by Next.js), a non-uuid, or a trailing slash', () => {
    for (const path of [
      '/clients',
      '/clients/choose-active',
      '/clients/not-a-uuid',
      `/clients/${ID}/`,
      `/clients/${ID}/log/${ID}`,
      `/clients/${ID}/logs/${ID}`,
      `/clients/${ID}/workouts/${ID}`,
      `/clients/${ID}/assessments/${ID}`,
      `/clients/${ID}/metrics/body/weight`,
      `/clients/${ID}/metrics/strength/${ID}`,
      `/clients/${ID}/training/x`,
      `/clients/${ID}/forms/a/b`,
      `/clients/${ID}/nope`,
      '/client-shell',
    ]) {
      expect(clientShellRoute(path), path).toBeNull();
    }
  });
});

describe('next.config.ts rewrites', () => {
  it('are exactly CLIENT_SHELL_REWRITES then LOG_SHELL_REWRITES (the log page\'s shell), after real pages', async () => {
    const rules = await nextConfig.rewrites!();
    expect(Array.isArray(rules)).toBe(false);
    if (Array.isArray(rules)) return;
    expect(rules.beforeFiles).toEqual([]);
    expect(rules.afterFiles).toEqual([...CLIENT_SHELL_REWRITES, ...LOG_SHELL_REWRITES].map((r) => ({ ...r })));
  });
});

describe('worker.ts serves the client page shell', () => {
  const asset = { asset: `cdn-cgi/_sovafit_static${CLIENT_SHELL_PATH}.json` };
  it('is a SHELL_PAGES page', () => {
    expect(SHELL_PAGES).toContain(CLIENT_SHELL_PATH);
    expect(shellPathOf(`/clients/${ID}/training`)).toBe(CLIENT_SHELL_PATH);
    expect(shellPathOf('/clients/choose-active')).toBeNull();
  });
  it('for a plain load of any client page address, any query', () => {
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${ID}`), {}, true)).toEqual(asset);
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${ID}/training?view=month&from=2026-12-01`), {}, true)).toEqual(asset);
    expect(shellPageAsset(get(`https://test.sovafit.app/clients/${ID}/forms/${ID}`), {}, true)).toEqual(asset);
  });
  it('signed out: sign-in; navigations, actions, the old host and other pages: Next.js', () => {
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${ID}/food`), {}, false)).toEqual({ redirect: `https://coach.sovafit.app/sign-in?next=%2Fclients%2F${ID}%2Ffood` });
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${ID}`, { rsc: '1' }), {}, true)).toBeNull();
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${ID}`, { 'next-action': 'x' }, 'POST'), {}, true)).toBeNull();
    expect(shellPageAsset(get(`https://staging.sovafit.app/clients/${ID}`), {}, true)).toBeNull();
    // A logged workout is its own shell (lib/log-shell-paths.ts), never the client page's.
    expect(shellPageAsset(get(`https://coach.sovafit.app/clients/${ID}/logs/${ID}`), {}, true)).toEqual({ asset: `cdn-cgi/_sovafit_static${LOG_SHELL_PATH}.json` });
    expect(shellPageAsset(get('https://coach.sovafit.app/clients/choose-active'), {}, true)).toBeNull();
  });
});

describe('old client links', () => {
  const at = (path: string, query = '') => oldLinkTarget(clientShellRoute(path)!, new URLSearchParams(query));
  it('land on the tab they meant, query kept', () => {
    expect(at(`/clients/${ID}`, 'scan=1')).toBe(`/clients/${ID}/metrics?scan=1`);
    expect(at(`/clients/${ID}`, 'assign=1')).toBe(`/clients/${ID}/training`);
    expect(at(`/clients/${ID}`, 'month=2026-11&x=1')).toBe(`/clients/${ID}/training?month=2026-11`);
    expect(at(`/clients/${ID}`, 'view=week&from=2026-12-01')).toBe(`/clients/${ID}/training?view=week&from=2026-12-01`);
    expect(at(`/clients/${ID}/body`, 'scan=1')).toBe(`/clients/${ID}/metrics?scan=1`);
  });
  it('leave current addresses alone', () => {
    expect(at(`/clients/${ID}`)).toBeNull();
    expect(at(`/clients/${ID}`, 'sheet=remove-x')).toBeNull();
    expect(at(`/clients/${ID}/training`, 'view=week')).toBeNull();
  });
});

describe('shellTitle', () => {
  const client = { id: ID, name: 'Maya Patel', firstName: 'Maya', removedAt: null };
  it('names the tab and client as the server pages did', () => {
    expect(shellTitle(null, client)).toBe('Maya Patel · Clients · Sovafit');
    expect(shellTitle('training', client)).toBe('Training · Maya Patel · Clients · Sovafit');
    expect(shellTitle('limitations', client)).toBe('Limitations & injuries · Maya Patel · Clients · Sovafit');
    expect(shellTitle('food', undefined)).toBeNull();
  });
});
