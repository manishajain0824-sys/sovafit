// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import type React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const report = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/client', () => ({ reportClientError: report }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const chunkError = () => Object.assign(new Error('Failed to load chunk /_next/static/chunks/a.js from module 1'), { name: 'ChunkLoadError' });
const reload = vi.fn();
let root: Root;
let box: HTMLElement;

type Screen = (p: { error: Error; reset: () => void }) => React.ReactNode;
const SCREENS: Record<string, { load: () => Promise<Screen>; heading: string }> = {
  'a page': { load: async () => (await import('./crash-panel')).CrashPanel, heading: 'This page hit a problem' },
  Messages: { load: async () => (await import('@/app/(coach)/messages/error')).default, heading: "Couldn't load messages" },
  'the whole site': { load: async () => (await import('@/app/global-error')).default, heading: 'Sovafit hit a problem' },
};

/** Fresh modules each time: a real reload starts the page's code again too. */
async function show(error: Error, reset = vi.fn(), screen = 'a page') {
  vi.resetModules();
  const Shown = await SCREENS[screen]!.load();
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  act(() => root.render(<Shown error={error} reset={reset} />));
  return reset;
}
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const tryAgain = () => act(() => [...box.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!.click());

// Each test loads its screen afresh (vi.resetModules), but the first load of a screen also compiles its code, which
// took over 5 s twice on a loaded machine (31 Dec) and timed out whichever test came first. Compiling all three once
// here leaves each test only running the code again; 30 s because compiling is the slow part under load.
beforeAll(async () => {
  for (const s of Object.values(SCREENS)) await s.load();
}, 30_000);

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
  vi.stubGlobal('location', { ...window.location, reload });
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  reload.mockReset();
  report.mockReset();
});

describe('a page that crashed because a deploy removed its code', () => {
  it.each(Object.keys(SCREENS))('%s loads itself afresh once, without the error screen or a crash report', async (screen) => {
    await show(chunkError(), vi.fn(), screen);
    expect(box.textContent).toBe('');
    wait(1000);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(box.textContent).toBe('');
    expect(report).not.toHaveBeenCalled();
  });

  it.each(Object.entries(SCREENS))('%s shows its error screen when the reload never happens ("Stay")', async (screen, { heading }) => {
    await show(chunkError(), vi.fn(), screen);
    wait(4900);
    expect(box.textContent).toBe('');
    wait(200);
    expect(box.textContent).toContain(heading);
    expect(report).toHaveBeenCalledTimes(1);
    wait(60_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  describe('with a save still under way', () => {
    let answer: () => void;
    /** A server action sent as the page closes: its request starts a moment after the crash. */
    async function crashWhileSaving() {
      vi.stubGlobal('fetch', () => new Promise<Response>((r) => (answer = () => r(new Response()))));
      await show(chunkError());
      const { watchSaves } = await import('@/lib/pending-saves');
      watchSaves();
      wait(50);
      void window.fetch('/x', { method: 'POST', headers: { 'Next-Action': 'a' } });
    }

    it('lets it finish first', async () => {
      await crashWhileSaving();
      wait(2000);
      expect(reload).not.toHaveBeenCalled();
      answer();
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('shows the error screen, and never reloads by itself, when no answer comes', async () => {
      await crashWhileSaving();
      wait(5000);
      expect(box.textContent).toContain('This page hit a problem');
      answer();
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(reload).not.toHaveBeenCalled();
    });
  });

  it('shows the error screen, and reports it, when the fresh page fails the same way: no loop', async () => {
    await show(chunkError());
    wait(1000);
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
    wait(1000);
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

it('every error screen of the site recovers this way', () => {
  const app = join(process.cwd(), 'src/app');
  const screens = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((f) => /(^|\/)(global-)?error\.tsx$/.test(f));
  expect(screens.length).toBeGreaterThanOrEqual(5);
  expect(screens.filter((f) => !/^export default CrashPanel;|= useCrashRecovery\(error, reset\)/m.test(readFileSync(join(app, f), 'utf8')))).toEqual([]);
});
