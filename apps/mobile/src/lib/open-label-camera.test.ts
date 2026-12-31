import { describe, expect, it, vi } from 'vitest';
import { openLabelCamera } from './open-label-camera';

const deps = (granted: boolean) => ({ ask: vi.fn(() => Promise.resolve({ granted })), open: vi.fn(), refused: vi.fn() });

describe('openLabelCamera', () => {
  it('a double tap asks and opens once', async () => {
    const asked = { current: false };
    const d = deps(true);
    await Promise.all([openLabelCamera(asked, d), openLabelCamera(asked, d)]);
    await openLabelCamera(asked, d);
    expect(d.ask).toHaveBeenCalledTimes(1);
    expect(d.open).toHaveBeenCalledTimes(1);
    expect(asked.current).toBe(true);
  });

  it('camera refused: says so once, opens nothing, and a later tap tries again', async () => {
    const asked = { current: false };
    const d = deps(false);
    await Promise.all([openLabelCamera(asked, d), openLabelCamera(asked, d)]);
    expect(d.refused).toHaveBeenCalledTimes(1);
    expect(d.open).not.toHaveBeenCalled();
    await openLabelCamera(asked, d);
    expect(d.ask).toHaveBeenCalledTimes(2);
  });

  it('the permission question failing does not leave the button stuck', async () => {
    const asked = { current: false };
    const d = { ...deps(true), ask: vi.fn(() => Promise.reject(new Error("x"))) };
    await openLabelCamera(asked, d);
    expect(asked.current).toBe(false);
    expect(d.refused).toHaveBeenCalledTimes(1);
  });
});
