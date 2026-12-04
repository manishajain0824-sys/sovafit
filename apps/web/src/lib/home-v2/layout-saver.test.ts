import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_LAYOUT, toggleKey, type HomeLayout } from './layout';
import { createLayoutSaver } from './layout-saver';

const REAL: HomeLayout = { order: [...DEFAULT_LAYOUT.order].reverse(), hidden: ['activity'], collapsed: ['pinned'], period: { kind: '30d' } };
const collapse = (l: HomeLayout) => ({ ...l, collapsed: toggleKey(l.collapsed, 'upcoming') });

describe('createLayoutSaver', () => {
  it('after a good read, saves each change on top of the saved layout', async () => {
    const save = vi.fn(() => Promise.resolve());
    const load = vi.fn(() => Promise.resolve(REAL));
    const saver = createLayoutSaver({ load, save });
    saver.loaded(REAL);
    await saver.apply(collapse);
    await saver.apply((l) => ({ ...l, period: { kind: '7d' } }));
    expect(load).not.toHaveBeenCalled();
    expect(save).toHaveBeenLastCalledWith({ ...REAL, collapsed: ['pinned', 'upcoming'], period: { kind: '7d' } });
  });

  it('after a failed read, never saves the default layout over the real one: it reads first', async () => {
    const save = vi.fn(() => Promise.resolve());
    const load = vi.fn(() => Promise.resolve(REAL));
    const saver = createLayoutSaver({ load, save });
    // (no loaded(): Home's read failed and it shows DEFAULT_LAYOUT)
    const saved = await saver.apply(collapse);
    expect(load).toHaveBeenCalledTimes(1);
    expect(saved).toEqual({ ...REAL, collapsed: ['pinned', 'upcoming'] });
    expect(save).toHaveBeenCalledWith(saved);
    expect(save).not.toHaveBeenCalledWith(expect.objectContaining({ order: DEFAULT_LAYOUT.order }));
  });

  it('while the read keeps failing, nothing is saved and the change fails (Home tells the coach)', async () => {
    const save = vi.fn(() => Promise.resolve());
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(REAL);
    const saver = createLayoutSaver({ load, save });
    await expect(saver.apply(collapse)).rejects.toThrow('offline');
    expect(save).not.toHaveBeenCalled();
    // The next change reads again, and this time saves on the real layout.
    await expect(saver.apply((l) => ({ ...l, period: { kind: '7d' } }))).resolves.toEqual({ ...REAL, period: { kind: '7d' } });
  });

  it('after a failed first read, Edit Home opens on the real layout, so Done with no changes keeps it', async () => {
    const save = vi.fn(() => Promise.resolve());
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(REAL);
    const saver = createLayoutSaver({ load, save });
    // Home's first read fails (it shows the default layout); then the coach taps Edit Home.
    await expect(saver.ready()).rejects.toThrow('offline'); // the first try (Home's own read) failing
    const opened = await saver.ready();
    expect(opened).toEqual(REAL);
    // Done with nothing changed: what Edit Home hands back is the layout it opened on.
    const saved = await saver.apply((l) => ({ ...l, order: opened.order, hidden: opened.hidden, collapsed: opened.collapsed }));
    expect(saved).toEqual(REAL);
    expect(save).toHaveBeenCalledWith(REAL);
  });

  it('Edit Home on a good read opens at once (no second read)', async () => {
    const load = vi.fn(() => Promise.resolve(REAL));
    const saver = createLayoutSaver({ load, save: () => Promise.resolve() });
    saver.loaded(REAL);
    await expect(saver.ready()).resolves.toEqual(REAL);
    expect(load).not.toHaveBeenCalled();
  });

  it('a failed save keeps the change for the next one, and saves run in order', async () => {
    const calls: HomeLayout[] = [];
    const save = vi.fn((l: HomeLayout) => {
      calls.push(l);
      return calls.length === 1 ? Promise.reject(new Error('down')) : Promise.resolve();
    });
    const saver = createLayoutSaver({ load: () => Promise.resolve(REAL), save });
    saver.loaded(REAL);
    const first = saver.apply(collapse);
    const second = saver.apply((l) => ({ ...l, period: { kind: '7d' } }));
    await expect(first).rejects.toThrow('down');
    await expect(second).resolves.toEqual({ ...REAL, collapsed: ['pinned', 'upcoming'], period: { kind: '7d' } });
    expect(calls).toHaveLength(2);
  });
});
