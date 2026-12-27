import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ignoreAllLogs = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({ LogBox: { ignoreAllLogs } }));

async function start({ dev, e2e }: { dev: boolean; e2e?: string }) {
  vi.stubGlobal('__DEV__', dev);
  vi.stubEnv('EXPO_PUBLIC_E2E', e2e);
  return import('./test-run-warnings');
}

beforeEach(() => {
  vi.resetModules();
  ignoreAllLogs.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the warnings bar in test runs', () => {
  it('stays as it is by default, in a development build', async () => {
    await start({ dev: true });
    expect(ignoreAllLogs).not.toHaveBeenCalled();
  });

  it.each(['', '0', 'false', 'true'])('stays as it is with EXPO_PUBLIC_E2E=%j', async (e2e) => {
    await start({ dev: true, e2e });
    expect(ignoreAllLogs).not.toHaveBeenCalled();
  });

  it('does nothing in a release build, even with the variable set', async () => {
    await start({ dev: false, e2e: '1' });
    expect(ignoreAllLogs).not.toHaveBeenCalled();
  });

  it('is hidden in a test run of a development build', async () => {
    await start({ dev: true, e2e: '1' });
    expect(ignoreAllLogs).toHaveBeenCalledOnce();
  });

  it('is loaded by the root layout, and the variable is set by the test script only', () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(read('../app/_layout.tsx')).toContain("import '@/lib/test-run-warnings';");
    expect(read('../../scripts/mobile-e2e.sh')).toMatch(/^\s*EXPO_PUBLIC_E2E=1 \\$/m);
    for (const release of ['ios-testflight.yml', 'android-play.yml']) {
      expect(read(`../../../../.github/workflows/${release}`)).not.toContain('EXPO_PUBLIC_E2E');
    }
    expect(read('../../package.json')).not.toContain('EXPO_PUBLIC_E2E');
  });
});
