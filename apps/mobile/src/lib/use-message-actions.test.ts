import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageReactionRow, ReactionKey } from '@caltracker/shared';
import type { ActionMessage } from './use-message-actions';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { mount } = await import('./fake-hooks');
const { useMessageActions } = await import('./use-message-actions');
const { ChatActionError } = await import('./chat-actions');

const flush = () => new Promise((r) => setTimeout(r, 0));
const later = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const NOW = Date.parse('2026-12-26T17:35:00Z');
const msg = (id: string, over: Partial<ActionMessage> = {}): ActionMessage => ({ id, senderId: 'me', body: 'I’ll bring the bands', imagePaths: [], createdAt: '2026-12-26T17:32:00Z', ...over });
const reaction = (userId: string, r: ReactionKey | null): MessageReactionRow => ({ userId, reaction: r, updatedAt: '2026-12-26T17:33:00Z', name: '' });

let messages: ActionMessage[];
let reactions: Record<string, MessageReactionRow[]>;
const react = vi.fn<(id: string, r: ReactionKey | null) => Promise<void>>();
const edit = vi.fn<(id: string, body: string) => Promise<void>>();
const remove = vi.fn<(id: string) => Promise<void>>();
const reread = vi.fn();
const say = vi.fn();
let view: ReturnType<typeof mount>;
const s = () => view.result() as ReturnType<typeof useMessageActions>;
/** The chat changed (a live event or a fresh read): draw again. */
const redraw = () => view.rerender();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(NOW);
  messages = [msg('a', { senderId: 'priya', body: 'Leg day is Friday at 6, back room' }), msg('b')];
  reactions = {};
  for (const f of [react, edit, remove]) f.mockReset().mockResolvedValue(undefined);
  reread.mockReset();
  say.mockReset();
  view = mount(() => useMessageActions({ me: 'me', messages, reactions, react, edit, remove, reread, say }));
});

describe('press and hold', () => {
  it('holds one message, and closes', () => {
    s().hold('b');
    expect(s().held?.id).toBe('b');
    s().close();
    expect(s().held).toBeNull();
  });

  it('closes by itself when the message is deleted or leaves the chat (rule H)', () => {
    s().hold('a');
    messages = [msg('a', { senderId: 'priya', removed: true, deleted: 'sender' }), msg('b')];
    redraw();
    expect(s().held).toBeNull();
    s().hold('b');
    messages = [];
    redraw();
    expect(s().held).toBeNull();
  });
});

describe('reactions', () => {
  it('a tap adds mine and closes the menu', () => {
    s().hold('a');
    s().pickReaction('a', 'fire');
    expect(react).toHaveBeenCalledWith('a', 'fire');
    expect(s().held).toBeNull();
  });

  it('the same one again takes it off; another one swaps', () => {
    reactions = { a: [reaction('me', 'fire')] };
    redraw();
    s().pickReaction('a', 'fire');
    s().pickReaction('a', 'clap');
    expect(react.mock.calls).toEqual([['a', null], ['a', 'clap']]);
  });

  it('who reacted: a tap on my own row takes mine off and closes the list', () => {
    reactions = { a: [reaction('me', 'fire'), reaction('priya', 'heart')] };
    redraw();
    s().openWho('a');
    expect(s().who?.id).toBe('a');
    s().takeOff();
    expect(react).toHaveBeenCalledWith('a', null);
    expect(s().who).toBeNull();
  });

  it('no connection: today\'s banner, and nothing is said in a box (rule J)', async () => {
    react.mockRejectedValue(new ChatActionError('offline', 'x'));
    s().pickReaction('a', 'fire');
    await flush();
    expect(s().offline).toBe(true);
    expect(say).not.toHaveBeenCalled();
    s().clearOffline();
    expect(s().offline).toBe(false);
  });

  it('the no-connection banner goes once a later action works', async () => {
    react.mockRejectedValueOnce(new ChatActionError('offline', 'x'));
    s().pickReaction('a', 'fire');
    await flush();
    expect(s().offline).toBe(true);
    s().pickReaction('a', 'fire');
    await flush();
    expect(s().offline).toBe(false);
  });

  it('not allowed (I left, was removed, or my account is paused): the action\'s own words, and the chat is read again', async () => {
    react.mockRejectedValue(new ChatActionError('denied', 'Couldn’t add your reaction.'));
    s().pickReaction('a', 'fire');
    await flush();
    expect(say).toHaveBeenCalledWith('Couldn’t add your reaction.');
    expect(reread).toHaveBeenCalledTimes(1);
    expect(s().offline).toBe(false);
  });

  it('the group was archived meanwhile: says so and reads the chat again', async () => {
    react.mockRejectedValue(new ChatActionError('archived', 'This group is archived, so it can’t change.'));
    s().pickReaction('a', 'fire');
    await flush();
    expect(say).toHaveBeenCalledWith('This group is archived, so it can’t change.');
    expect(reread).toHaveBeenCalledTimes(1);
    expect(s().offline).toBe(false);
  });
});

