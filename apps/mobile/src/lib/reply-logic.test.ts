import { describe, expect, it, vi } from 'vitest';
import { quoteOfMessage } from '@caltracker/shared';
import { insertWithReply, jumpStep, quoteView, replyIds, swipeClaims, swipeOffset, swipeReplies, type ReplyRow } from './reply-logic';

const bad = { code: '23514', hint: 'bad_reply' };

describe('sending a reply', () => {
  const row: ReplyRow = { body: 'Hi', reply_to_id: 'm1' };

  it('sends the quoted id', async () => {
    const insert = vi.fn<(row: ReplyRow) => Promise<{ error: null }>>(() => Promise.resolve({ error: null }));
    await insertWithReply(row, insert);
    expect(insert.mock.calls).toEqual([[row]]);
  });

  it('sends again without the quote when the database refuses it', async () => {
    const insert = vi.fn((r: ReplyRow) => Promise.resolve({ error: r.reply_to_id ? bad : null }));
    expect(await insertWithReply(row, insert)).toEqual({ error: null });
    expect(insert.mock.calls[1]).toEqual([{ body: 'Hi' }]);
  });

  it('does not retry any other refusal', async () => {
    const insert = vi.fn<(row: ReplyRow) => Promise<{ error: { code: string; hint: null } }>>(() => Promise.resolve({ error: { code: '23514', hint: null } }));
    await insertWithReply(row, insert);
    expect(insert).toHaveBeenCalledTimes(1);
  });
});

describe('which quotes to read', () => {
  it('asks only for replies that are still there', () => {
    expect(replyIds([{ id: 'a' }, { id: 'b', replyToId: 'a' }, { id: 'c', replyToId: 'a', removed: true }])).toEqual(['b']);
  });
});

describe('quoteView', () => {
  const q = quoteOfMessage({ id: 'm1', senderId: 'u2', body: 'PR', imagePaths: ['p/a.webp'] });
  it('names the sender and signs the thumbnail', () => {
    expect(quoteView(q, 'u1', () => 'Ben', { 'p/a-thumb.webp': 'https://x/t' })).toEqual({ replyToId: 'm1', who: 'Ben', words: 'Photo · PR', camera: true, italic: false, thumbUrl: 'https://x/t' });
  });
  it('shows nothing of a hidden one', () => {
    expect(quoteView({ ...q, state: 'hidden', senderId: null, thumbPath: null }, 'u1', () => 'Ben', {})).toEqual({ replyToId: 'm1', who: null, words: 'Message unavailable', camera: false, italic: true, thumbUrl: undefined });
  });
});

describe('swipe right to reply', () => {
  it('claims only a mostly sideways drag to the right', () => {
    expect(swipeClaims(20, 4)).toBe(true);
    expect(swipeClaims(20, 15)).toBe(false);
    expect(swipeClaims(-30, 0)).toBe(false);
    expect(swipeClaims(6, 0)).toBe(false);
  });
  it('slides no further than the arrow and replies past the threshold', () => {
    expect(swipeOffset(-10)).toBe(0);
    expect(swipeOffset(500)).toBe(72);
    expect(swipeReplies(55)).toBe(false);
    expect(swipeReplies(56)).toBe(true);
  });
});

describe('jumping to a message', () => {
  const rows = [{ kind: 'message', item: { id: 'b' } }, { kind: 'day' }, { kind: 'message', item: { id: 'a' } }, { kind: 'message', item: { clientMsgId: 'x' } }];
  it('scrolls to the row that holds it', () => {
    expect(jumpStep(rows, 'a', { hasMore: true, loads: 0 })).toEqual({ kind: 'scroll', index: 2 });
  });
  it('reads earlier messages until it is there, a limited number of times', () => {
    expect(jumpStep(rows, 'z', { hasMore: true, loads: 0 })).toEqual({ kind: 'load' });
    expect(jumpStep(rows, 'z', { hasMore: true, loads: 10 })).toEqual({ kind: 'stop' });
    expect(jumpStep(rows, 'z', { hasMore: false, loads: 0 })).toEqual({ kind: 'stop' });
  });
});
