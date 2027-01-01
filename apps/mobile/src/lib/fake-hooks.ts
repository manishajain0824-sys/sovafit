/**
 * Tests only: a tiny hook runtime, so a component or hook can be rendered for real (its state, render-phase updates
 * and effects run in order) without a React renderer in the mobile workspace. Install it with
 * `vi.mock('react', async (orig) => ({ ...(await orig()), ...(await import('./fake-hooks')).hooks }))`, then
 * `mount(fn)` and read `result()` after each step. Covers useState, useRef, useMemo, useCallback, useEffect, useLayoutEffect
 * and useSyncExternalStore.
 */
type Slot = { value?: unknown; deps?: readonly unknown[] | undefined; cleanup?: (() => void) | void };
type Effect = () => void;

let slots: Slot[] = [];
let index = 0;
let rendering = false;
let dirty = false;
let pending: Effect[] = [];
let renderFn: (() => unknown) | null = null;
let last: unknown = undefined;

const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) =>
  a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

function slot(): Slot {
  const k = index++;
  slots[k] ??= {};
  return slots[k];
}

function render() {
  if (!renderFn) return;
  // Render-phase updates (setState while rendering) render again at once, as React does.
  let guard = 0;
  do {
    dirty = false;
    index = 0;
    rendering = true;
    try {
      last = renderFn();
    } finally {
      rendering = false;
    }
    if (++guard > 25) throw new Error('fake-hooks: too many re-renders');
  } while (dirty);
  const run = pending;
  pending = [];
  run.forEach((e) => e());
}

export const hooks = {
  useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
    const s = slot();
    if (!('value' in s)) s.value = typeof init === 'function' ? (init as () => T)() : init;
    const set = (v: T | ((p: T) => T)) => {
      const next = typeof v === 'function' ? (v as (p: T) => T)(s.value as T) : v;
      if (Object.is(next, s.value)) return;
      s.value = next;
      if (rendering) dirty = true;
      else render();
    };
    return [s.value as T, set];
  },
  useRef<T>(init: T): { current: T } {
    const s = slot();
    if (!('value' in s)) s.value = { current: init };
    return s.value as { current: T };
  },
  useMemo<T>(make: () => T, deps: readonly unknown[]): T {
    const s = slot();
    if (!('value' in s) || !same(s.deps, deps)) {
      s.value = make();
      s.deps = deps;
    }
    return s.value as T;
  },
  useCallback<T>(fn: T, deps: readonly unknown[]): T {
    return hooks.useMemo(() => fn, deps);
  },
  useSyncExternalStore<T>(subscribe: (changed: () => void) => () => void, getSnapshot: () => T): T {
    const s = slot();
    if (s.deps === undefined) {
      s.deps = [subscribe];
      s.cleanup = subscribe(() => {
        if (rendering) dirty = true;
        else render();
      });
    }
    return getSnapshot();
  },
  // No paint here: a layout effect runs like any effect.
  useLayoutEffect(effect: () => (() => void) | void, deps?: readonly unknown[]) {
    hooks.useEffect(effect, deps);
  },
  useEffect(effect: () => (() => void) | void, deps?: readonly unknown[]) {
    const s = slot();
    if (s.deps !== undefined && same(s.deps, deps)) return;
    s.deps = deps;
    pending.push(() => {
      if (typeof s.cleanup === 'function') s.cleanup();
      s.cleanup = effect();
    });
  },
};

/** Renders `fn` as a fresh component (its own hook slots); call `rerender` after changing what it reads. */
export function mount(fn: () => unknown) {
  unmount();
  renderFn = fn;
  render();
  return { result: () => last, rerender: render };
}

/** Runs every effect's cleanup and forgets the component. */
export function unmount() {
  slots.forEach((s) => typeof s.cleanup === 'function' && s.cleanup());
  slots = [];
  pending = [];
  renderFn = null;
  last = undefined;
}
