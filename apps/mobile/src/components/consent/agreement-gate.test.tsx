import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// No renderer in this app: a very small stand-in for React's hooks runs one component as a function, so the gate's own
// effects (when it reads, when it shows, when it steps aside) are tested.
const hooks = vi.hoisted(() => {
  type Cell = { value?: unknown; deps?: unknown[] | undefined; cleanup?: (() => void) | undefined };
  let cells: Cell[] = [];
  let at = 0;
  let effects: (() => void)[] = [];
  let dirty = false;
  const cell = (init: () => Cell) => (cells[at++] ??= init());
  return {
    reset: () => {
      cells.forEach((c) => c.cleanup?.());
      cells = [];
    },
    run<T>(render: () => T): T {
      let out: T;
      do {
        dirty = false;
        at = 0;
        effects = [];
        out = render();
        effects.forEach((f) => f());
      } while (dirty);
      return out;
    },
    react: {
      useState(initial: unknown) {
        const c = cell(() => ({ value: initial }));
        const set = (v: unknown) => {
          const next = typeof v === 'function' ? (v as (p: unknown) => unknown)(c.value) : v;
          if (next !== c.value) {
            c.value = next;
            dirty = true;
          }
        };
        return [c.value, set];
      },
      useRef: (initial: unknown) => cell(() => ({ value: { current: initial } })).value,
      useEffect(f: () => (() => void) | undefined, deps?: unknown[]) {
        const c = cell(() => ({ deps: undefined }));
        if (c.deps && deps && deps.every((d, i) => d === c.deps?.[i])) return;
        c.deps = deps;
        effects.push(() => {
          c.cleanup?.();
          c.cleanup = f();
        });
      },
    },
  };
});
type Fake = {
  session: unknown;
  workspace: unknown;
  activeLog: { log: unknown; pending: unknown[]; ready: boolean };
  pathname: string;
  onState?: (s: string) => void;
};
type Page = { raise: number; onTouching: (down: boolean) => void };
const app = vi.hoisted(() => {
  const fake: Fake = { session: null, workspace: null, activeLog: { log: null, pending: [], ready: true }, pathname: '/' };
  return Object.assign(fake, { ask: vi.fn<(userId: string) => Promise<boolean>>(), flush: vi.fn(), router: { dismiss: vi.fn(), dismissTo: vi.fn(), push: vi.fn() }, pages: ['(tabs)'] });
});

vi.mock('react', async (original) => ({ ...(await original<object>()), ...hooks.react }));
vi.mock('react-native', () => ({
  AppState: { addEventListener: (_: string, f: (s: string) => void) => ((app.onState = f), { remove: () => undefined }) },
  StyleSheet: { create: (s: unknown) => s },
  View: 'View',
}));
vi.mock('expo-router', () => ({ usePathname: () => app.pathname, useRouter: () => app.router,
  useNavigationContainerRef: () => ({ getRootState: () => ({ type: 'stack', index: app.pages.length - 1, routes: app.pages.map((name) => ({ name })) }) }) }));
vi.mock('@/lib/session', () => ({ useSession: () => ({ session: app.session, workspace: app.workspace }) }));
vi.mock('@/lib/use-active-log', () => ({ useActiveLog: () => app.activeLog }));
vi.mock('@/lib/join-consent-api', () => ({ askExistingClient: app.ask, agreementQueue: { flush: app.flush } }));
vi.mock('./agreement-question', () => ({ AgreementQuestion: 'AgreementQuestion' }));

const { AgreementGate, RAISE_MS } = await import('./agreement-gate');
const { openSheets } = await import('../../lib/open-sheets');
const { discardGuards } = await import('../../lib/discard-guards');

