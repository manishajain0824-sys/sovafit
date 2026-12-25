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
const app = vi.hoisted(() => {
  const fake: Fake = { session: null, workspace: null, activeLog: { log: null, pending: [], ready: true }, pathname: '/' };
  return Object.assign(fake, { ask: vi.fn<(userId: string) => Promise<boolean>>(), flush: vi.fn() });
});

vi.mock('react', async (original) => ({ ...(await original<object>()), ...hooks.react }));
vi.mock('react-native', () => ({
  AppState: { addEventListener: (_: string, f: (s: string) => void) => ((app.onState = f), { remove: () => undefined }) },
  StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
  View: 'View',
}));
vi.mock('expo-router', () => ({ usePathname: () => app.pathname }));
vi.mock('@/lib/session', () => ({ useSession: () => ({ session: app.session, workspace: app.workspace }) }));
vi.mock('@/lib/use-active-log', () => ({ useActiveLog: () => app.activeLog }));
vi.mock('@/lib/join-consent-api', () => ({ askExistingClient: app.ask, agreementQueue: { flush: app.flush } }));
vi.mock('@/theme/theme', () => ({ palette: { bg: 'bg' } }));
vi.mock('./agreement-question', () => ({ AgreementQuestion: 'AgreementQuestion' }));

const { AgreementGate } = await import('./agreement-gate');

type El = { type: unknown; props: { children?: unknown } & Record<string, unknown> };
const render = () => hooks.run(() => AgreementGate({ children: 'the app' }) as unknown as El);
/** Lets the reads answer, then draws again. */
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
  return render();
};
const parts = (el: El) => el.props.children as [El, El | null];
const question = (el: El) => {
  const page = parts(el)[1];
  return page ? (page.props.children as El) : null;
};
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

describe('where it sits', () => {
  const read = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');
  it('wraps every signed-in screen, inside the workout in progress', () => {
    const src = read('app/(app)/_layout.tsx');
    const order = ['<ActiveLogProvider>', '<AgreementGate>', '<Stack\n', '</Stack>', '</AgreementGate>', '</ActiveLogProvider>'].map((t) => src.indexOf(t));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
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
