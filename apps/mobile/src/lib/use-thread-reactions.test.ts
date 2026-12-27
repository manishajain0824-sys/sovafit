import { describe, expect, it, vi } from 'vitest';
import type { GroupReactionRow } from './group-logic';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));

const { mount } = await import('./fake-hooks');
const { useThreadReactions } = await import('./use-thread-reactions');

const flush = () => new Promise((r) => setTimeout(r, 0));
const later = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const T = '2026-12-26T10:09:00Z';
const row = (message_id: string, user_id: string, reaction: string | null, updated_at = T): GroupReactionRow => ({ message_id, user_id, reaction, updated_at });

function open(load: (ids: readonly string[]) => Promise<GroupReactionRow[] | null> = () => Promise.resolve([])) {
  const view = mount(() => useThreadReactions(load));
  const state = () => view.result() as ReturnType<typeof useThreadReactions>;
  const mine = (id = 'm1') => state().reactions[id]?.find((r) => r.userId === 'me')?.reaction ?? null;
  return { state, mine };
}

describe('useThreadReactions: my own tap', () => {
  it('shows at once and stays when the send works', async () => {
    const { state, mine } = open();
    const send = later<void>();
    const done = state().reactMine('m1', 'me', 'fire', () => send.promise);
    expect(mine()).toBe('fire');
    send.resolve();
    await done;
    expect(mine()).toBe('fire');
  });

  it('goes back when the send fails, and the failure is passed on (rule J)', async () => {
    const { state, mine } = open();
    state().react(row('m1', 'me', 'heart'));
    const failed = state().reactMine('m1', 'me', 'fire', () => Promise.reject(new Error('offline')));
    expect(mine()).toBe('fire');
    await expect(failed).rejects.toThrow('offline');
    expect(mine()).toBe('heart');
  });

  it('taking mine off goes back to my reaction when the send fails', async () => {
    const { state, mine } = open();
    state().react(row('m1', 'me', 'heart'));
    const failed = state().reactMine('m1', 'me', null, () => Promise.reject(new Error('offline')));
    expect(mine()).toBeNull();
    await failed.catch(() => undefined);
    expect(mine()).toBe('heart');
  });

  it('two quick taps are sent one after the other, in order', async () => {
    const { state, mine } = open();
    const first = later<void>();
    const order: string[] = [];
    void state().reactMine('m1', 'me', 'fire', () => (order.push('fire'), first.promise));
    const second = state().reactMine('m1', 'me', 'clap', () => (order.push('clap'), Promise.resolve()));
    await flush();
    expect(order).toEqual(['fire']);
    first.resolve();
    await second;
    expect(order).toEqual(['fire', 'clap']);
    expect(mine()).toBe('clap');
  });

  it('a failed first tap does not undo the second one shown after it', async () => {
    const { state, mine } = open();
    const first = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise);
    const b = state().reactMine('m1', 'me', 'clap', () => Promise.resolve());
    first.reject(new Error('offline'));
    await a.catch(() => undefined);
    await b;
    expect(mine()).toBe('clap');
  });

  it('a read answered before the server stored my tap keeps it shown', async () => {
    const read = later<GroupReactionRow[] | null>();
    const { state, mine } = open(() => read.promise);
    state().react(row('m1', 'me', 'heart'));
    const send = later<void>();
    const done = state().reactMine('m1', 'me', 'fire', () => send.promise);
    const reading = state().readReactions(['m1'], () => true);
    read.resolve([row('m1', 'me', 'heart'), row('m1', 'sam', 'clap')]);
    await reading;
    expect(mine()).toBe('fire');
    expect(state().reactions.m1).toHaveLength(2);
    send.resolve();
    await done;
  });

  it("the server's own row replaces the one shown meanwhile", async () => {
    const { state } = open();
    await state().reactMine('m1', 'me', 'fire', () => Promise.resolve());
    state().react(row('m1', 'me', 'fire', '2026-12-26T10:09:05Z'));
    expect(state().reactions.m1?.[0]?.updatedAt).toBe('2026-12-26T10:09:05Z');
  });
});
