// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The hook around gate.ts: a refused gate leaves the page (location.replace, so Back doesn't return to it), a coach
// stays, and nothing of the page shows while it checks.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = { claims: null as Record<string, unknown> | null, vouchStatus: 200, vouchBody: {} as unknown, sessionOk: false };
vi.mock('@/lib/supabase/client', () => ({
  createBrowserSupabase: () => {
    const b = {
      select: () => b,
      eq: () => b,
      in: () => b,
      order: () => b,
      limit: () => Promise.resolve({ data: [{ workspace_id: 'ws1', workspaces: { name: 'Gym' } }], error: null }),
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
    };
    return {
      auth: { getSession: () => Promise.resolve({ data: { session: null } }), getClaims: () => Promise.resolve(state.claims ? { data: { claims: state.claims }, error: null } : { data: null, error: new Error('none') }) },
      from: () => b,
      rpc: () => Promise.resolve({ data: state.sessionOk, error: null }),
    };
  },
}));

import { shellRefreshedCoach } from './refresh-coach';
import { useCoachGate } from './use-coach';

const replace = vi.fn();
const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(state.vouchBody), { status: state.vouchStatus })));
let root: Root;
let container: HTMLDivElement;
let seen: string[];

function Probe() {
  const gate = useCoachGate();
  seen.push(gate.kind);
  return createElement('p', null, gate.kind === 'ready' ? `coach ${gate.coach.userId}` : gate.kind);
}

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

beforeEach(() => {
  seen = [];
  window.sessionStorage.clear();
  replace.mockReset();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(window, 'location', { configurable: true, value: { pathname: '/activity', search: '?page=2', replace } });
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('useCoachGate', () => {
  it('signed out: leaves for /sign-in and never shows the page', async () => {
    state.claims = null;
    act(() => root.render(createElement(Probe)));
    await flush();
    expect(replace).toHaveBeenCalledWith('/sign-in?next=%2Factivity%3Fpage%3D2');
    expect(seen.every((k) => k === 'checking')).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('not secure (vouch refused): leaves for /security, coming back to this page', async () => {
    state.claims = { sub: 'u1', session_id: 's1' };
    state.vouchStatus = 403;
    state.vouchBody = { ok: false, error: 'not_secure' };
    act(() => root.render(createElement(Probe)));
    await flush();
    expect(fetchMock).toHaveBeenCalledWith('/api/vouch', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
    expect(replace).toHaveBeenCalledWith('/security?next=%2Factivity%3Fpage%3D2');
    expect(container.textContent).toBe('checking');
  });
  it('a second trip to /security within a minute shows "Try again" instead of looping', async () => {
    state.claims = { sub: 'u1', session_id: 's1' };
    state.vouchStatus = 403;
    state.vouchBody = { ok: false, error: 'not_secure' };
    act(() => root.render(createElement(Probe)));
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    root = createRoot(container);
    act(() => root.render(createElement(Probe)));
    await flush();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('error');
  });
  it('vouched: the coach, and no redirect', async () => {
    state.claims = { sub: 'u1', session_id: 's1' };
    state.vouchStatus = 200;
    state.vouchBody = { ok: true, expiresAt: new Date(Date.now() + 3600_000).toISOString() };
    act(() => root.render(createElement(Probe)));
    await flush();
    expect(replace).not.toHaveBeenCalled();
    expect(container.textContent).toBe('coach u1');
  });
  it('the coach’s own units changed: read again with the page left up, also when that read fails', async () => {
    state.claims = { sub: 'u1', session_id: 's1' };
    state.vouchStatus = 200;
    state.vouchBody = { ok: true, expiresAt: new Date(Date.now() + 3600_000).toISOString() };
    expect(shellRefreshedCoach()).toBe(false); // no shell page is open
    act(() => root.render(createElement(Probe)));
    await flush();
    const calls = fetchMock.mock.calls.length;
    seen = [];
    act(() => expect(shellRefreshedCoach()).toBe(true));
    await flush();
    expect(fetchMock.mock.calls.length).toBe(calls + 1);
    state.vouchStatus = 500;
    act(() => void shellRefreshedCoach());
    await flush();
    expect(seen.every((k) => k === 'ready')).toBe(true);
    expect(container.textContent).toBe('coach u1');
  });
});
