// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { historySettling, pushLayer, resetHistoryLayersForTests } from './history-layers';
import { openLayer } from './open-layer';
import { useHistoryLayer } from './use-history-layer';
import { useUnsavedGuard } from './use-unsaved-guard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = (ms = 60) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
/** The user's Back (not one of ours). */
const userBack = async () => {
  // Straight to the browser: the wrapped history.back() counts as other code's step. (Our popstate listener may hide
  // the event from later listeners, so just wait.)
  History.prototype.back.call(window.history);
  await settle();
};
const seq = () => (window.history.state as { ctSeq?: number } | null)?.ctSeq ?? 0;

let root: Root;
let host: HTMLDivElement;
let base = 0;

beforeAll(() => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal: () => void; close: () => void };
  proto.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(async () => {
  // A fresh page entry on top of whatever earlier tests left (forgotten first, so it isn't written under their layers).
  resetHistoryLayersForTests();
  window.history.pushState({ page: Math.random() }, '', '/workouts/w1');
  resetHistoryLayersForTests();
  base = seq();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await settle(10);
});

afterEach(async () => {
  act(() => root.unmount());
  host.remove();
  await settle();
});

describe('pushLayer', () => {
  it('adds one entry; Back calls onBack and leaves the page entry current', async () => {
    const onBack = vi.fn();
    pushLayer(onBack);
    expect(seq()).toBeGreaterThan(base);
    await userBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(seq()).toBe(base);
    expect(window.location.pathname).toBe('/workouts/w1');
  });

  it('stays (and is pushed again) when onBack returns false', async () => {
    const onBack = vi.fn(() => false);
    pushLayer(onBack);
    await userBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(seq()).toBeGreaterThan(base);
    // Still one step: Back again asks again.
    await userBack();
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('release() steps back over its entry without calling onBack', async () => {
    const onBack = vi.fn();
    const layer = pushLayer(onBack);
    await act(() => layer.release());
    expect(onBack).not.toHaveBeenCalled();
    expect(seq()).toBe(base);
  });

  it('counts as settling from the moment a layer closes until its step back has landed (LiveRefresh waits)', async () => {
    const layer = pushLayer(vi.fn());
    expect(historySettling()).toBe(false);
    const gone = layer.release();
    expect(historySettling()).toBe(true);
    await act(() => gone);
    expect(historySettling()).toBe(false);
    expect(seq()).toBe(base);
  });

  it('stops counting as settling after 5 s, so a step the browser never reports can’t hold refreshes back for good', async () => {
    // The browser never reports the step back (the next test's reset drops it).
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    try {
      void pushLayer(vi.fn()).release();
      await settle(10);
      const t0 = Date.now();
      expect(historySettling(t0)).toBe(true);
      expect(historySettling(t0 + 4_900)).toBe(true);
      expect(historySettling(t0 + 5_100)).toBe(false);
    } finally {
      go.mockRestore();
    }
  });

  it('nested layers close one per Back', async () => {
    const a = vi.fn();
    const b = vi.fn();
    pushLayer(a);
    pushLayer(b);
    await userBack();
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
    await userBack();
    expect(a).toHaveBeenCalledTimes(1);
    expect(seq()).toBe(base);
  });

  it('a navigation right after closing a layer waits for the step back, so it is not undone', async () => {
    const layer = pushLayer(() => undefined);
    void layer.release();
    await act(async () => {
      await Promise.resolve();
      window.history.pushState({ next: true }, '', '/programs');
    });
    await settle();
    expect(window.location.pathname).toBe('/programs');
    await userBack();
    // One Back from the new page lands on the page under the closed layer, not on the layer's dead entry.
    expect(window.location.pathname).toBe('/workouts/w1');
    expect(seq()).toBe(base);
  });

  it('a replaceState(null, …) on top of a layer keeps the layer and moves the address under it', async () => {
    const onBack = vi.fn();
    pushLayer(onBack);
    act(() => {
      window.history.replaceState(null, '', '/workouts/w1?q=squat');
    });
    await settle();
    expect(window.location.search).toBe('?q=squat');
    await userBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    // The page entry got the new address too.
    expect(window.location.search).toBe('?q=squat');
  });
});

describe('openLayer', () => {
  it('Back closes a plain dialog', async () => {
    const d = document.createElement('dialog');
    document.body.append(d);
    openLayer(d);
    expect(d.open).toBe(true);
    await userBack();
    expect(d.open).toBe(false);
    expect(seq()).toBe(base);
    d.remove();
  });

  it('Back runs the dialog’s own Escape handling: React state closing it', async () => {
    function Sheet({ onClose }: { onClose: () => void }) {
      return createElement('dialog', {
        ref: (el: HTMLDialogElement | null) => {
          if (el) openLayer(el);
        },
        onCancel: (e: Event) => {
          e.preventDefault();
          onClose();
        },
      });
    }
    function Page() {
      const [open, setOpen] = useState(true);
      return createElement(
        'div',
        null,
        createElement('button', { id: 'opener' }, 'Open'),
        open ? createElement(Sheet, { onClose: () => setOpen(false) }) : null,
      );
    }
    act(() => root.render(createElement(Page)));
    expect(host.querySelector('dialog')).not.toBeNull();
    await userBack();
    expect(host.querySelector('dialog')).toBeNull();
    expect(seq()).toBe(base);
  });

  it('Back keeps a dialog open when its Escape handling asks first', async () => {
    const d = document.createElement('dialog');
    d.addEventListener('cancel', (e) => e.preventDefault());
    document.body.append(d);
    openLayer(d);
    await userBack();
    expect(d.open).toBe(true);
    expect(seq()).toBeGreaterThan(base);
    d.close();
    await settle();
    expect(seq()).toBe(base);
    d.remove();
  });

  it('removing an open dialog steps back and gives focus back to the opener', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const d = document.createElement('dialog');
    d.append(document.createElement('input'));
    document.body.append(d);
    openLayer(d);
    d.querySelector('input')!.focus();
    d.remove();
    await settle();
    expect(seq()).toBe(base);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

describe('useUnsavedGuard', () => {
  function Editor({ dirty }: { dirty: boolean }) {
    const guard = useUnsavedGuard(dirty);
    return createElement('div', null, createElement('a', { href: '/programs', id: 'away' }, 'Programs'), guard.prompt);
  }
  const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text);

  it('pushes nothing while clean', async () => {
    act(() => root.render(createElement(Editor, { dirty: false })));
    await settle();
    expect(seq()).toBe(base);
  });

  it('Back while dirty asks; Keep editing stays on the page', async () => {
    act(() => root.render(createElement(Editor, { dirty: true })));
    await settle();
    const guardSeq = seq();
    expect(guardSeq).toBeGreaterThan(base);
    await userBack();
    expect(document.body.textContent).toContain('Discard changes?');
    act(() => button('Keep editing')!.click());
    await settle(800);
    expect(document.body.textContent).not.toContain('Discard changes?');
    expect(window.location.pathname).toBe('/workouts/w1');
    // The guard is on again: one more Back asks again.
    expect(seq()).toBeGreaterThan(base);
  });

  it('Back while dirty, then Discard, leaves the page', async () => {
    window.history.pushState({ x: 1 }, '', '/workouts/w2');
    resetHistoryLayersForTests();
    const page = seq();
    act(() => root.render(createElement(Editor, { dirty: true })));
    await settle();
    await userBack();
    act(() => button('Discard')!.click());
    await settle(900);
    expect(window.location.pathname).toBe('/workouts/w1');
    expect(seq()).toBeLessThan(page);
  });

  it('Discard on Back to a page loaded as its own document (a reload or a link from outside) just goes there', async () => {
    act(() => root.render(createElement(Editor, { dirty: true })));
    await settle();
    await userBack();
    // The page two steps back is another document: the browser loads it, and no popstate comes here meanwhile
    // (a slow server can take longer than the wait for one).
    const nav = { currentEntry: { index: 4 }, entries: () => [0, 1, 2, 3, 4].map((i) => ({ sameDocument: i !== 2 })) };
    Object.defineProperty(window, 'navigation', { value: nav, configurable: true });
    const calls: number[] = [];
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const real = History.prototype.go;
    // Steps within this document happen; the one into the other document is only recorded (it would unload the page).
    const go = (d: number) => {
      calls.push(d);
      if (d !== -2) real.call(window.history, d);
    };
    Object.defineProperty(window.history, 'go', { value: go, configurable: true });
    try {
      act(() => button('Discard')!.click());
      await settle(1200);
      // After the step to where Back was going, nothing more: a "step off the guard" would go a page too far.
      expect(calls.slice(calls.indexOf(-2))).toEqual([-2]);
    } finally {
      delete (window.history as { go?: unknown }).go;
      delete (window as { navigation?: unknown }).navigation;
    }
  });

  it('a link while dirty asks first; Keep editing does not follow it', async () => {
    act(() => root.render(createElement(Editor, { dirty: true })));
    await settle();
    const followed = vi.fn();
    const onLink = (e: Event) => {
      if ((e.target as Element).id !== 'away') return;
      e.preventDefault();
      followed();
    };
    host.addEventListener('click', onLink);
    act(() => host.querySelector<HTMLAnchorElement>('#away')!.click());
    await settle();
    expect(followed).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Discard changes?');
    act(() => button('Keep editing')!.click());
    await settle(800);
    expect(followed).not.toHaveBeenCalled();
    host.removeEventListener('click', onLink);
  });

  it('a link while dirty, then Discard, follows it (after taking the guard entry off)', async () => {
    act(() => root.render(createElement(Editor, { dirty: true })));
    await settle();
    const followed = vi.fn();
    const onLink = (e: Event) => {
      if ((e.target as Element).id !== 'away') return;
      e.preventDefault();
      followed();
    };
    host.addEventListener('click', onLink);
    act(() => host.querySelector<HTMLAnchorElement>('#away')!.click());
    await settle();
    act(() => button('Discard')!.click());
    await settle(900);
    expect(followed).toHaveBeenCalledTimes(1);
    expect(seq()).toBe(base);
    host.removeEventListener('click', onLink);
  });

  it('saving (clean again) takes the guard entry off', async () => {
    act(() => root.render(createElement(Editor, { dirty: true })));
    await settle();
    expect(seq()).toBeGreaterThan(base);
    act(() => root.render(createElement(Editor, { dirty: false })));
    await settle();
    expect(seq()).toBe(base);
  });
});

describe('review fixes', () => {
  it('a page’s own address change under an open layer is hidden from the router (no popstate reaches it)', async () => {
    const onBack = vi.fn();
    pushLayer(onBack);
    const router = vi.fn();
    window.addEventListener('popstate', router);
    act(() => {
      window.history.replaceState(window.history.state, '', '/workouts/w1?add=workout');
    });
    await settle();
    expect(router).not.toHaveBeenCalled();
    act(() => {
      window.history.replaceState(window.history.state, '', '/workouts/w1');
    });
    await settle();
    expect(router).not.toHaveBeenCalled();
    window.removeEventListener('popstate', router);
    // The layer is still one Back away, and the page entry under it has the last address.
    await userBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1');
  });

  it('another history.back() waits its turn behind ours (no step is credited to the wrong one)', async () => {
    const layer = pushLayer(() => undefined);
    pushLayer(() => undefined);
    const go = vi.spyOn(window.history, 'go');
    // Ours: the top layer closes (one step); theirs: Next's router.back() at the same moment.
    void layer.release();
    window.history.back();
    await settle(200);
    go.mockRestore();
    // Nothing of ours is left on top, and we are below both layer entries.
    expect(seq()).toBeLessThanOrEqual(base);
  });

  it('a replaceState asked on a page that Back has since left is dropped, not written on the new page', async () => {
    window.history.pushState({}, '', '/prev');
    window.history.pushState({}, '', '/workouts/w1');
    const layer = pushLayer(() => undefined);
    // The step back over the layer races a second Back (a quick double swipe): it lands two pages back.
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with history as `this`
    const real = History.prototype.go;
    const spy = vi.spyOn(window.history, 'go').mockImplementation((d?: number) => real.call(window.history, (d ?? 0) - 1));
    void layer.release();
    await act(() => Promise.resolve());
    // The old page's router writes its address meanwhile: it waits, then must not land on /prev.
    window.history.replaceState(null, '', '/workouts/w1?late=1');
    await settle(200);
    spy.mockRestore();
    expect(window.location.pathname).toBe('/prev');
    expect(window.location.search).toBe('');
  });

  it('router.push from code with a layer open writes the new page under nothing of ours: one Back returns', async () => {
    pushLayer(() => undefined);
    act(() => {
      window.history.pushState({}, '', '/workouts');
    });
    await settle(200);
    expect(window.location.pathname).toBe('/workouts');
    await userBack();
    expect(window.location.pathname).toBe('/workouts/w1');
    expect(seq()).toBe(base);
  });

  it('openLayer and useHistoryLayer share one stack: Back closes the address pop-up first, then the dialog under it', async () => {
    const d = document.createElement('dialog');
    document.body.append(d);
    openLayer(d);
    const onBack = vi.fn();
    function Pop() {
      useHistoryLayer({ id: 'assign-x', onBack });
      return null;
    }
    act(() => root.render(createElement(Pop)));
    await settle();
    expect(new URL(window.location.href).searchParams.get('sheet')).toBe('assign-x');
    await userBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(d.open).toBe(true);
    expect(new URL(window.location.href).searchParams.get('sheet')).toBeNull();
    act(() => root.render(null));
    await userBack();
    expect(d.open).toBe(false);
    expect(seq()).toBe(base);
    d.remove();
  });

  it('a pop-up in the address closing while the router queues a write: the write drops ?sheet=, and the step is hidden from the router', async () => {
    const layer = pushLayer(() => undefined, { address: { param: 'sheet', id: 'rename-w1' } });
    expect(new URL(window.location.href).searchParams.get('sheet')).toBe('rename-w1');
    const router = vi.fn();
    window.addEventListener('popstate', router);
    const closed = layer.release();
    // A server action's refresh commits mid-close: the router writes its (stale) address with the pop-up in it.
    window.history.replaceState({ refreshed: true }, '', '/workouts/w1?sheet=rename-w1');
    await act(() => closed);
    await settle();
    window.removeEventListener('popstate', router);
    // It never knew the ?sheet= (see the next test), so it has nothing to restore.
    expect(router).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1');
    expect((window.history.state as { refreshed?: boolean }).refreshed).toBe(true);
    expect(seq()).toBe(base);
  });

  it('a pop-up\'s ?sheet= is kept from the router: written with its own state, its writes keep it, and Back is hidden', async () => {
    // Next's router state on the page's entry. Next's history patch passes a write carrying it straight through; one
    // without it is a navigation ("restore"), which throws away a server action still saving and reloads the page.
    const tree = { tree: ['page'], renderedSearch: '' };
    window.history.replaceState({ ...(window.history.state as object), __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: tree }, '', '/workouts/w1');
    pushLayer(() => undefined, { address: { param: 'sheet', id: 'move-w1' } });
    const state = window.history.state as { __NA?: boolean; __PRIVATE_NEXTJS_INTERNALS_TREE?: unknown };
    expect(new URL(window.location.href).searchParams.get('sheet')).toBe('move-w1');
    expect(state.__NA).toBe(true);
    expect(state.__PRIVATE_NEXTJS_INTERNALS_TREE).toBe(tree);

    // A server action's refresh: the router writes the address it knows, without the ?sheet=.
    window.history.replaceState({ __NA: true, refreshed: true }, '', '/workouts/w1');
    await settle();
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1?sheet=move-w1');
    expect((window.history.state as { refreshed?: boolean }).refreshed).toBe(true);

    const router = vi.fn();
    window.addEventListener('popstate', router);
    await userBack();
    window.removeEventListener('popstate', router);
    expect(router).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1');
    expect(seq()).toBe(base);
  });

  it('the page changing its address under a pop-up in it (replaceParam): the page\'s entry gets it, so Back lands there', async () => {
    window.history.replaceState({ ...(window.history.state as object), __NA: true }, '', '/workouts/w1');
    pushLayer(() => undefined, { address: { param: 'sheet', id: 'move-w1' } });
    // replaceParam builds on the address, so its write carries the ?sheet= (here before the new choice).
    window.history.replaceState({ __NA: true, tab: 'notes' }, '', '/workouts/w1?sheet=move-w1&tab=notes');
    await settle(200);
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1?tab=notes&sheet=move-w1');
    const router = vi.fn();
    window.addEventListener('popstate', router);
    await userBack();
    window.removeEventListener('popstate', router);
    // Hidden from the router, which already has this address.
    expect(router).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1?tab=notes');
    expect((window.history.state as { tab?: string }).tab).toBe('notes');
    expect(seq()).toBe(base);
  });

  it('a pop-up closed while the page\'s new address is written under it stays closed (its ?sheet= goes)', async () => {
    const layer = pushLayer(() => undefined, { address: { param: 'sheet', id: 'invite-a' } });
    // replaceParam's write, built on the address: it carries the ?sheet=.
    window.history.replaceState({ __NA: true }, '', '/workouts/w1?sheet=invite-a&tab=notes');
    // Escape at once, while the write is stepping back under it.
    await act(() => layer.release());
    // Next's history write for that change comes after, still carrying it.
    window.history.replaceState({ __NA: true, later: true }, '', '/workouts/w1?sheet=invite-a&tab=notes');
    await settle(200);
    expect((window.history.state as { later?: boolean }).later).toBe(true);
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1?tab=notes');
    expect(seq()).toBe(base);
  });

  it('a pop-up in the address opened over another one: Back lands on the first with its own ?sheet=', async () => {
    pushLayer(() => undefined, { address: { param: 'sheet', id: 'invite-a' } });
    pushLayer(() => undefined, { address: { param: 'sheet', id: 'plan-a' } });
    expect(new URL(window.location.href).searchParams.get('sheet')).toBe('plan-a');
    await userBack();
    expect(new URL(window.location.href).searchParams.get('sheet')).toBe('invite-a');
    await userBack();
    expect(new URL(window.location.href).searchParams.get('sheet')).toBeNull();
    expect(seq()).toBe(base);
  });

  it('a router write that differs only in the order of its parameters is written in place (no step under the pop-up)', async () => {
    window.history.replaceState(window.history.state, '', '/workouts/w1?b=1&a=2');
    pushLayer(() => undefined, { address: { param: 'sheet', id: 'move-w1' } });
    expect(window.location.search).toBe('?b=1&a=2&sheet=move-w1');
    const at = seq();
    const go = vi.spyOn(window.history, 'go');
    // Next's canonical URL for the same address, in its own order (a server action's refresh).
    window.history.replaceState({ __NA: true, refreshed: true }, '', '/workouts/w1?a=2&sheet=move-w1&b=1');
    await settle();
    expect(go).not.toHaveBeenCalled();
    go.mockRestore();
    expect(historySettling()).toBe(false);
    expect(seq()).toBe(at);
    expect((window.history.state as { refreshed?: boolean }).refreshed).toBe(true);
    expect(window.location.search).toBe('?b=1&a=2&sheet=move-w1');
    await userBack();
    expect(window.location.search).toBe('?b=1&a=2');
    expect(seq()).toBe(base);
  });

  it('a step under the pop-up the browser never reports: nothing is pushed twice, and the write lands where it is', async () => {
    pushLayer(() => undefined, { address: { param: 'sheet', id: 'move-w1' } });
    const length = window.history.length;
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    window.history.replaceState({ __NA: true, tab: 'notes' }, '', '/workouts/w1?sheet=move-w1&tab=notes');
    await settle(4_500);
    go.mockRestore();
    expect(window.history.length).toBe(length);
    expect(window.location.search).toBe('?sheet=move-w1&tab=notes');
    expect((window.history.state as { tab?: string }).tab).toBe('notes');
    await userBack();
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1');
    expect(seq()).toBe(base);
  }, 10_000);

  it('a router write naming another pop-up (a leftover ?sheet= from a reload) gets the open one\'s id', async () => {
    pushLayer(() => undefined, { address: { param: 'sheet', id: 'move-w1' } });
    window.history.replaceState({ __NA: true }, '', '/workouts/w1?sheet=delete-w9');
    await settle();
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1?sheet=move-w1');
    await userBack();
    expect(window.location.pathname + window.location.search).toBe('/workouts/w1');
    expect(seq()).toBe(base);
  });
});

describe('links inside a layer', () => {
  function link(href: string): HTMLAnchorElement {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = 'Go';
    document.body.append(a);
    return a;
  }

  it('a link in a pop-up that is in the address is followed after the router has had the step back', async () => {
    pushLayer(() => undefined, { address: { param: 'sheet', id: 'delete-w1' } });
    // The router's own popstate listener runs after ours, and a browser runs pending promise callbacks between the
    // two. Its "restore" replaces any navigation started before it, so the link must wait for the next task.
    let inStepBack = false;
    const router = () => {
      inStepBack = true;
      setTimeout(() => (inStepBack = false), 0);
    };
    window.addEventListener('popstate', router);
    const a = link('/programs');
    const followed: boolean[] = [];
    const onLink = (e: Event) => {
      if (e.target !== a) return;
      e.preventDefault();
      followed.push(inStepBack);
    };
    document.addEventListener('click', onLink);
    act(() => a.click());
    // Not followed straight away: the pop-up's entry comes off first.
    expect(followed).toEqual([]);
    await settle(200);
    window.removeEventListener('popstate', router);
    document.removeEventListener('click', onLink);
    a.remove();
    // Followed once, after the step back's task (not inside it, where the router would then undo it).
    expect(followed).toEqual([false]);
    // Back from where the link goes lands on the page under the pop-up, not on it.
    expect(seq()).toBe(base);
    expect(window.location.search).toBe('');
  });

  it('a link taken out of the page while the layers come off goes through the router', async () => {
    // Two layers (a menu item that opened a pop-up): their entries come off first, then the link is followed.
    pushLayer(() => undefined);
    await settle(10);
    const layer = pushLayer(() => undefined);
    await settle(10);
    const a = link('/programs?x=1');
    const push = vi.fn();
    const w = window as unknown as { next?: { router?: { push: (href: string) => void } } };
    w.next = { router: { push } };
    act(() => a.click());
    a.remove();
    await settle(200);
    delete w.next;
    expect(push).toHaveBeenCalledWith('/programs?x=1');
    void layer;
  });

  it('a link to another page in the one layer on top goes at once, and that page takes the layer\'s entry', async () => {
    const onBack = vi.fn();
    const layer = pushLayer(onBack);
    await settle(10);
    const layerSeq = seq();
    expect(layerSeq).toBeGreaterThan(base);
    const length = window.history.length;
    const a = link('/programs');
    let prevented: boolean | null = null;
    const onLink = (e: Event) => {
      if (e.target !== a) return;
      prevented = e.defaultPrevented;
      e.preventDefault();
    };
    document.addEventListener('click', onLink);
    act(() => a.click());
    document.removeEventListener('click', onLink);
    a.remove();
    // Not held back for a step back (that is what raced the router on a slow iPad).
    expect(prevented).toBe(false);
    // The layer closes as the link is followed: nothing to step over.
    await act(() => layer.release());
    await settle(10);
    expect(window.history.length).toBe(length);
    // The router's push for that page (seconds later, on a slow connection) is written over the layer's entry.
    await settle(100);
    window.history.pushState({ router: true }, '', '/programs');
    expect(window.location.pathname).toBe('/programs');
    expect(window.history.length).toBe(length);
    // Back from it lands on the page the layer was opened on, and the layer isn't asked about it.
    await userBack();
    expect(window.location.pathname).toBe('/workouts/w1');
    expect(seq()).toBe(base);
    expect(onBack).not.toHaveBeenCalled();
    // Only that one push: the next is an ordinary push again (a new entry on top).
    const before = seq();
    window.history.pushState({ router: true }, '', '/programs');
    expect(seq()).toBeGreaterThan(before);
    await userBack();
    expect(window.location.pathname).toBe('/workouts/w1');
  });

  it('pressing a link, dragging off and letting go elsewhere leaves the layer as it was', async () => {
    const onBack = vi.fn();
    pushLayer(onBack);
    await settle(10);
    const layerSeq = seq();
    const a = link('/programs');
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    act(() => {
      a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      // The browser clicks what the press and the release have in common.
      elsewhere.click();
    });
    a.remove();
    elsewhere.remove();
    await settle(10);
    // Still the layer's entry, and Back closes the layer as usual (and lands on the page under it).
    expect(seq()).toBe(layerSeq);
    await userBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(seq()).toBe(base);
    // Nothing left waiting to take over a later push.
    window.history.pushState({ router: true }, '', '/programs');
    expect(seq()).toBeGreaterThan(base);
    await userBack();
    expect(seq()).toBe(base);
  });

  it('Back right after pressing a link in a layer still closes the layer', async () => {
    const onBack = vi.fn();
    pushLayer(onBack);
    await settle(10);
    const a = link('/programs');
    act(() => {
      a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    });
    a.remove();
    await userBack();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(seq()).toBe(base);
  });

  it('a link to another part of the same page in a layer still steps back over the layer first', async () => {
    pushLayer(() => undefined);
    await settle(10);
    const a = link('/workouts/w1?tab=2');
    let followed = 0;
    const onLink = (e: Event) => {
      if (e.target !== a) return;
      followed++;
      e.preventDefault();
    };
    document.addEventListener('click', onLink);
    act(() => a.click());
    // Held back while the layer's entry comes off, then followed once.
    expect(followed).toBe(0);
    await settle(200);
    document.removeEventListener('click', onLink);
    a.remove();
    expect(followed).toBe(1);
    expect(seq()).toBe(base);
  });

  it('leaves new-tab, download and outside links to the browser', async () => {
    pushLayer(() => undefined);
    for (const set of [
      (a: HTMLAnchorElement) => (a.target = '_blank'),
      (a: HTMLAnchorElement) => a.setAttribute('download', ''),
      (a: HTMLAnchorElement) => (a.href = 'https://example.com/x'),
    ]) {
      const a = link('/programs');
      set(a);
      let prevented: boolean | null = null;
      const spy = (e: Event) => {
        prevented = e.defaultPrevented;
        e.preventDefault();
      };
      a.addEventListener('click', spy);
      act(() => a.click());
      a.remove();
      expect(prevented).toBe(false);
    }
    await settle();
    expect(seq()).toBeGreaterThan(base);
  });
});
