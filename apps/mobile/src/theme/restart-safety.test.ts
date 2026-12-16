import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-updates', () => ({ reloadAsync: vi.fn() }));
vi.mock('react-native', () => ({ DevSettings: { reload: vi.fn() } }));

const { requestAutoRestart, restartIsSafe, restartPending, retryPendingRestart, TAB_ROOTS } = await import('./restart-safety');

const safe = { pathname: '/today', openModals: 0, workoutStored: false };

describe('Android automatic theme restart: only when nothing can be lost', () => {
  it('is safe on a tab’s own screen with no sheet open and no workout stored', () => {
    for (const p of TAB_ROOTS) expect(restartIsSafe({ ...safe, pathname: p })).toBe(true);
  });
  it('is never safe on a screen with things to type, with a sheet open, or with a workout stored', () => {
    for (const p of ['/food/meal', '/food/add', '/community/abc', '/community/new', '/coach/chat', '/form/1', '/log/1', '/settings', '/sign-in']) {
      expect(restartIsSafe({ ...safe, pathname: p })).toBe(false);
    }
    expect(restartIsSafe({ ...safe, pathname: null })).toBe(false);
    expect(restartIsSafe({ ...safe, openModals: 1 })).toBe(false);
    expect(restartIsSafe({ ...safe, workoutStored: true })).toBe(false);
  });
  it('restarts at once when safe', () => {
    const reload = vi.fn(() => Promise.resolve(true));
    expect(requestAutoRestart(reload, safe)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(restartPending()).toBe(false);
  });
  it('holds it when unsafe, and goes ahead at the next safe return to the app', () => {
    const reload = vi.fn(() => Promise.resolve(true));
    expect(requestAutoRestart(reload, { ...safe, pathname: '/food/meal' })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(restartPending()).toBe(true);
    // Back to the front with a sheet open: still held.
    expect(retryPendingRestart(reload, { ...safe, openModals: 1 })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    // Back on a tab with nothing open: now.
    expect(retryPendingRestart(reload, safe)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(restartPending()).toBe(false);
    // Nothing held: a return to the app does nothing.
    expect(retryPendingRestart(reload, safe)).toBe(false);
  });
});

// Every Modal is counted (components/ui/app-modal.tsx), so an open sheet always holds an automatic restart.
it('every screen takes Modal from app-modal, never straight from react-native', () => {
  const SRC = join(__dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = join(dir, e.name);
      if (e.isDirectory()) return files(p);
      return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
    });
  const hits = files(SRC)
    .filter((f) => !f.endsWith(join('components', 'ui', 'app-modal.tsx')))
    .filter((f) => /import\s*\{[^}]*\bModal\b[^}]*\}\s*from\s*'react-native'/.test(readFileSync(f, 'utf8')))
    .map((f) => relative(SRC, f));
  expect(hits).toEqual([]);
});
