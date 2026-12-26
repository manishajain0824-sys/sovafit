// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const at = vi.hoisted(() => ({ path: '/clients', search: '' }));
vi.mock('next/navigation', () => ({ usePathname: () => at.path, useSearchParams: () => new URLSearchParams(at.search) }));

import { NavProgress, startNavProgress } from './nav-progress';

let root: Root;
let host: HTMLDivElement;
const bar = () => host.querySelector('[data-testid="nav-progress"]');
/** The router showing this address. */
const land = (path: string, search = '') => {
  Object.assign(at, { path, search });
  window.history.replaceState(null, '', search ? `${path}?${search}` : path);
  act(() => root.render(createElement(NavProgress)));
};

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  land('/clients');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('startNavProgress', () => {
  it('shows the bar for a page opened from code, until that page is on screen', () => {
    expect(bar()).toBeNull();
    act(() => startNavProgress('/workouts/w1'));
    expect(bar()).not.toBeNull();
    land('/workouts/w1');
    expect(bar()).toBeNull();
    // Back on the page it started from: not again.
    land('/clients');
    expect(bar()).toBeNull();
  });

  it('nothing for the page already on screen', () => {
    land('/clients', 'q=maya');
    act(() => startNavProgress('/clients?q=maya'));
    expect(bar()).toBeNull();
  });

  it('gives up after 15 seconds when the page never comes', () => {
    act(() => startNavProgress('/workouts/w1'));
    act(() => void vi.advanceTimersByTime(15_000));
    expect(bar()).toBeNull();
  });
});
