// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const report = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/client', () => ({ reportClientError: report }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const chunkError = () => Object.assign(new Error('Failed to load chunk /_next/static/chunks/a.js from module 1'), { name: 'ChunkLoadError' });
const reload = vi.fn();
let root: Root;
let box: HTMLElement;

/** Fresh modules each time: a real reload starts the page's code again too. */
async function show(error: Error, reset = vi.fn()) {
  vi.resetModules();
  const { CrashPanel } = await import('./crash-panel');
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  act(() => root.render(<CrashPanel error={error} reset={reset} />));
  return reset;
}
const tryAgain = () => act(() => [...box.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!.click());

beforeEach(() => {
  window.sessionStorage.clear();
  vi.stubGlobal('location', { ...window.location, reload });
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  reload.mockReset();
  report.mockReset();
});

describe('a page that crashed because a deploy removed its code', () => {
  it('loads itself afresh once, without showing the error screen or reporting a crash', async () => {
    await show(chunkError());
    expect(reload).toHaveBeenCalledTimes(1);
    expect(box.textContent).toBe('');
    expect(report).not.toHaveBeenCalled();
  });

  it('shows the error screen, and reports it, when the fresh page fails the same way: no loop', async () => {
    await show(chunkError());
    act(() => root.unmount());
    await show(chunkError());
    expect(reload).toHaveBeenCalledTimes(1);
    expect(box.textContent).toContain('This page hit a problem');
    expect(report).toHaveBeenCalledTimes(1);
    const reset = vi.fn();
    act(() => root.unmount());
    await show(chunkError(), reset);
    tryAgain();
    expect(reload).toHaveBeenCalledTimes(2);
    expect(reset).not.toHaveBeenCalled();
  });

  it('never reloads by itself when the browser blocks storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    await show(chunkError());
    expect(reload).not.toHaveBeenCalled();
    expect(box.textContent).toContain('This page hit a problem');
  });
});

it('any other crash keeps the error screen, its report and its retry', async () => {
  const reset = await show(new TypeError('x is undefined'));
  expect(reload).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledTimes(1);
  expect(box.textContent).toContain('This page hit a problem');
  tryAgain();
  expect(reset).toHaveBeenCalledTimes(1);
});
