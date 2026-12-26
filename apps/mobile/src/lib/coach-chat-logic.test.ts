import { describe, expect, it } from 'vitest';
import { mergeFresh } from '@caltracker/shared';
import { heldMessageIds, toCoachMessage } from './coach-chat-logic';

const row = (id: string, over: object = {}) => ({ id, sender_id: 'coach', body: `words ${id}`, image_paths: [] as string[], client_msg_id: `c${id}`, created_at: `2026-12-26T10:0${id}:00Z`, ...over });

describe('toCoachMessage', () => {
  it('a plain message: not edited, not deleted', () => {
    expect(toCoachMessage(row('1', { edited_at: null, deleted_at: null }))).toEqual({
      id: '1',
      senderId: 'coach',
      body: 'words 1',
      imagePaths: [],
      clientMsgId: 'c1',
      createdAt: '2026-12-26T10:01:00Z',
      removed: false,
      editedAt: null,
      deletedAt: null,
      deleted: null,
    });
  });

  it('a row without the new columns (a live event from a database that has no chat actions yet) reads as a plain message', () => {
    expect(toCoachMessage(row('1'))).toMatchObject({ removed: false, editedAt: null, deletedAt: null, deleted: null });
  });

  it('an edited message keeps when it was edited', () => {
    expect(toCoachMessage(row('1', { edited_at: '2026-12-26T10:05:00Z', deleted_at: null }))).toMatchObject({ editedAt: '2026-12-26T10:05:00Z', removed: false, deleted: null });
  });

  it('a deleted message is always deleted by its sender (nobody else can in a private chat)', () => {
    const m = toCoachMessage(row('1', { body: 'This message was deleted', edited_at: '2026-12-26T10:05:00Z', deleted_at: '2026-12-26T10:06:00Z' }));
    expect(m).toMatchObject({ removed: true, deleted: 'sender', deletedAt: '2026-12-26T10:06:00Z' });
  });
});

describe('a slow read of the private thread', () => {
  const edited = toCoachMessage(row('1', { body: 'new words', edited_at: '2026-12-26T10:05:00Z', deleted_at: null }));
  const deleted = toCoachMessage(row('1', { body: 'This message was deleted', edited_at: null, deleted_at: '2026-12-26T10:06:00Z' }));
  const stale = toCoachMessage(row('1', { edited_at: null, deleted_at: null }));

  it('does not put the old words back over an edit that arrived live', () => {
    expect(mergeFresh([edited], [stale])[0]).toMatchObject({ body: 'new words', editedAt: '2026-12-26T10:05:00Z' });
  });
  it('does not bring a deleted message back', () => {
    expect(mergeFresh([deleted], [stale])[0]).toMatchObject({ removed: true, deleted: 'sender' });
    expect(mergeFresh([deleted], [edited])[0]).toMatchObject({ removed: true });
  });
  it('a newer copy from the server replaces the one held', () => {
    expect(mergeFresh([stale], [edited])[0]).toMatchObject({ body: 'new words' });
    expect(mergeFresh([edited], [deleted])[0]).toMatchObject({ removed: true });
  });
});

describe('heldMessageIds', () => {
  it('the messages shown plus the ones just read, each once', () => {
    expect(heldMessageIds([{ id: 'a' }, { id: 'b' }], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(heldMessageIds([], [])).toEqual([]);
  });
});
