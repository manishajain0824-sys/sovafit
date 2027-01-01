import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The hooks run as functions (no renderer): state is a slot per useState call, a focus effect runs when asked.
const t = vi.hoisted(() => ({
  slots: [] as unknown[],
  at: 0,
  effect: null as null | (() => unknown),
  store: new Map<string, string>(),
  rpc: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const i = t.at++;
    if (!(i in t.slots)) t.slots[i] = initial;
    return [t.slots[i], (v: unknown) => void (t.slots[i] = v)];
  },
  useCallback: (f: unknown) => f,
}));
vi.mock('./use-focus-effect', () => ({ useFocusEffect: (f: () => unknown) => void (t.effect = f) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: (k: string) => Promise.resolve(t.store.get(k) ?? null), setItem: (k: string, v: string) => Promise.resolve(void t.store.set(k, v)) },
}));
vi.mock('./session', () => ({ useSession: () => ({ session: { user: { id: 'u' } }, workspace: { workspaceId: 'w' } }) }));
vi.mock('./supabase', () => ({ supabase: { rpc: t.rpc, functions: { invoke: t.invoke } } }));

let m: typeof import('./assistant-choice');
const focus = async () => {
  t.effect?.();
  await new Promise((r) => setTimeout(r, 0));
};
const server = (choice: { allowed: boolean; decided: boolean }, on: boolean | 'error') => {
  t.rpc.mockImplementation((fn: string) => Promise.resolve({ data: fn === 'my_assistant_choices' ? [{ workspace_id: 'w', ...choice }] : null, error: null }));
  t.invoke.mockResolvedValue(on === 'error' ? { data: null, error: { message: 'x' } } : { data: { on }, error: null });
};
const offline = { data: null, error: { message: 'offline' } };

beforeEach(async () => {
  t.slots.length = 0;
  t.store.clear();
  vi.resetAllMocks();
  vi.resetModules();
  m = await import('./assistant-choice');
});

describe('Today’s one-time notice', () => {
  const notice = () => {
    t.at = 0;
    return m.useAssistantNotice();
  };
  it('is due when Sova is on for the coach and the client has not answered', async () => {
    server({ allowed: true, decided: false }, true);
    notice();
    await focus();
    expect(notice().due).toBe(true);
    expect(t.invoke).toHaveBeenCalledWith('assistant-proxy?for=client', { method: 'GET' });
  });
  it('an answer is saved for the coach’s workspace, and the notice never comes back', async () => {
    server({ allowed: true, decided: false }, true);
    notice();
    await focus();
    await notice().answer(false);
    expect(t.rpc).toHaveBeenCalledWith('set_my_assistant_choice', { p_workspace: 'w', p_allowed: false });
    expect(notice().due).toBe(false);
    t.rpc.mockClear();
    await focus();
    expect(t.rpc).not.toHaveBeenCalled();
    expect(notice().due).toBe(false);
  });
  it('a failed save throws and leaves the notice open', async () => {
    server({ allowed: true, decided: false }, true);
    notice();
    await focus();
    t.rpc.mockResolvedValue(offline);
    await expect(notice().answer(false)).rejects.toThrow();
    expect(notice().due).toBe(true);
  });
  it('pulled down: shown once, nothing saved as an answer', async () => {
    server({ allowed: true, decided: false }, true);
    notice();
    await focus();
    notice().dismiss();
    await focus();
    expect(notice().due).toBe(false);
    expect(t.rpc).not.toHaveBeenCalledWith('set_my_assistant_choice', expect.anything());
  });
  it('the coach has no Sova: no notice, and one question an hour', async () => {
    server({ allowed: true, decided: false }, false);
    notice();
    await focus();
    await focus();
    expect(notice().due).toBe(false);
    expect(t.invoke).toHaveBeenCalledTimes(1);
    expect(t.rpc).not.toHaveBeenCalled();
  });
  it('the check fails: no notice, and it is not asked again on every visit', async () => {
    server({ allowed: true, decided: false }, 'error');
    notice();
    await focus();
    await focus();
    expect(notice().due).toBe(false);
    expect(t.invoke).toHaveBeenCalledTimes(1);
  });
});

describe('Profile’s switch', () => {
  const sw = () => {
    t.at = 0;
    return m.useAssistantChoice();
  };
  it('someone who turned it off always sees it, without asking about the coach', async () => {
    server({ allowed: false, decided: true }, 'error');
    sw();
    await focus();
    expect(sw().choice).toEqual({ workspaceId: 'w', allowed: false, decided: true });
    expect(t.invoke).not.toHaveBeenCalled();
  });
  it('hidden while the coach has no Sova', async () => {
    server({ allowed: true, decided: false }, false);
    sw();
    await focus();
    expect(sw().choice).toBeNull();
  });
  it('a change shows only once it is saved', async () => {
    server({ allowed: true, decided: false }, true);
    sw();
    await focus();
    t.rpc.mockResolvedValueOnce(offline);
    await expect(sw().set(false)).rejects.toThrow();
    expect(sw().choice?.allowed).toBe(true);
    await sw().set(false);
    expect(sw().choice).toEqual({ workspaceId: 'w', allowed: false, decided: true });
  });
});

describe('wiring', () => {
  const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  it('Profile has the switch in Privacy; Today shows the notice only when nothing else is on top', () => {
    expect(source('app/(app)/settings.tsx')).toContain('<AssistantSwitch choice={assistant.choice}');
    expect(source('app/(app)/(tabs)/today.tsx')).toContain("<AssistantNotice clear={data?.kind === 'today' && !welcoming && !going && sheet === null && scanTask === null} />");
  });
});
