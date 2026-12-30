// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { listenForWake, subscribeChanges } from './use-realtime';

/** A stand-in for the shared browser client that, like realtime-js, hands back a still-open channel by topic. */
function fakeClient() {
  const open = new Map<string, { topic: string; subscribed: number }>();
  const removed: string[] = [];
  const calls: string[] = [];
  return {
    open,
    removed,
    calls,
    client: {
      realtime: {
        setAuth: () => {
          calls.push('setAuth');
          return Promise.resolve();
        },
      },
      channel(topic: string) {
        const ch = open.get(topic) ?? { topic, subscribed: 0 };
        open.set(topic, ch);
        const api = {
          topic,
          on: () => api,
          subscribe: () => {
            calls.push('subscribe');
            ch.subscribed += 1;
            return api;
          },
        };
        return api;
      },
      removeChannel(ch: { topic: string }) {
        removed.push(ch.topic);
        return Promise.resolve('ok');
      },
    },
  };
}

const specs = [{ table: 'messages' as const, filter: 'conversation_id=eq.1' }];
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('subscribeChanges', () => {
  it('loads the signed-in token into Realtime before joining, so the first join is not checked as anon', async () => {
    const f = fakeClient();
    subscribeChanges(f.client as never, 'thread-1', specs, { onChange: vi.fn() });
    await settle();
    expect(f.calls).toEqual(['setAuth', 'subscribe']);
  });

  it('uses a different topic on every join, so a remount never reuses a channel that is still leaving', async () => {
    const f = fakeClient();
    const leaveFirst = subscribeChanges(f.client as never, 'thread-1', specs, { onChange: vi.fn() });
    // StrictMode: leave and join again straight away.
    leaveFirst();
    subscribeChanges(f.client as never, 'thread-1', specs, { onChange: vi.fn() });
    await settle();
    const topics = [...f.open.keys()];
    expect(topics).toHaveLength(2);
    expect(new Set(topics).size).toBe(2);
    expect(topics.every((t) => t.startsWith('thread-1:'))).toBe(true);
    // The channel left before its join never subscribes; the second subscribes once. Only the first was removed.
    expect(f.open.get(topics[0]!)?.subscribed).toBe(0);
    expect(f.open.get(topics[1]!)?.subscribed).toBe(1);
    expect(f.removed).toEqual([topics[0]]);
  });
});

describe('subscribeChanges onReady', () => {
  it('runs on the first join, not only on rejoins', async () => {
    let status: ((s: string) => void) | null = null;
    const client = {
      realtime: { setAuth: () => Promise.resolve() },
      channel(topic: string) {
        const api = {
          topic,
          on: () => api,
          subscribe: (cb: (s: string) => void) => {
            status = cb;
            return api;
          },
        };
        return api;
      },
      removeChannel: () => Promise.resolve('ok'),
    };
    const onReady = vi.fn();
    subscribeChanges(client as never, 'inbox', specs, { onChange: vi.fn(), onReady });
    await settle();
    status!('SUBSCRIBED');
    expect(onReady).toHaveBeenCalledTimes(1);
    status!('CHANNEL_ERROR');
    status!('SUBSCRIBED');
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  it('listens to every change unless a spec names an event (reactions: INSERT and UPDATE only)', () => {
    const seen: unknown[] = [];
    const api: { on: (t: string, c: unknown) => typeof api; subscribe: () => typeof api } = {
      on: (_t, config) => {
        seen.push(config);
        return api;
      },
      subscribe: () => api,
    };
    const client = { realtime: { setAuth: () => Promise.resolve() }, channel: () => api, removeChannel: () => Promise.resolve('ok') };
    subscribeChanges(client as never, 'thread', [
      { table: 'group_messages', filter: 'group_id=eq.g' },
      { table: 'group_message_reactions', filter: 'group_id=eq.g', event: 'INSERT' },
      { table: 'group_message_reactions', filter: 'group_id=eq.g', event: 'UPDATE' },
    ], { onChange: vi.fn() });
    expect(seen.map((c) => (c as { event: string }).event)).toEqual(['*', 'INSERT', 'UPDATE']);
  });
});

describe('listenForWake', () => {
  const setup = () => {
    let visible = true;
    let time = 0;
    const woke = vi.fn();
    const state = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (visible ? 'visible' : 'hidden'));
    const stop = listenForWake(woke, () => time);
    return {
      woke,
      stop: () => {
        stop();
        state.mockRestore();
      },
      tab: (shown: boolean) => {
        visible = shown;
        document.dispatchEvent(new Event('visibilitychange'));
      },
      focus: () => window.dispatchEvent(new Event('focus')),
      wait: (ms: number) => (time += ms),
    };
  };

  it('is one return when both events come, in either order', () => {
    const t = setup();
    t.tab(false);
    t.tab(true);
    t.wait(20);
    t.focus();
    expect(t.woke).toHaveBeenCalledTimes(1);
    t.wait(5000);
    t.focus();
    t.wait(20);
    t.tab(true);
    expect(t.woke).toHaveBeenCalledTimes(2);
    t.stop();
  });

  it('is a new return each time: two windows switched quickly, a tab hidden between, or later', () => {
    const t = setup();
    t.focus();
    t.wait(100);
    t.focus();
    expect(t.woke).toHaveBeenCalledTimes(2);
    t.wait(100);
    t.tab(false);
    t.tab(true);
    expect(t.woke).toHaveBeenCalledTimes(3);
    t.wait(1000);
    t.focus();
    expect(t.woke).toHaveBeenCalledTimes(4);
    t.stop();
    t.focus();
    expect(t.woke).toHaveBeenCalledTimes(4);
  });

  it('says nothing while the tab is hidden', () => {
    const t = setup();
    t.tab(false);
    t.focus();
    expect(t.woke).not.toHaveBeenCalled();
    t.stop();
  });
});