type El = { type: unknown; key: string | null; props: { children?: unknown } & Record<string, unknown> };
const render = () => hooks.run(() => AgreementGate({ children: 'the app' }));
/** Lets the reads answer, then draws again. */
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
  return render();
};
const parts = (el: El) => el.props.children as [El, El | null];
const question = (el: El) => parts(el)[1];
const reopen = () => {
  app.onState?.('background');
  app.onState?.('active');
};

beforeEach(() => {
  hooks.reset();
  vi.useFakeTimers();
  vi.clearAllMocks();
  Object.assign(app, {
    session: { user: { id: 'u1' } },
    workspace: { workspaceId: 'w1' },
    activeLog: { log: null, pending: [], ready: true },
    pathname: '/',
    pages: ['(tabs)'],
  });
  app.ask.mockResolvedValue(true);
});

describe('AgreementGate', () => {
  it('covers the app, still mounted underneath, once the server says something is missing', async () => {
    expect(question(render())).toBeNull();
    const el = await settle();
    expect(question(el)?.props.userId).toBe('u1');
    expect(parts(el)[0].props).toMatchObject({ children: 'the app', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
  });

  it('is only the app when there is nothing to ask', async () => {
    app.ask.mockResolvedValue(false);
    render();
    const el = await settle();
    expect(parts(el)[1]).toBeNull();
    expect(parts(el)[0].props).toMatchObject({ children: 'the app', accessibilityElementsHidden: false });
  });

  it('goes away when they carry on, and is not asked again until the next open', async () => {
    render();
    (question(await settle())?.props.onDone as () => void)();
    app.ask.mockResolvedValue(false);
    expect(question(await settle())).toBeNull();
    expect(app.ask).toHaveBeenCalledTimes(1);
    reopen();
    render();
    expect(question(await settle())).toBeNull();
    expect(app.ask).toHaveBeenCalledTimes(2);
  });

  it('asks nobody without a coach, and not before the phone’s workout is read', async () => {
    app.workspace = null;
    render();
    await settle();
    app.workspace = { workspaceId: 'w1' };
    app.activeLog = { log: null, pending: [], ready: false };
    render();
    await settle();
    expect(app.ask).not.toHaveBeenCalled();
    app.activeLog = { log: null, pending: [], ready: true };
    render();
    expect(question(await settle())).not.toBeNull();
  });

  it.each([
    ['a workout in progress or uploading', { log: {}, pending: [], ready: true }],
    ['a finished workout still unsent', { log: null, pending: [{}], ready: true }],
  ])('waits for the next open with %s', async (_what, activeLog) => {
    app.activeLog = activeLog;
    render();
    await settle();
    expect(app.ask).not.toHaveBeenCalled();
    app.activeLog = { log: null, pending: [], ready: true };
    render();
    expect(question(await settle())).toBeNull();
    reopen();
    render();
    expect(question(await settle())).not.toBeNull();
  });

  it('never covers a workout started while the server was answering, or one that appears later', async () => {
    render();
    app.activeLog = { log: {}, pending: [], ready: true };
    render();
    expect(question(await settle())).toBeNull();

    hooks.reset();
    app.activeLog = { log: null, pending: [], ready: true };
    render();
    expect(question(await settle())).not.toBeNull();
    app.activeLog = { log: {}, pending: [], ready: true };
    expect(question(render())).toBeNull();
    app.activeLog = { log: null, pending: [], ready: true };
    expect(question(await settle())).toBeNull();
  });

  it('stays while they read the terms, and goes away if the app comes back with no signal', async () => {
    render();
    await settle();
    reopen();
    expect(question(render())).not.toBeNull();
    expect(question(await settle())).not.toBeNull();
    app.ask.mockResolvedValue(false);
    reopen();
    render();
    expect(question(await settle())).toBeNull();
  });

  it('a pulled-down Control Centre is not an open', async () => {
    render();
    await settle();
    app.onState?.('inactive');
    app.onState?.('active');
    render();
    expect(app.ask).toHaveBeenCalledTimes(1);
  });

  it('sends a waiting yes at launch, on return and while the app is open, with or without a coach', async () => {
    app.workspace = null;
    render();
    expect(app.flush).toHaveBeenCalledWith('u1');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(app.flush).toHaveBeenCalledTimes(2);
    reopen();
    render();
    expect(app.flush).toHaveBeenCalledTimes(3);
  });
});

describe('AgreementGate and Delete account', () => {
  const go = (pathname: string) => {
    app.pathname = pathname;
    return render();
  };
  const asked = async () => {
    render();
    expect(question(await settle())).not.toBeNull();
  };

  it('steps aside there, usable by screen readers too, and covers whatever screen comes next', async () => {
    await asked();
    for (const next of ['/', '/privacy', '/messages']) {
      const there = go('/delete-account');
      expect(question(there)).toBeNull();
      expect(parts(there)[0].props).toMatchObject({ accessibilityElementsHidden: false, importantForAccessibility: 'auto' });
      expect(question(go(next))?.props.userId, next).toBe('u1');
    }
    expect(app.ask).toHaveBeenCalledTimes(1);
  });

  // With no screen to go back to, both ways out of Delete account open Privacy (the wiring test below holds that).
  it.each(['‹', 'Keep my account'])('%s with nothing to go back to: Privacy opens under the question', async () => {
    await asked();
    go('/delete-account');
    const el = go('/privacy');
    expect(question(el)?.props.userId).toBe('u1');
    expect(parts(el)[0].props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
  });

  it('opened from Settings with no question up, they go back to Privacy as today', async () => {
    app.ask.mockResolvedValue(false);
    render();
    await settle();
    for (const pathname of ['/privacy', '/delete-account', '/privacy']) {
      const el = go(pathname);
      expect(parts(el)[1]).toBeNull();
      expect(parts(el)[0].props).toMatchObject({ accessibilityElementsHidden: false });
    }
  });

  it('stays asked when the app comes back from the background there, even with no signal', async () => {
    await asked();
    go('/delete-account');
    app.ask.mockResolvedValue(false);
    reopen();
    render();
    expect(question(await settle())).toBeNull();
    expect(question(go('/'))).not.toBeNull();
  });

  it.each([true, false])('stays asked when a check answers %s after they went there', async (answer) => {
    await asked();
    app.ask.mockResolvedValue(answer);
    reopen();
    render();
    go('/delete-account');
    expect(question(await settle())).toBeNull();
    expect(question(go('/'))).not.toBeNull();
  });

  it('never comes up on top when it was not up, nor straight after', async () => {
    render();
    go('/delete-account');
    expect(question(await settle())).toBeNull();
    reopen();
    render();
    expect(question(await settle())).toBeNull();
    expect(question(go('/'))).toBeNull();
  });

  it.each([
    ['a workout', { log: {}, pending: [], ready: true }],
    ['an unsent workout', { log: null, pending: [{}], ready: true }],
  ])('%s appearing there still drops it until the next open', async (_what, activeLog) => {
    await asked();
    go('/delete-account');
    app.activeLog = activeLog;
    render();
    app.activeLog = { log: null, pending: [], ready: true };
    render();
    expect(question(go('/'))).toBeNull();
  });

  it('is gone once the account is deleted, before and after the sign-out', async () => {
    await asked();
    go('/delete-account');
    expect(question(go('/account-deleted'))).toBeNull();
    app.session = null;
    app.workspace = null;
    expect(question(await settle())).toBeNull();
    expect(question(go('/sign-in'))).toBeNull();
  });

  it('comes back as they left it when the yes is already kept: ticked, no new question', async () => {
    render();
    const el = question(await settle());
    expect(el?.props.kept).toBe(false);
    (el?.props.onKept as () => void)();
    expect(question(render())?.props.kept).toBe(true);
    go('/delete-account');
    const back = question(go('/'));
    expect(back?.props.kept).toBe(true);
    (back?.props.onDone as () => void)();
    expect(question(render())).toBeNull();
  });
});

describe('AgreementGate over pop-ups and sheets', () => {
  const raised = (el: El) => (question(el)?.props as Page | undefined)?.raise;

  it('goes back on top once a screen opened behind it has slid in', async () => {
    render();
    await settle();
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    const before = raised(render()) ?? 0;
    app.pathname = '/food/add';
    render();
    await vi.advanceTimersByTimeAsync(RAISE_MS - 1);
    expect(raised(render())).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(raised(render())).toBe(before + 1);
  });

  it('waits while a finger is on it: drawing it again would lose the tap', async () => {
    render();
    const page = question(await settle())?.props as Page;
    const before = page.raise;
    page.onTouching(true);
    await vi.advanceTimersByTimeAsync(RAISE_MS * 3);
    expect(raised(render())).toBe(before);
    page.onTouching(false);
    expect(raised(render())).toBe(before);
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    expect(raised(render())).toBe(before + 1);
    page.onTouching(true); // nothing opened since: an ordinary tap doesn't draw it again
    page.onTouching(false);
    await vi.advanceTimersByTimeAsync(RAISE_MS * 3);
    expect(raised(render())).toBe(before + 1);
  });

  it('a touch cut off by the page going away holds nothing up when it is back', async () => {
    render();
    const page = question(await settle())?.props as Page;
    page.onTouching(true);
    app.pathname = '/delete-account';
    render();
    app.pathname = '/';
    const before = raised(render()) ?? 0;
    app.pathname = '/food/add';
    render();
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    expect(raised(render())).toBe(before + 1);
  });

  it.each([50, 5000])('stays as it is on the way back from Delete account after %i ms: nothing opened, so no tap can be lost', async (stay) => {
    render();
    await settle();
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    app.pathname = '/delete-account';
    render();
    await vi.advanceTimersByTimeAsync(stay);
    app.pathname = '/';
    const before = raised(render()) ?? 0;
    await vi.advanceTimersByTimeAsync(RAISE_MS * 3);
    expect(raised(render())).toBe(before);
  });

  it('a link that opens another page from Delete account: goes on top of that', async () => {
    render();
    await settle();
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    app.pathname = '/delete-account';
    render();
    app.pathname = '/food/add';
    const before = raised(render()) ?? 0;
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    expect(raised(render())).toBe(before + 1);
  });

  it('a sheet that opened just before it came up is still sliding in: goes on top of that too', async () => {
    let answer!: (ask: boolean) => void;
    app.ask.mockReturnValue(new Promise((r) => (answer = r)));
    render();
    await vi.advanceTimersByTimeAsync(RAISE_MS * 2);
    const close = openSheets.open(() => undefined);
    answer(true);
    const before = raised(await settle()) ?? 0;
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    expect(raised(render())).toBe(before + 1);
    close();
  });

  it('and when a sheet opens behind it', async () => {
    render();
    await settle();
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    const before = raised(render()) ?? 0;
    const close = openSheets.open(vi.fn());
    await vi.advanceTimersByTimeAsync(RAISE_MS);
    expect(raised(render())).toBe(before + 1);
    close();
  });

  it('Delete account: sheets have gone and pop-ups close before it opens; after their yes the app starts again on Today', async () => {
    const sheet = vi.fn();
    const close = openSheets.open(sheet);
    app.pathname = '/food/add';
    app.pages = ['(tabs)', 'progress-detail/body', 'food/add', 'food/search'];
    render();
    const el = await settle();
    sheet.mockClear();
    (question(el)?.props.onDelete as () => void)();
    (question(el)?.props.onDelete as () => void)(); // a second tap meanwhile does nothing
    expect(sheet).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
    await vi.advanceTimersByTimeAsync(0);
    expect(app.router.dismiss).not.toHaveBeenCalled(); // the sheet is still leaving
    expect(app.router.push).not.toHaveBeenCalled();
    (sheet.mock.lastCall?.[0] as () => void)();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.router.dismiss).toHaveBeenCalledExactlyOnceWith(2); // the ordinary page under them stays
    expect(app.router.dismiss.mock.invocationCallOrder[0]).toBeLessThan(app.router.push.mock.invocationCallOrder[0] ?? 0);
    expect(app.router.push).toHaveBeenCalledExactlyOnceWith('/delete-account');
    app.pathname = '/delete-account';
    render();
    expect(sheet).toHaveBeenLastCalledWith(expect.any(Function));
    app.pathname = '/';
    const again = question(render());
    expect(again).not.toBeNull();
    expect(sheet).toHaveBeenLastCalledWith(expect.any(Function)); // not over the question
    const pages = parts(render())[0].key;
    expect(app.router.dismissTo).not.toHaveBeenCalled(); // nothing moves while they are being asked
    (again?.props.onDone as () => void)();
    expect(parts(render())[0].key).not.toBe(pages); // every page is drawn anew, the old sheet with it
    expect(app.router.dismissTo).toHaveBeenCalledExactlyOnceWith('/today');
    expect(sheet).toHaveBeenLastCalledWith(expect.any(Function)); // the old sheet never flashes up
    app.pathname = '/today';
    render();
    expect(app.router.dismissTo).toHaveBeenCalledTimes(1);
    close();
  });

  /** To Delete account, and there. */
  const visitDelete = async () => {
    app.pathname = '/progress-detail/body';
    render();
    (question(await settle())?.props.onDelete as () => void)();
    await vi.advanceTimersByTimeAsync(0);
    app.pathname = '/delete-account';
    return parts(render())[0].key;
  };

  it('Delete account over a pop-up with typing in it: the pop-up stops asking "Discard changes?" before it is closed', async () => {
    app.pathname = '/community/new';
    app.pages = ['(tabs)', 'community/new'];
    let stopped!: () => void;
    const letGo = vi.fn((done: (() => void) | null) => void (stopped = done ?? stopped));
    const remove = discardGuards.add(letGo);
    render();
    (question(await settle())?.props.onDelete as () => void)();
    await vi.advanceTimersByTimeAsync(0);
    expect(letGo).toHaveBeenCalledTimes(1);
    expect(app.router.dismiss).not.toHaveBeenCalled(); // it would still ask
    stopped();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.router.dismiss).toHaveBeenCalledExactlyOnceWith(1);
    expect(app.router.push).toHaveBeenCalledExactlyOnceWith('/delete-account');
    remove();
  });

  it.each(['button', 'link'])('by %s: nothing is closed or opened when the question went away while a pop-up stopped asking, and it asks again', async (by) => {
    app.pathname = '/community/new';
    app.pages = ['(tabs)', 'community/new'];
    let stopped!: () => void;
    const letGo = vi.fn((done: (() => void) | null) => void (stopped = done ?? stopped));
    const remove = discardGuards.add(letGo);
    render();
    const el = question(await settle());
    if (by === 'button') (el?.props.onDelete as () => void)();
    else {
      app.pathname = '/delete-account';
      app.pages = ['(tabs)', 'community/new', 'delete-account'];
      render();
    }
    await vi.advanceTimersByTimeAsync(0);
    (el?.props.onDone as () => void)();
    render();
    stopped();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.router.dismiss).not.toHaveBeenCalled();
    expect(app.router.push).not.toHaveBeenCalled();
    expect(letGo).toHaveBeenLastCalledWith(null);
    remove();
  });

  it.each(['a sheet was leaving', 'a pop-up stopped asking'])('a link to Delete account they left again while %s: it is not opened a second time', async (during) => {
    const waits: (() => void)[] = [];
    const wait = (done: (() => void) | null) => void (done && waits.push(done));
    const stop = during === 'a sheet was leaving' ? openSheets.open(wait) : discardGuards.add(wait);
    render();
    await settle();
    app.pathname = '/delete-account';
    app.pages = ['(tabs)', 'community/new', 'delete-account'];
    render();
    await vi.advanceTimersByTimeAsync(0);
    expect(waits).toHaveLength(1);
    app.pathname = '/community/new';
    app.pages = ['(tabs)', 'community/new'];
    expect(question(render())).not.toBeNull();
    waits[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.router.dismiss).not.toHaveBeenCalled();
    expect(app.router.push).not.toHaveBeenCalled();
    stop();
  });

  it('typing is left alone while they only answer the question', async () => {
    app.pages = ['(tabs)', 'community/new'];
    const letGo = vi.fn();
    const remove = discardGuards.add(letGo);
    render();
    (question(await settle())?.props.onDone as () => void)();
    render();
    expect(letGo).not.toHaveBeenCalled();
    remove();
  });

  it('a link to Delete account while asked: the sheet behind the question steps aside too, and Today is fresh after the yes', async () => {
    const sheet = vi.fn((gone: (() => void) | null) => gone?.());
    const close = openSheets.open(sheet);
    app.pathname = '/progress-detail/body';
    render();
    await settle();
    expect(sheet).not.toHaveBeenCalledWith(expect.any(Function));
    app.pathname = '/delete-account';
    app.pages = ['(tabs)', 'progress-detail/body', 'delete-account'];
    render();
    expect(sheet).toHaveBeenLastCalledWith(expect.any(Function));
    await vi.advanceTimersByTimeAsync(0);
    expect(app.router.push).not.toHaveBeenCalled(); // they are there already
    app.pathname = '/progress-detail/body';
    const back = question(render());
    expect(sheet).toHaveBeenLastCalledWith(expect.any(Function));
    (back?.props.onDone as () => void)();
    render();
    expect(app.router.dismissTo).toHaveBeenCalledExactlyOnceWith('/today');
    close();
  });

  it('a link to Delete account under an open pop-up: the pop-up is closed and Delete account opened again, once', async () => {
    app.pathname = '/food/add';
    app.pages = ['(tabs)', 'food/add'];
    render();
    await settle();
    for (const visit of [1, 2]) {
      app.pathname = '/delete-account';
      app.pages = ['(tabs)', 'food/add', 'delete-account'];
      render();
      await vi.advanceTimersByTimeAsync(0);
      expect(app.router.dismiss).toHaveBeenCalledTimes(visit);
      expect(app.router.dismiss).toHaveBeenLastCalledWith(2);
      expect(app.router.push).toHaveBeenCalledTimes(visit);
      app.pages = ['(tabs)', 'delete-account'];
      render();
      await vi.advanceTimersByTimeAsync(0);
      expect(app.router.push).toHaveBeenCalledTimes(visit);
      app.pathname = '/';
      expect(question(render())).not.toBeNull();
    }
  });

  it('Delete account opened with nothing asked leaves sheets, pop-ups and typing as they are', async () => {
    app.ask.mockResolvedValue(false);
    const sheet = vi.fn();
    const letGo = vi.fn();
    const stop = [openSheets.open(sheet), discardGuards.add(letGo)];
    render();
    await settle();
    app.pathname = '/delete-account';
    app.pages = ['(tabs)', 'food/add', 'delete-account'];
    render();
    await vi.advanceTimersByTimeAsync(0);
    expect(sheet).not.toHaveBeenCalledWith(expect.any(Function));
    expect(letGo).not.toHaveBeenCalled();
    expect(app.router.dismiss).not.toHaveBeenCalled();
    stop.forEach((f) => f());
  });

  it('a yes without a trip to Delete account leaves them exactly where they were', async () => {
    app.pathname = '/messages';
    render();
    const el = await settle();
    (question(el)?.props.onDone as () => void)();
    expect(parts(render())[0].key).toBe(parts(el)[0].key);
    expect(app.router.dismissTo).not.toHaveBeenCalled();
  });

  it('a workout that appears while they read Delete account doesn’t take that page away; then Today, where it is resumed', async () => {
    const pages = await visitDelete();
    app.activeLog = { ...app.activeLog, log: { id: 'l1' } };
    expect(parts(render())[0].key).toBe(pages);
    expect(app.router.dismissTo).not.toHaveBeenCalled();
    app.pathname = '/progress-detail/body';
    expect(parts(render())[0].key).not.toBe(pages);
    expect(app.router.dismissTo).toHaveBeenCalledExactlyOnceWith('/today');
  });

  it('an account just deleted, or a coach gone meanwhile, is never sent to Today', async () => {
    const pages = await visitDelete();
    app.pathname = '/account-deleted';
    render();
    app.workspace = null;
    app.pathname = '/home';
    expect(parts(render())[0].key).toBe(pages);
    expect(app.router.dismissTo).not.toHaveBeenCalled();
  });

  it('Delete account does not open when the question went away while a sheet was leaving, and the sheet is back', async () => {
    const sheet = vi.fn();
    const close = openSheets.open(sheet);
    render();
    const el = await settle();
    (question(el)?.props.onDelete as () => void)();
    const gone = sheet.mock.lastCall?.[0] as () => void;
    (question(el)?.props.onDone as () => void)();
    render();
    gone();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.router.push).not.toHaveBeenCalled();
    expect(sheet).toHaveBeenLastCalledWith(null);
    close();
  });
});

