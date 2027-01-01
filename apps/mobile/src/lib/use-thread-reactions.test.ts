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

  it('two quick taps that both fail leave nothing shown: neither was stored', async () => {
    const { state, mine } = open();
    const first = later<void>();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise).catch(() => 'failed');
    const b = state().reactMine('m1', 'me', 'heart', () => second.promise).catch(() => 'failed');
    expect(mine()).toBe('heart');
    first.reject(new Error('offline'));
    await a;
    await flush();
    second.reject(new Error('offline'));
    expect(await b).toBe('failed');
    expect(mine()).toBeNull();
  });

  it('heart off then on, both failing: the heart the server still has stays shown', async () => {
    const { state, mine } = open();
    state().react(row('m1', 'me', 'heart'));
    const first = later<void>();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', null, () => first.promise).catch(() => 'failed');
    const b = state().reactMine('m1', 'me', 'heart', () => second.promise).catch(() => 'failed');
    first.reject(new Error('offline'));
    await a;
    await flush();
    second.reject(new Error('offline'));
    await b;
    expect(mine()).toBe('heart');
    // The row shown is the server's own again (its time), not my unsent tap.
    expect(state().reactions.m1?.find((r) => r.userId === 'me')?.updatedAt).toBe(T);
  });

  it('the first tap is stored and the second fails: back to the first, which the server has', async () => {
    const { state, mine } = open();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => Promise.resolve());
    const b = state().reactMine('m1', 'me', 'heart', () => second.promise).catch(() => 'failed');
    await a;
    await flush();
    second.reject(new Error('offline'));
    await b;
    expect(mine()).toBe('fire');
  });

  it('a stored "take it off" then a failed tap: nothing shown', async () => {
    const { state, mine } = open();
    state().react(row('m1', 'me', 'heart'));
    const second = later<void>();
    const a = state().reactMine('m1', 'me', null, () => Promise.resolve());
    const b = state().reactMine('m1', 'me', 'fire', () => second.promise).catch(() => 'failed');
    await a;
    await flush();
    second.reject(new Error('offline'));
    await b;
    expect(mine()).toBeNull();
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

  // Review of PR 9 (26 Dec): what the server has for me can change while my taps are on their way (my other phone,
  // or a read that shows a reaction I did not know of). A failed tap goes back to that, not to what I had before.
  it('a reaction from my other phone arrives between two taps that both fail: its reaction stays shown', async () => {
    const { state, mine } = open();
    const first = later<void>();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise).catch(() => 'failed');
    state().react(row('m1', 'me', 'clap'));
    expect(mine()).toBe('clap');
    const b = state().reactMine('m1', 'me', 'heart', () => second.promise).catch(() => 'failed');
    expect(mine()).toBe('heart');
    first.reject(new Error('offline'));
    await a;
    await flush();
    second.reject(new Error('offline'));
    expect(await b).toBe('failed');
    expect(mine()).toBe('clap');
  });

  it('my other phone takes my reaction off while a tap is on its way, the tap fails: nothing shown', async () => {
    const { state, mine } = open();
    state().react(row('m1', 'me', 'heart'));
    const first = later<void>();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise).catch(() => 'failed');
    state().react(row('m1', 'me', null, '2026-12-26T10:09:05Z'));
    const b = state().reactMine('m1', 'me', 'clap', () => second.promise).catch(() => 'failed');
    first.reject(new Error('offline'));
    await a;
    await flush();
    second.reject(new Error('offline'));
    await b;
    expect(mine()).toBeNull();
  });

  it("someone else's live change does not touch what the server has for me", async () => {
    const { state, mine } = open();
    state().react(row('m1', 'me', 'heart'));
    const send = later<void>();
    const done = state().reactMine('m1', 'me', 'fire', () => send.promise).catch(() => 'failed');
    state().react(row('m1', 'sam', 'clap'));
    state().react(row('m2', 'me', 'clap'));
    send.reject(new Error('offline'));
    await done;
    expect(mine()).toBe('heart');
  });

  it("a read during my tap shows a reaction of mine I did not have here: the server's row shows, also after the tap fails", async () => {
    const read = later<GroupReactionRow[] | null>();
    const { state, mine } = open(() => read.promise);
    const send = later<void>();
    const done = state().reactMine('m1', 'me', 'fire', () => send.promise).catch(() => 'failed');
    const reading = state().readReactions(['m1'], () => true);
    read.resolve([row('m1', 'me', 'clap'), row('m1', 'sam', 'heart')]);
    await reading;
    // The server's row is newer than a tap made with no row to go by.
    expect(mine()).toBe('clap');
    send.reject(new Error('offline'));
    expect(await done).toBe('failed');
    expect(mine()).toBe('clap');
    expect(state().reactions.m1).toHaveLength(2);
  });

  it('a read during my tap no longer has my reaction; the tap fails: nothing shown', async () => {
    const read = later<GroupReactionRow[] | null>();
    const { state, mine } = open(() => read.promise);
    state().react(row('m1', 'me', 'heart'));
    const send = later<void>();
    const done = state().reactMine('m1', 'me', 'fire', () => send.promise).catch(() => 'failed');
    const reading = state().readReactions(['m1'], () => true);
    read.resolve([]);
    await reading;
    send.reject(new Error('offline'));
    await done;
    expect(mine()).toBeNull();
  });

  it('a read of other messages, a failed read and an unwanted read change nothing for my tap', async () => {
    let answer: GroupReactionRow[] | null = [row('m2', 'me', 'clap')];
    let wanted = true;
    const { state, mine } = open(() => Promise.resolve(answer));
    state().react(row('m1', 'me', 'heart'));
    const send = later<void>();
    const done = state().reactMine('m1', 'me', 'fire', () => send.promise).catch(() => 'failed');
    await state().readReactions(['m2'], () => wanted);
    answer = null;
    await state().readReactions(['m1'], () => wanted);
    answer = [];
    wanted = false;
    await state().readReactions(['m1'], () => wanted);
    send.reject(new Error('offline'));
    await done;
    expect(mine()).toBe('heart');
  });

  it('a slow read from before my first tap was stored does not undo it: a second tap that fails goes back to the first', async () => {
    const read = later<GroupReactionRow[] | null>();
    const { state, mine } = open(() => read.promise);
    const first = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise);
    const reading = state().readReactions(['m1'], () => true);
    first.resolve();
    await a;
    const second = later<void>();
    const b = state().reactMine('m1', 'me', 'heart', () => second.promise).catch(() => 'failed');
    // The read was answered before the server stored "fire": it has no row of mine.
    read.resolve([]);
    await reading;
    expect(mine()).toBe('heart');
    second.reject(new Error('offline'));
    await b;
    expect(mine()).toBe('fire');
  });

  it('a live change during a read wins over what the read returns for my row', async () => {
    const read = later<GroupReactionRow[] | null>();
    const { state, mine } = open(() => read.promise);
    const first = later<void>();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise).catch(() => 'failed');
    const reading = state().readReactions(['m1'], () => true);
    state().react(row('m1', 'me', 'clap', '2026-12-26T10:09:05Z'));
    read.resolve([row('m1', 'me', 'heart')]);
    await reading;
    expect(mine()).toBe('clap');
    // A second tap, shown on top: when it fails too, it can only go back to what the server last had for me. That
    // is the live change (clap), not the read's older row (heart).
    const b = state().reactMine('m1', 'me', 'muscle', () => second.promise).catch(() => 'failed');
    expect(mine()).toBe('muscle');
    first.reject(new Error('offline'));
    await a;
    await flush();
    second.reject(new Error('offline'));
    expect(await b).toBe('failed');
    expect(mine()).toBe('clap');
  });

  it("my tap is stored, and its echo and then my other phone's newer change arrive before the server answers: a later failed tap goes back to the other phone's", async () => {
    const { state, mine } = open();
    const first = later<void>();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise);
    await flush(); // the first tap is with the server now
    state().react(row('m1', 'me', 'fire', '2026-12-26T10:09:10Z')); // its own echo
    state().react(row('m1', 'me', 'clap', '2026-12-26T10:09:11Z')); // then my other phone
    expect(mine()).toBe('clap');
    const b = state().reactMine('m1', 'me', 'heart', () => second.promise).catch(() => 'failed');
    expect(mine()).toBe('heart');
    first.resolve(); // the answer to the first tap comes last
    await a;
    await flush();
    second.reject(new Error('offline'));
    expect(await b).toBe('failed');
    expect(mine()).toBe('clap');
  });

  it("the same, when my other phone took my reaction off after my tap: nothing shown", async () => {
    const { state, mine } = open();
    const first = later<void>();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise);
    await flush();
    state().react(row('m1', 'me', 'fire', '2026-12-26T10:09:10Z'));
    state().react(row('m1', 'me', null, '2026-12-26T10:09:11Z'));
    const b = state().reactMine('m1', 'me', 'heart', () => second.promise).catch(() => 'failed');
    first.resolve();
    await a;
    await flush();
    second.reject(new Error('offline'));
    await b;
    expect(mine()).toBeNull();
  });

  it('a "take it off" tap is stored, its echo and then a new reaction from my other phone arrive first: a later failed tap goes back to that reaction', async () => {
    const { state, mine } = open();
    state().react(row('m1', 'me', 'heart'));
    const first = later<void>();
    const second = later<void>();
    const a = state().reactMine('m1', 'me', null, () => first.promise);
    await flush();
    state().react(row('m1', 'me', null, '2026-12-26T10:09:10Z'));
    state().react(row('m1', 'me', 'clap', '2026-12-26T10:09:11Z'));
    const b = state().reactMine('m1', 'me', 'fire', () => second.promise).catch(() => 'failed');
    first.resolve();
    await a;
    await flush();
    second.reject(new Error('offline'));
    await b;
    expect(mine()).toBe('clap');
  });

  it('a live change from before my tap was sent is not its echo: the stored tap is what the server has', async () => {
    const { state, mine } = open();
    const other = later<void>();
    const first = later<void>();
    const second = later<void>();
    // Another message's tap holds the line, so the tap on m1 waits its turn.
    const x = state().reactMine('m2', 'me', 'heart', () => other.promise);
    const a = state().reactMine('m1', 'me', 'fire', () => first.promise);
    // My other phone: the same reaction, then off again. Both reached the server before my tap did.
    state().react(row('m1', 'me', 'fire', '2026-12-26T10:09:10Z'));
    state().react(row('m1', 'me', null, '2026-12-26T10:09:11Z'));
    other.resolve();
    await x;
    await flush(); // now the tap on m1 is sent
    const b = state().reactMine('m1', 'me', 'heart', () => second.promise).catch(() => 'failed');
    first.resolve();
    await a;
    await flush();
    second.reject(new Error('offline'));
    await b;
    expect(mine()).toBe('fire');
  });

  it("the server's own row replaces the one shown meanwhile", async () => {
    const { state } = open();
    await state().reactMine('m1', 'me', 'fire', () => Promise.resolve());
    state().react(row('m1', 'me', 'fire', '2026-12-26T10:09:05Z'));
    expect(state().reactions.m1?.[0]?.updatedAt).toBe('2026-12-26T10:09:05Z');
  });

  it.each([
    ['a changed reaction', 'fire'],
    ['one taken off', null],
  ] as const)('a read that ends after %s was saved keeps what was saved', async (_name, tapped) => {
    const read = later<GroupReactionRow[] | null>();
    const { state, mine } = open(() => read.promise);
    state().react(row('m1', 'me', 'heart'));
    const reading = state().readReactions(['m1'], () => true);
    await state().reactMine('m1', 'me', tapped, () => Promise.resolve());
    read.resolve([row('m1', 'me', 'heart', '2026-12-26T10:09:05Z'), row('m1', 'sam', 'clap')]);
    await reading;
    expect(mine()).toBe(tapped);
    expect(state().reactions.m1?.some((r) => r.userId === 'sam')).toBe(true);
  });

  it('a read that began after my tap was saved is what shows', async () => {
    const { state, mine } = open(() => Promise.resolve([row('m1', 'me', 'clap', '2026-12-26T10:09:05Z')]));
    await state().reactMine('m1', 'me', 'fire', () => Promise.resolve());
    await state().readReactions(['m1'], () => true);
    expect(mine()).toBe('clap');
  });
});