describe('editing', () => {
  it('opens my words in the box with the 15 minutes counted from the message', () => {
    s().hold('b');
    s().startEdit(messages[1]);
    expect(s().held).toBeNull();
    expect(s().editing).toEqual({ id: 'b', original: 'I’ll bring the bands', note: undefined, endsAt: Date.parse('2026-12-26T17:47:00Z'), saving: false, failed: null });
  });

  it('a photo\'s words: the note that the photo stays', () => {
    s().startEdit(msg('p', { imagePaths: ['x.jpg'], body: 'Class of the year' }));
    expect(s().editing?.note).toBe('The photo stays as it is.');
  });

  it('saved: the box closes', async () => {
    const sent = later();
    edit.mockReturnValue(sent.promise);
    s().startEdit(messages[1]);
    s().saveEdit('I’ll bring the bands and a mat');
    expect(edit).toHaveBeenCalledWith('b', 'I’ll bring the bands and a mat');
    expect(s().editing?.saving).toBe(true);
    s().saveEdit('again');
    expect(edit).toHaveBeenCalledTimes(1);
    sent.resolve();
    await flush();
    expect(s().editing).toBeNull();
  });

  it('no connection while saving: the banner shows, the words stay and Save works again', async () => {
    edit.mockRejectedValueOnce(new ChatActionError('offline', 'x'));
    s().startEdit(messages[1]);
    s().saveEdit('new words');
    await flush();
    expect(s().offline).toBe(true);
    expect(s().editing).toMatchObject({ id: 'b', saving: false, failed: null });
    s().saveEdit('new words');
    await flush();
    expect(edit).toHaveBeenCalledTimes(2);
    expect(s().editing).toBeNull();
  });

  it('the server says the 15 minutes are over: Save turns off, the words stay', async () => {
    edit.mockRejectedValue(new ChatActionError('too_late', 'x'));
    s().startEdit(messages[1]);
    s().saveEdit('new words');
    await flush();
    expect(s().editing).toMatchObject({ id: 'b', saving: false, endsAt: 0 });
    expect(say).not.toHaveBeenCalled();
  });

  it('any other refusal: the line above the box, and Save works again', async () => {
    edit.mockRejectedValue(new ChatActionError('refused', 'x'));
    s().startEdit(messages[1]);
    s().saveEdit('new words');
    await flush();
    expect(s().editing).toMatchObject({ saving: false, failed: 'message_edit_failed' });
  });

  it('removed by the coach while editing (seen on a read): the box says so and keeps the words as a new message (rule H)', () => {
    s().startEdit(messages[1]);
    messages = [messages[0], msg('b', { removed: true, deleted: 'coach' })];
    redraw();
    expect(s().editing).toBeNull();
    expect(s().notice).toBe('Your coach removed this message. Your words are still here as a new message.');
    s().clearNotice();
    expect(s().notice).toBeNull();
  });

  it('deleted by me on another phone while editing', () => {
    s().startEdit(messages[1]);
    messages = [messages[0], msg('b', { removed: true, deleted: 'sender' })];
    redraw();
    expect(s().notice).toBe('You deleted this message. Your words are still here as a new message.');
  });

  it('not allowed while saving: the edit stays open with Save, never "your coach removed this message"', async () => {
    edit.mockRejectedValueOnce(new ChatActionError('denied', 'x'));
    s().startEdit(messages[1]);
    s().saveEdit('new words');
    await flush();
    // Still an edit of message b: a second tap saves again, it never sends the words as a new message.
    expect(s().editing).toMatchObject({ id: 'b', saving: false, failed: 'message_edit_failed' });
    expect(s().notice).toBeNull();
    expect(reread).toHaveBeenCalledTimes(1);
    s().saveEdit('new words');
    await flush();
    expect(edit.mock.calls).toEqual([['b', 'new words'], ['b', 'new words']]);
    expect(s().editing).toBeNull();
  });

  it('a save that works takes the no-connection banner away', async () => {
    edit.mockRejectedValueOnce(new ChatActionError('offline', 'x'));
    s().startEdit(messages[1]);
    s().saveEdit('new words');
    await flush();
    expect(s().offline).toBe(true);
    s().saveEdit('new words');
    await flush();
    expect(s().offline).toBe(false);
  });

  it('the server says it is gone when saving: the same line, and the chat is read again', async () => {
    edit.mockRejectedValue(new ChatActionError('gone', 'x'));
    s().startEdit(messages[1]);
    s().saveEdit('new words');
    await flush();
    expect(s().editing).toBeNull();
    expect(s().notice).toBe('Your coach removed this message. Your words are still here as a new message.');
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('a new edit clears the old line; cancel closes the box', () => {
    s().startEdit(messages[1]);
    messages = [messages[0], msg('b', { removed: true, deleted: 'coach' })];
    redraw();
    s().startEdit(msg('c'));
    expect(s().notice).toBeNull();
    s().cancelEdit();
    expect(s().editing).toBeNull();
  });
});

describe('deleting', () => {
  it('asks first; Cancel changes nothing', () => {
    s().hold('b');
    s().askDelete('b');
    expect(s().held).toBeNull();
    expect(s().asking).toBe('b');
    s().cancelDelete();
    expect(s().asking).toBeNull();
    expect(remove).not.toHaveBeenCalled();
  });

  it('deletes once, with the box held open and busy until the answer', async () => {
    const sent = later();
    remove.mockReturnValue(sent.promise);
    s().askDelete('b');
    s().confirmDelete();
    s().confirmDelete();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(s().deleting).toBe(true);
    // The live event may arrive before the answer: the box does not flicker shut and open.
    messages = [messages[0], msg('b', { removed: true, deleted: 'sender' })];
    redraw();
    expect(s().asking).toBe('b');
    sent.resolve();
    await flush();
    expect(s().asking).toBeNull();
    expect(s().deleting).toBe(false);
  });

  it('deleting the message whose words are in the box closes the edit too', async () => {
    s().startEdit(messages[1]);
    s().askDelete('b');
    s().confirmDelete();
    await flush();
    expect(s().editing).toBeNull();
    expect(s().notice).toBeNull();
  });

  it('no connection: the box closes, the banner shows, the message stays (rule J)', async () => {
    remove.mockRejectedValue(new ChatActionError('offline', 'x'));
    s().askDelete('b');
    s().confirmDelete();
    await flush();
    expect(s().asking).toBeNull();
    expect(s().offline).toBe(true);
    expect(say).not.toHaveBeenCalled();
  });

  it('Cancel (or Android back) while the delete is on its way keeps the box open until the answer', async () => {
    const going = later();
    remove.mockReturnValue(going.promise);
    s().askDelete('b');
    s().confirmDelete();
    s().cancelDelete();
    expect(s().asking).toBe('b');
    expect(s().deleting).toBe(true);
    going.resolve();
    await flush();
    expect(s().asking).toBeNull();
  });

  it('a delete that works takes the no-connection banner away', async () => {
    remove.mockRejectedValueOnce(new ChatActionError('offline', 'x'));
    s().askDelete('b');
    s().confirmDelete();
    await flush();
    expect(s().offline).toBe(true);
    s().askDelete('b');
    s().confirmDelete();
    await flush();
    expect(s().offline).toBe(false);
  });

  it('the question closes when someone else\'s action removes the message first', () => {
    s().askDelete('b');
    messages = [messages[0]];
    redraw();
    expect(s().asking).toBeNull();
  });
});
