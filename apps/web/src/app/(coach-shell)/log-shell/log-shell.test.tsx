// @vitest-environment jsdom
import { Component, act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The log page's shell reads the log in the browser. A reload that fails keeps what is on screen; a failure left over
// from one log must never stop the next log (another address) from showing.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CLIENT = '3f2b8c1e-5d4a-4b6f-9e21-0a7c6d5e4f3b';
const LOG_A = 'a0b1c2d3-e4f5-4a6b-8c7d-9e0f1a2b3c4d';
const LOG_B = 'b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e';
const at = (log: string) => `/clients/${CLIENT}/logs/${log}`;

const nav = { path: at(LOG_A) };
const coach = { userId: 'u1', workspaceId: 'ws1', units: 'kg' as const };
const loadLogPage = vi.fn<(...args: unknown[]) => Promise<unknown>>();

vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('@/lib/coach-gate/use-coach', () => ({ useCoach: () => coach }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({}) }));
vi.mock('@/lib/log-page-data', () => ({ loadLogPage: (...args: unknown[]) => loadLogPage(...args) }));
vi.mock('@/components/weight-each', () => ({ WeightEachProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/live-refresh', () => ({ LiveRefresh: () => null }));
vi.mock('./comments', () => ({ Comments: () => null }));
vi.mock('./correct-form', () => ({ CorrectForm: () => null }));
vi.mock('./award-kickoff', () => ({ AwardKickoff: () => null }));
vi.mock('./planned-vs-actual', () => ({ ClientNote: () => null }));
// Training now (a workout in progress) stands in for the page: it names the log on screen and asks for a reload.
vi.mock('@/components/training-now/training-now-host', async () => {
  const { usePageRefresh } = await import('@/lib/page-refresh');
  return {
    TrainingNowHost: ({ activeLogId }: { activeLogId: string }) => {
      const refresh = usePageRefresh();
      return createElement('button', { type: 'button', onClick: refresh }, `live:${activeLogId}`);
    },
  };
});

import { LogShell } from './log-shell';

const live = (log: string) => ({ kind: 'live', title: log, now: { panes: [], inProgressIds: [] }, activeLogId: log, eachIds: [] });

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    return this.state.error ? createElement('p', null, `crashed: ${this.state.error.message}`) : this.props.children;
  }
}

let root: Root;
let container: HTMLDivElement;
const render = () => act(() => {
  root.render(createElement(Boundary, null, createElement(LogShell)));
});
const flush = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
});

beforeEach(() => {
  nav.path = at(LOG_A);
  loadLogPage.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('LogShell: a failed read', () => {
  it('on a reload keeps the log on screen; then another log still shows', async () => {
    loadLogPage.mockResolvedValueOnce(live(LOG_A));
    render();
    await flush();
    expect(container.textContent).toBe(`live:${LOG_A}`);

    // A reload of log A fails: A stays on screen, no error page.
    loadLogPage.mockRejectedValueOnce(new Error('offline'));
    act(() => container.querySelector('button')!.click());
    await flush();
    expect(container.textContent).toBe(`live:${LOG_A}`);

    // On to log B: its first render (before B's read lands) must not throw A's failure.
    let landB: (v: unknown) => void = () => undefined;
    loadLogPage.mockReturnValueOnce(
      new Promise((r) => {
        landB = r;
      }),
    );
    nav.path = at(LOG_B);
    render();
    expect(container.textContent).not.toContain('crashed');
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();

    act(() => landB(live(LOG_B)));
    await flush();
    expect(container.textContent).toBe(`live:${LOG_B}`);
  });

  it('on the first load of an address shows the error page', async () => {
    loadLogPage.mockRejectedValueOnce(new Error('offline'));
    render();
    await flush();
    expect(container.textContent).toBe('crashed: offline');
  });
});
