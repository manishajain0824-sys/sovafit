import { beforeEach, describe, expect, it, vi } from 'vitest';

const { hideAsync } = vi.hoisted(() => ({ hideAsync: vi.fn(() => Promise.resolve()) }));
vi.mock('expo-splash-screen', () => ({ hideAsync }));
vi.mock('./crash-screen', () => ({ CrashScreen: () => null }));
// Run effects straight away so the boundary can be called as a plain function (no renderer in these tests).
vi.mock('react', async (importOriginal) => ({ ...(await importOriginal<typeof import('react')>()), useEffect: (fn: () => void) => fn() }));

import { CrashScreen } from './crash-screen';
import { RootErrorBoundary } from './root-error-boundary';

beforeEach(() => hideAsync.mockClear());

describe('RootErrorBoundary', () => {
  it('shows the crash screen (which reports) instead of throwing, and hides the splash', () => {
    const error = new Error('boom');
    const retry = vi.fn(() => Promise.resolve());
    let el: ReturnType<typeof RootErrorBoundary> | undefined;
    expect(() => {
      el = RootErrorBoundary({ error, retry });
    }).not.toThrow();
    expect(el?.type).toBe(CrashScreen);
    expect((el?.props as { error: Error }).error).toBe(error);
    (el?.props as { retry: () => void }).retry();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(hideAsync).toHaveBeenCalledTimes(1);
  });
});
