import { describe, expect, it } from 'vitest';
import { trackRefresh } from './refresh-state';

describe('pull to refresh shows the real refreshing state (audit D4)', () => {
  it('spins while the reload runs and stops when it ends', async () => {
    const seen: boolean[] = [];
    let finish: () => void = () => undefined;
    const done = trackRefresh(() => new Promise<void>((r) => (finish = r)), (v) => seen.push(v));
    expect(seen).toEqual([true]);
    finish();
    await done;
    expect(seen).toEqual([true, false]);
  });
  it('stops spinning when the reload fails, and never throws', async () => {
    const seen: boolean[] = [];
    await expect(trackRefresh(() => Promise.reject(new Error('offline')), (v) => seen.push(v))).resolves.toBeUndefined();
    expect(seen).toEqual([true, false]);
  });
  it('no reload to run: no spinner', async () => {
    const seen: boolean[] = [];
    await trackRefresh(undefined, (v) => seen.push(v));
    expect(seen).toEqual([]);
  });
});
