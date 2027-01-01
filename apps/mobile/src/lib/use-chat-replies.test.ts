import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Privacy: words and photos of a message the reader can no longer see (blocked sender, removed) must not stay on
// screen in the "Replying to" strip or in a quote.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const api = vi.hoisted(() => ({ loadReplyQuotes: vi.fn() }));
vi.mock('./reply-api', () => api);
vi.mock('./use-jump-to-message', () => ({ useJumpToMessage: () => ({ jump: () => undefined }) }));

const { mount, unmount } = await import('./fake-hooks');
const { useChatReplies } = await import('./use-chat-replies');
type Replies = ReturnType<typeof useChatReplies>;
type Message = { id: string; senderId: string; body: string; imagePaths: string[]; removed?: boolean; replyToId?: string };

const original: Message = { id: 'o', senderId: 'ben', body: 'secret words', imagePaths: ['w/o.jpg'] };
const answer: Message = { id: 'a', senderId: 'me', body: 'ok', imagePaths: [], replyToId: 'o' };
const shown = { a: { replyToId: 'o', state: 'shown', senderId: 'ben', snippet: 'secret words', hasPhoto: true, thumbPath: 'w/o_thumb.jpg' } };
const flush = () => new Promise((r) => setTimeout(r, 0));

let messages: Message[];
let rereadOn: number;
let changes: ({ id: string; deleted: boolean } | { senderId: string })[];
let view: ReturnType<typeof mount>;
const now = () => view.result() as Replies;
const strip = () => now().strip('me', () => 'Ben', {});
const quote = () => now().bubble(answer, 'me', () => 'Ben', {}).quote;
const show = (next: Message[]) => {
  messages = next;
  view.rerender();
};

beforeEach(() => {
  messages = [original, answer];
  rereadOn = 0;
  changes = [];
  api.loadReplyQuotes.mockReset().mockResolvedValue(shown);
  view = mount(() => useChatReplies({ kind: 'group_message', messages, rows: [], listRef: { current: null }, hasMore: false, loadEarlier: () => Promise.resolve(), rereadOn, changes }));
});
afterEach(() => unmount());

describe('the "Replying to" strip', () => {
  it('clears when the message leaves the list, and stays cleared', () => {
    now().reply(original);
    expect(strip()?.quote.words).toContain('secret words');
    show([answer]);
    expect(strip()).toBeNull();
    expect(now().replyToId).toBeUndefined();
    show([original, answer]);
    expect(strip()).toBeNull();
  });

  it('clears when the message is removed', () => {
    now().reply(original);
    show([{ ...original, body: '', imagePaths: [], removed: true }, answer]);
    expect(strip()).toBeNull();
  });
});

describe('a quote whose original left the list', () => {
  it('drops the words and photo read before, until the server answers again', async () => {
    await flush();
    api.loadReplyQuotes.mockReturnValue(new Promise(() => undefined));
    show([answer]);
    expect(quote()).toBeNull();
    expect(now().paths).toEqual([]);
  });

  it('ignores an older read that answers late', async () => {
    let late!: (v: unknown) => void;
    api.loadReplyQuotes.mockReturnValueOnce(new Promise((r) => (late = r)));
    show([original, answer]);
    api.loadReplyQuotes.mockReturnValue(new Promise(() => undefined));
    show([answer]);
    late(shown);
    await flush();
    expect(quote()).toBeNull();
  });

  it('reads again when a message off the page changed', async () => {
    show([answer]);
    await flush();
    expect(quote()?.words).toContain('secret words');
    api.loadReplyQuotes.mockResolvedValue({ a: { ...shown.a, state: 'deleted', snippet: '', hasPhoto: false, thumbPath: null } });
    rereadOn = 1;
    view.rerender();
    await flush();
    expect(quote()?.words).toBe('Message deleted');
  });
});

describe('a quoted message that changed while not on screen', () => {
  it('shows no words when the fresh read of the quote fails', async () => {
    show([answer]);
    await flush();
    expect(quote()?.words).toContain('secret words');
    api.loadReplyQuotes.mockResolvedValue(null);
    changes = [{ id: 'o', deleted: false }];
    rereadOn = 1;
    view.rerender();
    await flush();
    expect(quote()?.words).toBe('Message unavailable');
    expect(now().paths).toEqual([]);
  });
});
