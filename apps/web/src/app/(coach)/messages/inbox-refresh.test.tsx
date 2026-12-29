// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refresh = vi.hoisted(() => vi.fn());
const live = vi.hoisted(() => ({ onChange: () => {}, onReady: () => {}, onWake: () => {} }));
vi.mock('next/navigation', () => {
  const router = { refresh, push: () => {}, replace: () => {} };
  return { useRouter: () => router, useSelectedLayoutSegments: () => [], usePathname: () => '/messages', useSearchParams: () => new URLSearchParams() };
});
vi.mock('./use-realtime', () => ({
  useBrowserSupabase: () => ({}),
  useChanges: (_s: unknown, _n: string, _c: unknown, h: { onChange: () => void; onReady: () => void }) => Object.assign(live, h),
  useOnWake: (onWake: () => void) => Object.assign(live, { onWake }),
}));
vi.mock('@/app/(coach)/notifications/bell', () => ({ NotificationBell: () => null }));
vi.mock('./broadcast-dialog', () => ({ BroadcastDialog: () => null }));
vi.mock('./new-group-dialog', () => ({ NewGroupDialog: () => null }));

import { MessagesShell } from './inbox';

let root: Root;
let visible = true;
const after = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (visible ? 'visible' : 'hidden'));
  visible = true;
  refresh.mockClear();
  root = createRoot(document.createElement('div'));
  act(() =>
    root.render(
      <MessagesShell rows={[]} groups={[]} clients={[]} openReports={0} userId="me" workspaceId="ws">
        {null}
      </MessagesShell>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('when the inbox reads itself again', () => {
  it('once for the join, the read mark and a message that come together', () => {
    live.onReady();
    after(200);
    live.onChange();
    after(200);
    live.onChange();
    after(500);
    expect(refresh).toHaveBeenCalledTimes(1);
    after(5000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('always for the join alone, and again for a join after a drop', () => {
    live.onReady();
    after(500);
    expect(refresh).toHaveBeenCalledTimes(1);
    live.onReady();
    after(500);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('not while the tab is hidden, and once on return', () => {
    visible = false;
    live.onChange();
    after(5000);
    live.onChange();
    after(5000);
    expect(refresh).not.toHaveBeenCalled();
    visible = true;
    live.onWake();
    after(500);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('on return also when no change was seen (the live channel may have been down)', () => {
    live.onWake();
    after(500);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('not after leaving the page', () => {
    live.onChange();
    act(() => root.unmount());
    after(5000);
    expect(refresh).not.toHaveBeenCalled();
    root = createRoot(document.createElement('div'));
  });
});
