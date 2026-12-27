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

describe('replaceCoachThread / applyLive / applyIfHeld', () => {
  const m = (id: string, over: object = {}) => toCoachMessage(row(id, over));
  const ids = (list: { id: string }[]) => list.map((x) => x.id);

  it('a fresh read replaces the list: a message the server no longer returns is gone', async () => {
    const { replaceCoachThread } = await import('./coach-chat-logic');
    expect(ids(replaceCoachThread([m('3'), m('2')], [], false))).toEqual(['2', '3']);
  });

  it('what a send or Realtime brought during the read stays, and the newer copy of one message wins', async () => {
    const { replaceCoachThread } = await import('./coach-chat-logic');
    const out = replaceCoachThread([m('2'), m('3')], [m('4'), m('2', { body: 'This message was deleted', deleted_at: '2026-12-26T10:30:00Z' })], true);
    expect(ids(out)).toEqual(['2', '3', '4']);
    expect(out[0]).toMatchObject({ removed: true });
  });

  it('with older messages still to show, something that arrived for an older message is left out; with none, it stays', async () => {
    const { replaceCoachThread } = await import('./coach-chat-logic');
    expect(ids(replaceCoachThread([m('2'), m('3')], [m('1', { edited_at: '2026-12-26T10:30:00Z' })], true))).toEqual(['2', '3']);
    expect(ids(replaceCoachThread([m('2'), m('3')], [m('1')], false))).toEqual(['1', '2', '3']);
  });

  it('live: a new message is added, a held one changes, an older one that is not held is left out while there is more', async () => {
    const { applyLive } = await import('./coach-chat-logic');
    const held = [m('2'), m('3')];
    expect(ids(applyLive(held, m('4'), true))).toEqual(['2', '3', '4']);
    expect(applyLive(held, m('2', { body: 'new words', edited_at: '2026-12-26T10:30:00Z' }), true)[0]).toMatchObject({ body: 'new words' });
    expect(applyLive(held, m('1', { edited_at: '2026-12-26T10:30:00Z' }), true)).toBe(held);
    expect(ids(applyLive(held, m('1'), false))).toEqual(['1', '2', '3']);
    expect(ids(applyLive([], m('1'), true))).toEqual(['1']);
  });

  it('applyIfHeld changes a held message and adds nothing', async () => {
    const { applyIfHeld } = await import('./coach-chat-logic');
    const held = [m('2'), m('3')];
    expect(applyIfHeld(held, m('9'))).toBe(held);
    expect(applyIfHeld(held, m('3', { deleted_at: '2026-12-26T10:30:00Z' }))[1]).toMatchObject({ removed: true });
  });
});

describe('seenCoachMessageId: "Seen" and a deleted message', () => {
  const mine = (id: string, over: object = {}) => toCoachMessage(row(id, { sender_id: 'me', edited_at: null, deleted_at: null, ...over }));
  const READ = '2026-12-26T10:09:00Z';

  it('sits on my last seen message that is still there, not on one I deleted (as on the website)', async () => {
    const { seenCoachMessageId } = await import('./coach-chat-logic');
    const list = [mine('1'), mine('2'), mine('3', { deleted_at: '2026-12-26T10:05:00Z' })];
    expect(seenCoachMessageId(list, 'me', READ)).toBe('2');
  });

  it('without a deleted message it is my latest seen one, as before', async () => {
    const { seenCoachMessageId } = await import('./coach-chat-logic');
    expect(seenCoachMessageId([mine('1'), mine('2'), mine('3')], 'me', READ)).toBe('3');
    expect(seenCoachMessageId([mine('1'), mine('2')], 'me', '2026-12-26T10:01:30Z')).toBe('1');
  });

  it('nowhere when every seen message of mine was deleted, or nothing was read', async () => {
    const { seenCoachMessageId } = await import('./coach-chat-logic');
    expect(seenCoachMessageId([mine('1', { deleted_at: '2026-12-26T10:05:00Z' })], 'me', READ)).toBeNull();
    expect(seenCoachMessageId([mine('1')], 'me', null)).toBeNull();
  });
});

describe('keepEarlierPages', () => {
  const m = (id: string, over: object = {}) => toCoachMessage(row(id, { edited_at: null, deleted_at: null, ...over }));
  const ids = (list: { id: string }[] | null) => list?.map((x) => x.id) ?? null;

  it('pages added while a read was on its way stay under it when the read reached back to where they begin', async () => {
    const { keepEarlierPages } = await import('./coach-chat-logic');
    expect(ids(keepEarlierPages([m('6'), m('7')], [[m('4'), m('5'), m('6')], [m('2'), m('3'), m('4')]], [], m('6')))).toEqual(['2', '3', '4', '5', '6', '7']);
  });

  it('the read stopped short of them: not kept (never above a gap); no page, no change', async () => {
    const { keepEarlierPages } = await import('./coach-chat-logic');
    expect(keepEarlierPages([m('6'), m('7')], [[m('2'), m('3'), m('4')]], [], m('4'))).toBeNull();
    expect(keepEarlierPages([m('6'), m('7')], [], [], m('6'))).toBeNull();
    expect(keepEarlierPages([], [[m('2')]], [], m('6'))).toBeNull();
  });

  it('a delete heard meanwhile for a kept message stays; something heard for a message not held is not added', async () => {
    const { keepEarlierPages } = await import('./coach-chat-logic');
    const gone = m('5', { body: 'This message was deleted', deleted_at: '2026-12-26T10:09:00Z' });
    const list = keepEarlierPages([m('6'), m('7')], [[m('4'), m('5')]], [gone, m('1')], m('6'));
    expect(ids(list)).toEqual(['4', '5', '6', '7']);
    expect(list?.find((x) => x.id === '5')).toMatchObject({ removed: true });
  });
});