describe('where it sits', () => {
  const read = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');
  // Also what makes the fresh start on Today safe: these keep what was started, and only the pages are drawn anew.
  it.each(['ActiveLogProvider', 'MessagesProvider', 'GroupsProvider', 'CommunityProvider', 'FoodProvider', 'FormsProvider'])('wraps every signed-in screen, inside %s', (kept) => {
    const src = read('app/(app)/_layout.tsx');
    const order = [`<${kept}>`, '<AgreementGate>', '<Stack\n', '</Stack>', '</AgreementGate>', `</${kept}>`].map((t) => src.indexOf(t));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
  });

  it('the question itself is taken away when it steps aside, so its box starts empty and Android’s Back is free', () => {
    const src = read('components/consent/agreement-question.tsx');
    expect(src).not.toContain('BackHandler');
    // Ticked again only for a yes already recorded.
    expect(src).toContain('const [ticked, setTicked] = useState(kept);');
  });

  it('Delete account’s two ways out go back, or to Privacy', () => {
    const src = read('app/(app)/delete-account.tsx');
    expect(src).toContain("const back = () => (router.canGoBack() ? router.back() : router.replace('/privacy'));");
    expect(src).toContain('title="Keep my account" onPress={back}');
    expect(src).toContain('<BackCircle testID="delete-account-back" label="Back to Privacy" fallback="/privacy" />');
  });

  it('the deleted screen is outside the signed-in area, and replaces it', () => {
    expect(read('app/_layout.tsx')).toContain('<Stack.Screen name="account-deleted"');
    expect(read('app/(app)/delete-account.tsx')).toContain("router.replace('/account-deleted')");
  });

  it('a yes is recorded only by the screens that draw the whole agreement', () => {
    for (const p of ['app/invite/[token].tsx', 'app/(app)/home.tsx', 'components/consent/agreement-question.tsx']) {
      const src = read(p);
      expect(src, p).toContain('tickNow(');
      expect(src, p).toContain('<AgreementAsk');
    }
    // The join form sends it, and shows it, on the same answer of the switch.
    const form = read('app/invite/[token].tsx');
    expect(form).toContain("const tick = consentOn ? tickNow('join') : null;");
    expect(form).toContain('...(tick ? { agreement: agreementShown() } : {})');
    expect(form).toContain('{consentOn && !offerSignIn ? (\n        <AgreementAsk');
  });
});
