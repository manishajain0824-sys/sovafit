import { describe, expect, it, vi } from 'vitest';
import { saveOnce } from './save-once';

describe('saveOnce', () => {
  it('ignores a second tap while the first save is still running', async () => {
    const guard = { current: false };
    let release: () => void = () => {};
    const task = vi.fn(() => new Promise<void>((r) => (release = r)));
    const first = saveOnce(guard, task, vi.fn());
    const second = await saveOnce(guard, task, vi.fn());
    expect(second).toBe(false);
    expect(task).toHaveBeenCalledTimes(1);
    release();
    expect(await first).toBe(true);
    expect(guard.current).toBe(true); // stays set: the screen closes after a save
  });
  it('lets the person try again after a failure and reports it', async () => {
    const guard = { current: false };
    const onFail = vi.fn();
    expect(await saveOnce(guard, () => Promise.reject(new Error('disk full')), onFail)).toBe(false);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(guard.current).toBe(false);
    expect(await saveOnce(guard, () => Promise.resolve(), onFail)).toBe(true);
  });
});
