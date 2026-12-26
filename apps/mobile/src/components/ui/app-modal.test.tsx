import { beforeEach, describe, expect, it, vi } from 'vitest';

// No renderer in this app: a very small stand-in for the two hooks Modal uses, run again after each change.
const hooks = vi.hoisted(() => {
  type Cell = { value?: unknown; deps?: unknown[] | undefined; cleanup?: (() => void) | undefined };
  let cells: Cell[] = [];
  let at = 0;
  let effects: (() => void)[] = [];
  const cell = (init: Cell) => (cells[at++] ??= init);
  return {
    reset: () => void (cells = []),
    unmount: () => cells.forEach((c) => c.cleanup?.()),
    run<T>(render: () => T): T {
      at = 0;
      effects = [];
      const out = render();
      effects.forEach((f) => f());
      return out;
    },
    react: {
      useState(initial: unknown) {
        const c = cell({ value: initial });
        return [c.value, (v: unknown) => void (c.value = v)];
      },
      useEffect(f: () => (() => void) | undefined, deps: unknown[]) {
        const c = cell({});
        if (c.deps && deps.every((d, i) => d === c.deps?.[i])) return;
        c.deps = deps;
        effects.push(() => {
          c.cleanup?.();
          c.cleanup = f();
        });
      },
    },
  };
});
vi.mock('react', async (original) => ({ ...(await original<object>()), ...hooks.react }));
vi.mock('react-native', () => ({ Modal: 'Modal' }));
const open = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/theme/restart-safety', () => ({ modalOpened: () => void open.count++, modalClosed: () => void open.count-- }));
vi.mock('@/lib/open-sheets', async () => vi.importActual('../../lib/open-sheets'));

import { Modal } from './app-modal';
import { openSheets } from '../../lib/open-sheets';

const sheet = (visible: boolean) => hooks.run(() => Modal({ visible, transparent: true })).props as { visible: boolean; transparent: boolean };

beforeEach(() => {
  hooks.reset();
  open.count = 0;
});

describe('a sheet put aside for the page above it', () => {
  it('is hidden while aside and back as it was, still counted as open', () => {
    expect(sheet(true)).toEqual({ visible: true, transparent: true });
    openSheets.putAside();
    expect(sheet(true)).toEqual({ visible: false, transparent: true });
    expect(open.count).toBe(1);
    openSheets.bringBack();
    expect(sheet(true).visible).toBe(true);
    hooks.unmount();
    expect(open.count).toBe(0);
  });

  it('one that is closed is never touched, and opens normally afterwards', () => {
    expect(sheet(false).visible).toBe(false);
    openSheets.putAside();
    expect(sheet(false).visible).toBe(false);
    openSheets.bringBack();
    expect(sheet(false).visible).toBe(false);
    openSheets.putAside(); // nothing open: the next one opened isn't aside
    expect(sheet(true).visible).toBe(true);
    expect(sheet(true).visible).toBe(true);
    hooks.unmount();
  });

  it('closed while aside, it opens again the next time', () => {
    sheet(true);
    openSheets.putAside();
    sheet(false);
    expect(sheet(true).visible).toBe(true);
    hooks.unmount();
  });
});
