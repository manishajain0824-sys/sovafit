import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake of the shared Realtime client that behaves like realtime-js where it matters: channel(topic) hands back a
// channel with that topic that is still there (a removal finishes later), and subscribe() on a channel that is not
// closed does nothing.
type Binding = { filter: { event: string; table: string; filter: string }; cb: (p: { new: unknown }) => void };
class FakeChannel {
  bindings: Binding[] = [];
  state: 'closed' | 'joined' | 'leaving' = 'closed';
  statusCb: ((s: string) => void) | null = null;
  constructor(readonly topic: string) {}
  on(_type: string, filter: Binding['filter'], cb: Binding['cb']) {
    this.bindings.push({ filter, cb });
    return this;
  }
  subscribe(cb: (s: string) => void) {
    if (this.state !== 'closed') return this;
    this.state = 'joined';
    this.statusCb = cb;
    cb('SUBSCRIBED');
    return this;
  }
  /** The server sends a change of a row: every binding of that event gets it, while joined. */
  emit(event: 'INSERT' | 'UPDATE', row: Record<string, unknown>) {
    if (this.state !== 'joined') return;
    for (const b of this.bindings) if (b.filter.event === event || b.filter.event === '*') b.cb({ new: row });
  }
}

const h = vi.hoisted(() => ({
  channels: new Map<string, unknown>(),
  all: [] as unknown[],
  setAuth: vi.fn(() => Promise.resolve()),
  appState: [] as ((s: string) => void)[],
  uuid: 0,
}));

vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${++h.uuid}` }));
vi.mock('./use-focus-effect', () => ({ useFocusEffect: () => undefined }));
vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_e: string, cb: (s: string) => void) => {
      h.appState.push(cb);
      return { remove: () => h.appState.splice(h.appState.indexOf(cb), 1) };
    },
  },
}));
vi.mock('./supabase', () => ({
  supabase: {
    channel: (topic: string) => {
      const existing = h.channels.get(topic);
      if (existing) return existing;
      const c = new FakeChannel(topic);
      h.channels.set(topic, c);
      h.all.push(c);
      return c;
    },
    removeChannel: (c: FakeChannel) => {
      // Leaving takes a moment: the topic is still handed out until it has gone.
      c.state = 'leaving';
      setTimeout(() => {
        c.state = 'closed';
        h.channels.delete(c.topic);
      }, 50);
      return Promise.resolve('ok');
    },
    realtime: { setAuth: h.setAuth },
  },
}));

import { subscribeTodayLogs } from './today-live';

const flush = () => new Promise((r) => setTimeout(r, 0));
const channels = () => h.all as FakeChannel[];
const joined = () => channels().filter((c) => c.state === 'joined');

describe('subscribeTodayLogs', () => {
  beforeEach(() => {
    h.channels.clear();
    h.all.length = 0;
    h.appState.length = 0;
    h.setAuth.mockClear();
  });

  it('listens to INSERT and UPDATE of the client\'s own logs only, after loading the token', async () => {
    const onRow = vi.fn();
    subscribeTodayLogs('me', { onRow, onCatchUp: vi.fn() });
    expect(joined()).toHaveLength(0); // waits for setAuth before joining
    await flush();
    expect(h.setAuth).toHaveBeenCalledTimes(1);
    const [c] = joined();
    expect(c.bindings.map((b) => b.filter)).toEqual([
      { event: 'INSERT', schema: 'public', table: 'workout_logs', filter: 'client_id=eq.me' },
      { event: 'UPDATE', schema: 'public', table: 'workout_logs', filter: 'client_id=eq.me' },
    ]);
    c.emit('UPDATE', { id: 'log-1', logged_by: 'coach', status: 'in_progress' });
    expect(onRow).toHaveBeenCalledWith({ id: 'log-1', logged_by: 'coach', status: 'in_progress' });
  });

  it('keeps listening after a quick blur and refocus (a fresh topic while the old channel is still leaving)', async () => {
    const leave = subscribeTodayLogs('me', { onRow: vi.fn(), onCatchUp: vi.fn() });
    await flush();
    leave();
    const onRow = vi.fn();
    subscribeTodayLogs('me', { onRow, onCatchUp: vi.fn() });
    await flush();
    const live = joined();
    expect(live).toHaveLength(1);
    expect(channels()).toHaveLength(2);
    await new Promise((r) => setTimeout(r, 80)); // the old channel has gone by now
    live[0].emit('UPDATE', { id: 'log-1', logged_by: 'coach', status: 'in_progress' });
    expect(onRow).toHaveBeenCalledTimes(1);
  });

  it('catches up on each join and when the app comes back to the foreground', async () => {
    const onCatchUp = vi.fn();
    subscribeTodayLogs('me', { onRow: vi.fn(), onCatchUp });
    await flush();
    expect(onCatchUp).toHaveBeenCalledTimes(1); // the first join: a change may have landed before it
    const [c] = joined();
    c.statusCb!('SUBSCRIBED'); // a rejoin after a drop
    expect(onCatchUp).toHaveBeenCalledTimes(2);
    h.appState.forEach((cb) => cb('background'));
    expect(onCatchUp).toHaveBeenCalledTimes(2);
    h.appState.forEach((cb) => cb('active'));
    expect(onCatchUp).toHaveBeenCalledTimes(3);
  });

  it('calls nothing once left, and never joins when left before the token loaded', async () => {
    const onRow = vi.fn();
    const onCatchUp = vi.fn();
    const leave = subscribeTodayLogs('me', { onRow, onCatchUp });
    leave();
    await flush();
    expect(joined()).toHaveLength(0);
    h.appState.forEach((cb) => cb('active'));
    expect(h.appState).toHaveLength(0);
    expect(onCatchUp).not.toHaveBeenCalled();

    const leave2 = subscribeTodayLogs('me', { onRow, onCatchUp });
    await flush();
    const [c] = joined();
    onCatchUp.mockClear();
    leave2();
    c.state = 'joined'; // a late change delivered while leaving
    c.emit('UPDATE', { id: 'log-1', logged_by: 'coach', status: 'in_progress' });
    c.statusCb!('SUBSCRIBED');
    expect(onRow).not.toHaveBeenCalled();
    expect(onCatchUp).not.toHaveBeenCalled();
  });
});
