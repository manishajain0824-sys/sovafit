import { describe, expect, it } from 'vitest';
import { isBadReply, quoteFromRow, quoteLine, quoteOfMessage, quoteToShow, staleQuotes, quoteWho } from '../../src/messages/reply';

const msg = { id: 'm1', senderId: 'u2', body: '  New deadlift\n PR  ', imagePaths: ['a/b/c.webp'] };

describe('reply quotes', () => {
  it('reads a server row, and hides everything for a hidden one', () => {
    const row = { message_id: 'r1', reply_to_id: 'm1', state: 'shown', sender_id: 'u2', snippet: 'Hi', has_photo: true, thumb_path: 'a-thumb.webp' };
    expect(quoteFromRow(row)).toEqual({ replyToId: 'm1', state: 'shown', senderId: 'u2', snippet: 'Hi', hasPhoto: true, thumbPath: 'a-thumb.webp' });
    expect(quoteFromRow({ ...row, state: 'hidden' })).toEqual({ replyToId: 'm1', state: 'hidden', senderId: null, snippet: '', hasPhoto: false, thumbPath: null });
    expect(quoteFromRow({ ...row, state: 'something new' }).state).toBe('hidden');
  });

  it('builds the quote of a message on screen: one line, first photo thumbnail', () => {
    expect(quoteOfMessage(msg)).toEqual({ replyToId: 'm1', state: 'shown', senderId: 'u2', snippet: 'New deadlift PR', hasPhoto: true, thumbPath: 'a/b/c-thumb.webp' });
  });

  it('keeps no words or photo of a deleted one, and no thumbnail of an expired photo', () => {
    expect(quoteOfMessage({ ...msg, removed: true })).toMatchObject({ state: 'deleted', snippet: '', hasPhoto: false, thumbPath: null });
    expect(quoteOfMessage({ ...msg, expired: true, imagePaths: [] })).toMatchObject({ hasPhoto: true, thumbPath: null });
  });

  it('prefers the loaded message (current words) unless the server says it is hidden', () => {
    const server = quoteFromRow({ message_id: 'r', reply_to_id: 'm1', state: 'shown', sender_id: 'u2', snippet: 'old words', has_photo: false, thumb_path: null });
    expect(quoteToShow(server, msg)?.snippet).toBe('New deadlift PR');
    expect(quoteToShow(server, undefined)?.snippet).toBe('old words');
    expect(quoteToShow({ ...server, state: 'hidden' }, msg)?.state).toBe('hidden');
    expect(quoteToShow(undefined, undefined)).toBeNull();
  });

  it('words the line under the name', () => {
    const q = quoteOfMessage(msg);
    expect(quoteLine(q)).toEqual({ words: 'Photo · New deadlift PR', camera: true, italic: false });
    expect(quoteLine({ ...q, snippet: '' })).toEqual({ words: 'Photo', camera: true, italic: false });
    expect(quoteLine({ ...q, hasPhoto: false })).toEqual({ words: 'New deadlift PR', camera: false, italic: false });
    expect(quoteLine({ ...q, state: 'deleted' })).toEqual({ words: 'Message deleted', camera: false, italic: true });
    expect(quoteLine({ ...q, state: 'hidden' })).toEqual({ words: 'Message unavailable', camera: false, italic: true });
  });

  it('says "You" for my own words and nobody for a hidden one', () => {
    const q = quoteOfMessage(msg);
    expect(quoteWho(q, 'u2', () => 'Ben')).toBe('You');
    expect(quoteWho(q, 'u1', () => 'Ben')).toBe('Ben');
    expect(quoteWho({ ...q, state: 'hidden', senderId: null }, 'u1', () => 'Ben')).toBeNull();
  });

  it('knows the refusal that means "send it without the quote"', () => {
    expect(isBadReply({ code: '23514', hint: 'bad_reply' })).toBe(true);
    expect(isBadReply({ code: '23514', hint: null })).toBe(false);
    expect(isBadReply({ code: '42501', hint: 'bad_reply' })).toBe(false);
    expect(isBadReply(null)).toBe(false);
  });
});

describe('staleQuotes', () => {
  const q = (replyToId: string, senderId: string) => ({ replyToId, state: 'shown' as const, senderId, snippet: 'words', hasPhoto: true, thumbPath: 't.jpg' });
  const cached = { a: q('o1', 'ben'), b: q('o2', 'cat') };
  const bare = { senderId: 'ben', snippet: '', hasPhoto: false, thumbPath: null };

  it('keeps no words of a changed original until it is read again', () => {
    expect(staleQuotes(cached, [{ id: 'o1', deleted: false }])).toEqual({ a: { ...bare, replyToId: 'o1', state: 'hidden', senderId: null }, b: cached.b });
    expect(staleQuotes(cached, [{ id: 'o1', deleted: true }]).a).toEqual({ ...bare, replyToId: 'o1', state: 'deleted' });
  });

  it("covers every quote of one sender's messages", () => {
    expect(staleQuotes(cached, [{ senderId: 'cat' }])).toEqual({ a: cached.a, b: { ...bare, replyToId: 'o2', state: 'hidden', senderId: null } });
  });
});
