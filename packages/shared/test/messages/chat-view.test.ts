import { describe, expect, it } from 'vitest';
import {
  deletedLine,
  editSaveState,
  listPreviewLine,
  mergeFresh,
  messageMenuItems,
  canReactToMessage,
  reactionPill,
  reactionPillFace,
  reactorInitials,
  reportCardParts,
  phoneMessageMenu,
  whoReactedList,
  deleteAskLine,
  editGoneLine,
  keptAsNewMessage,
  bodyTooLong,
} from '../../src/messages/chat-view';
import { MESSAGE_BODY_MAX, type MessageReactionRow } from '../../src/messages/actions';
import type { ReactionSummary } from '../../src/community/reactions';

const info = (key: ReactionSummary['key'], emoji: string, count: number, mine = false): ReactionSummary => ({
  key,
  emoji,
  label: key,
  count,
  mine,
  userIds: Array.from({ length: count }, (_, i) => `${key}${i}`),
  names: [],
}) as ReactionSummary;

describe('deletedLine', () => {
  it('uses the viewer-relative words for a sender delete and keeps today\'s line for a removal', () => {
    expect(deletedLine('sender', true)).toBe('You deleted this message');
    expect(deletedLine('sender', false)).toBe('This message was deleted');
    expect(deletedLine('coach', true)).toBe('Message removed');
    expect(deletedLine('coach', false)).toBe('Message removed');
  });
});

describe('canReactToMessage', () => {
  it('is off for deleted lines and in an archived group', () => {
    expect(canReactToMessage({ deleted: false, archived: false })).toBe(true);
    expect(canReactToMessage({ deleted: true, archived: false })).toBe(false);
    expect(canReactToMessage({ deleted: false, archived: true })).toBe(false);
  });
});

describe('messageMenuItems', () => {
  const base = { mine: false, deleted: false, archived: false, editable: false, hasWords: true };
  it('gives the coach Copy and Remove on a client\'s message (no Report)', () => {
    expect(messageMenuItems(base)).toEqual(['copy', 'remove']);
  });
  it('gives own words Copy, Edit and Delete', () => {
    expect(messageMenuItems({ ...base, mine: true, editable: true })).toEqual(['copy', 'edit', 'delete']);
  });
  it('drops Edit once it is not allowed (15 minutes, archived, photo only)', () => {
    expect(messageMenuItems({ ...base, mine: true, editable: false })).toEqual(['copy', 'delete']);
  });
  it('drops Delete after the 2 days to delete, and keeps Copy', () => {
    expect(messageMenuItems({ ...base, mine: true, editable: false, deletable: false })).toEqual(['copy']);
    expect(messageMenuItems({ ...base, mine: true, editable: false, deletable: true })).toEqual(['copy', 'delete']);
    expect(messageMenuItems({ ...base, deletable: false })).toEqual(['copy', 'remove']);
  });
  it('has Copy only when there are words', () => {
    expect(messageMenuItems({ ...base, mine: true, hasWords: false })).toEqual(['delete']);
    expect(messageMenuItems({ ...base, hasWords: false })).toEqual(['remove']);
  });
  it('keeps own Delete in an archived group, and offers nothing on a deleted line', () => {
    expect(messageMenuItems({ ...base, mine: true, archived: true })).toEqual(['copy', 'delete']);
    expect(messageMenuItems({ ...base, mine: true, deleted: true })).toEqual([]);
  });
  it('has no Remove in a private chat: a client\'s words get Copy only, their photo alone nothing', () => {
    expect(messageMenuItems({ ...base, canRemove: false })).toEqual(['copy']);
    expect(messageMenuItems({ ...base, canRemove: false, hasWords: false })).toEqual([]);
    expect(messageMenuItems({ ...base, canRemove: false, mine: true, editable: true })).toEqual(['copy', 'edit', 'delete']);
  });
});

describe('listPreviewLine', () => {
  const m = { body: 'See you all Friday', imagePaths: [] as string[], mine: true, deleted: null as 'sender' | 'coach' | null };
  it('is the words, or Photo for a photo alone', () => {
    expect(listPreviewLine(m)).toBe('See you all Friday');
    expect(listPreviewLine({ ...m, body: '', imagePaths: ['a'] })).toBe('📷 Photo');
    expect(listPreviewLine({ ...m, body: '  ' })).toBe('');
  });
  it('says what happened to a deleted message', () => {
    expect(listPreviewLine({ ...m, deleted: 'sender' })).toBe('You deleted this message');
    expect(listPreviewLine({ ...m, mine: false, deleted: 'sender' })).toBe('This message was deleted');
    expect(listPreviewLine({ ...m, deleted: 'coach' })).toBe('Message removed');
  });
});

describe('reactionPill', () => {
  it('shows each used emoji once and no number for a single reaction', () => {
    expect(reactionPill([info('fire', '🔥', 1)])).toMatchObject({ emojis: ['🔥'], total: 1, countLabel: null, mine: false });
  });
  it('counts people from two up, and flags mine', () => {
    const p = reactionPill([info('muscle', '💪', 2), info('fire', '🔥', 1, true)]);
    expect(p).toMatchObject({ emojis: ['💪', '🔥'], total: 3, countLabel: '3', mine: true });
    expect(p?.label).toBe('3 reactions: 2 muscle, 1 fire. Show who reacted');
  });
  it('is null with no reactions', () => {
    expect(reactionPill([])).toBeNull();
  });
});

describe('reactorInitials', () => {
  it('takes two letters', () => {
    expect(reactorInitials('Sam Mercer')).toBe('SM');
    expect(reactorInitials('Marco')).toBe('M');
    expect(reactorInitials('  ')).toBe('?');
  });
});

describe('editSaveState', () => {
  const ok = { original: 'a', draft: 'ab', saving: false, leftMs: 1000 };
  it('allows a changed, non-empty edit inside the window', () => {
    expect(editSaveState(ok)).toBe('ok');
  });
  it('is off for empty, unchanged, saving and over', () => {
    expect(editSaveState({ ...ok, draft: '  ' })).toBe('empty');
    expect(editSaveState({ ...ok, draft: 'a ' })).toBe('unchanged');
    expect(editSaveState({ ...ok, saving: true })).toBe('saving');
    expect(editSaveState({ ...ok, leftMs: 0 })).toBe('over');
  });
});

describe('mergeFresh', () => {
  type M = { id: string; createdAt: string; body: string; editedAt?: string | null; deletedAt?: string | null };
  const base: M = { id: '1', createdAt: '2026-12-01T10:00:00Z', body: 'old' };
  it('adds and replaces like mergeById, oldest first', () => {
    const out = mergeFresh<M>([base], [{ id: '2', createdAt: '2026-12-01T09:00:00Z', body: 'x' }, { ...base, body: 'same' }]);
    expect(out.map((m) => m.id)).toEqual(['2', '1']);
    expect(out[1]!.body).toBe('same');
  });
  it('keeps a newer edit over a slow older copy', () => {
    const held = { ...base, body: 'new', editedAt: '2026-12-01T10:05:00Z' };
    expect(mergeFresh<M>([held], [{ ...base, body: 'old' }])[0]!.body).toBe('new');
    expect(mergeFresh<M>([held], [{ ...base, body: 'older edit', editedAt: '2026-12-01T10:02:00Z' }])[0]!.body).toBe('new');
    expect(mergeFresh<M>([held], [{ ...base, body: 'later', editedAt: '2026-12-01T10:06:00Z' }])[0]!.body).toBe('later');
  });
  it('never brings a deleted message back', () => {
    const held = { ...base, body: '', deletedAt: '2026-12-01T10:05:00Z' };
    expect(mergeFresh<M>([held], [base])[0]!.deletedAt).toBe('2026-12-01T10:05:00Z');
    expect(mergeFresh<M>([base], [held])[0]!.deletedAt).toBe('2026-12-01T10:05:00Z');
  });
});

describe('reportCardParts wordsStay', () => {
  const del = { deletedAt: '2026-12-24T10:00:00Z', deletedBy: 'marco', senderId: 'marco' };
  it('is false when the sender deleted it and no words or photos are left in the report', () => {
    expect(reportCardParts({ body: '', imageCount: 0, note: 'x', message: del }).wordsStay).toBe(false);
  });
  it('is true while the report still holds words, and false for a photo-only message (no words are drawn for it)', () => {
    expect(reportCardParts({ body: 'hi', imageCount: 0, note: '', message: del }).wordsStay).toBe(true);
    expect(reportCardParts({ body: '', imageCount: 1, note: '', message: del }).wordsStay).toBe(false);
  });
});

describe('reportCardParts', () => {
  const live = { deletedAt: null, deletedBy: null, senderId: 'marco' };
  it('leaves out words and note that were cleared after 90 days, and invents nothing', () => {
    expect(reportCardParts({ body: '', imageCount: 0, note: '', message: live })).toEqual({ words: null, photos: 0, note: null, senderDeleted: false, coachRemoved: false, wordsStay: false });
    expect(reportCardParts({ body: '   ', imageCount: 2, note: null, message: live })).toMatchObject({ words: null, photos: 2, note: null });
  });
  it('keeps the words as reported and the reporter\'s note', () => {
    expect(reportCardParts({ body: 'Nobody wants you here', imageCount: 0, note: 'rude', message: live })).toMatchObject({ words: 'Nobody wants you here', note: 'rude' });
  });
  it('tells a sender delete from a coach removal from a live or missing message', () => {
    const del = { deletedAt: '2026-12-24T10:00:00Z', senderId: 'marco' };
    expect(reportCardParts({ body: 'x', imageCount: 0, note: '', message: { ...del, deletedBy: 'marco' } })).toMatchObject({ senderDeleted: true, coachRemoved: false });
    expect(reportCardParts({ body: 'x', imageCount: 0, note: '', message: { ...del, deletedBy: 'sam' } })).toMatchObject({ senderDeleted: false, coachRemoved: true });
    expect(reportCardParts({ body: 'x', imageCount: 0, note: '', message: null })).toMatchObject({ senderDeleted: false, coachRemoved: false });
  });
});

describe('reactionPillFace (the pill as the phone pictures draw it)', () => {
  it('is null with no reactions', () => {
    expect(reactionPillFace([])).toBeNull();
  });
  it('shows no number for one person, and the number of people from two up', () => {
    expect(reactionPillFace([info('heart', '❤️', 1)])).toMatchObject({ emojis: ['❤️'], countLabel: null, mine: false });
    expect(reactionPillFace([info('muscle', '💪', 2), info('fire', '🔥', 1)])).toMatchObject({ emojis: ['💪', '🔥'], countLabel: '3' });
    expect(reactionPillFace([info('heart', '❤️', 1), info('fire', '🔥', 1)])?.countLabel).toBe('2');
  });
  it('keeps the three most used emojis, ties in the fixed order', () => {
    const face = reactionPillFace([info('heart', '❤️', 1), info('muscle', '💪', 4), info('fire', '🔥', 1), info('clap', '👏', 2), info('party', '🎉', 1)]);
    expect(face?.emojis).toEqual(['💪', '👏', '❤️']);
    expect(face?.countLabel).toBe('9');
  });
  it('says 99+ over 99 people, and the exact number up to 99', () => {
    expect(reactionPillFace([info('heart', '❤️', 99)])?.countLabel).toBe('99');
    expect(reactionPillFace([info('heart', '❤️', 60), info('clap', '👏', 30), info('fire', '🔥', 10)])?.countLabel).toBe('99+');
  });
  it('flags mine, and reads out every reaction without offering an action', () => {
    const face = reactionPillFace([info('muscle', '💪', 2, true), info('fire', '🔥', 1)]);
    expect(face?.mine).toBe(true);
    expect(face?.label).toBe('3 reactions: 2 muscle, 1 fire. One is yours');
    expect(reactionPillFace([info('heart', '❤️', 1)])?.label).toBe('1 reaction: 1 heart');
  });
});

describe('phoneMessageMenu (press and hold on the phone)', () => {
  const base = { mine: true, deleted: false, pending: false, archived: false, editable: true, hasWords: true, canReport: false, canBlock: false };

  it('my own words: the reactions, then Copy, Edit and Delete', () => {
    expect(phoneMessageMenu(base)).toEqual({ reactions: true, items: ['reply', 'copy', 'edit', 'delete'] });
  });

  it('a group admin gets Remove message on others\' messages, between Copy and Report', () => {
    const others = { ...base, mine: false, canReport: true, canBlock: true };
    expect(phoneMessageMenu({ ...others, canRemove: true })?.items).toEqual(['reply', 'copy', 'remove', 'report', 'block']);
    expect(phoneMessageMenu(others)?.items).toEqual(['reply', 'copy', 'report', 'block']);
    expect(phoneMessageMenu({ ...others, canRemove: true, archived: true })?.items).not.toContain('remove');
    expect(phoneMessageMenu({ ...base, canRemove: true })?.items).not.toContain('remove');
  });

  it('after the 15 minutes there is no Edit', () => {
    expect(phoneMessageMenu({ ...base, editable: false })?.items).toEqual(['reply', 'copy', 'delete']);
  });
  it('drops Delete after the 2 days to delete; Reply, Copy and the reactions stay', () => {
    expect(phoneMessageMenu({ ...base, editable: false, deletable: false })).toEqual({ reactions: true, items: ['reply', 'copy'] });
    expect(phoneMessageMenu({ ...base, editable: false, deletable: true })?.items).toEqual(['reply', 'copy', 'delete']);
  });

  it('my photo without words: no Copy and no Edit, only Delete', () => {
    expect(phoneMessageMenu({ ...base, hasWords: false })?.items).toEqual(['reply', 'delete']);
  });

  it('someone else in a group: Copy, Report and Block', () => {
    expect(phoneMessageMenu({ ...base, mine: false, canReport: true, canBlock: true })).toEqual({ reactions: true, items: ['reply', 'copy', 'report', 'block'] });
  });

  it('a coach in a group can be reported, not blocked', () => {
    expect(phoneMessageMenu({ ...base, mine: false, canReport: true, canBlock: false })?.items).toEqual(['reply', 'copy', 'report']);
  });

  it('a photo without words from someone else has no Copy', () => {
    expect(phoneMessageMenu({ ...base, mine: false, hasWords: false, canReport: true, canBlock: true })?.items).toEqual(['reply', 'report', 'block']);
  });

  it('my coach in the private chat: reactions and Copy only', () => {
    expect(phoneMessageMenu({ ...base, mine: false })).toEqual({ reactions: true, items: ['reply', 'copy'] });
  });

  it('an archived group: no reactions and no Edit; Copy and Delete stay', () => {
    expect(phoneMessageMenu({ ...base, archived: true })).toEqual({ reactions: false, items: ['copy', 'delete'] });
  });

  it('nothing to hold: a deleted line, and a message still sending or not sent', () => {
    expect(phoneMessageMenu({ ...base, deleted: true })).toBeNull();
    expect(phoneMessageMenu({ ...base, pending: true })).toBeNull();
  });

  it('nothing to offer at all gives no menu (a coach\'s photo without words in an archived chat)', () => {
    expect(phoneMessageMenu({ ...base, mine: false, archived: true, hasWords: false })).toBeNull();
  });
});

describe('the words around delete and a message that went while editing', () => {
  it('asks per chat', () => {
    expect(deleteAskLine('group')).toBe('It will be deleted for everyone in the group.');
    expect(deleteAskLine('private')).toBe('It will be deleted for you and your coach.');
  });

  it('says who took the message and that the words stay', () => {
    expect(editGoneLine('coach')).toBe('Your coach removed this message. Your words are still here as a new message.');
    expect(editGoneLine('sender')).toBe('You deleted this message. Your words are still here as a new message.');
  });
});

describe('whoReactedList', () => {
  const row = (userId: string, reaction: MessageReactionRow['reaction'], minute: number): MessageReactionRow => ({
    userId,
    reaction,
    updatedAt: `2026-12-24T17:${String(minute).padStart(2, '0')}:00Z`,
    name: '',
  });
  const names: Record<string, string> = { me: 'Lena Meyer', p: 'Priya', d: 'Dana', s: 'Sam M.', o: 'Omar' };
  const who = { nameOf: (id: string) => names[id] ?? 'Former member', isCoach: (id: string) => id === 's', canTakeOff: true };
  const rows = [row('o', 'party', 1), row('s', 'muscle', 9), row('me', 'fire', 5), row('d', 'muscle', 4), row('p', 'muscle', 2), row('x', null, 3)];

  it('lists me first as "You", then the fixed reaction order, earliest first (picture react-1)', () => {
    const list = whoReactedList(rows, 'me', who);
    expect(list.title).toBe('5 reactions');
    expect(list.people.map((p) => [p.name, p.emoji, p.note])).toEqual([
      ['You', '🔥', 'Tap to take it off'],
      ['Priya', '💪', null],
      ['Dana', '💪', null],
      ['Sam M.', '💪', 'Coach'],
      ['Omar', '🎉', null],
    ]);
    expect(list.people[0]).toMatchObject({ mine: true, initials: 'LM', reaction: 'fire', userId: 'me' });
    expect(list.people[3]?.initials).toBe('SM');
  });

  it('one reaction is "1 reaction"; a reaction taken off is not listed', () => {
    expect(whoReactedList([row('p', 'heart', 1), row('x', null, 2)], 'me', who)).toMatchObject({ title: '1 reaction', people: [{ name: 'Priya' }] });
  });

  it('where a reaction cannot be taken off (an archived group) my row does not offer it', () => {
    expect(whoReactedList(rows, 'me', { ...who, canTakeOff: false }).people[0]?.note).toBeNull();
  });

  it('someone who left keeps a row with the fallback name', () => {
    expect(whoReactedList([row('gone', 'clap', 1)], 'me', who).people[0]).toMatchObject({ name: 'Former member', initials: 'FM' });
  });
});

describe('keptAsNewMessage: the words of an edit whose message went, kept as a new message (rule H)', () => {
  it('the typed words first, then what was being written before the edit', () => {
    expect(keptAsNewMessage('I’ll bring the bands', 'See you at 6')).toBe('I’ll bring the bands\nSee you at 6');
  });

  it('an empty side is left out', () => {
    expect(keptAsNewMessage('Typed', '   ')).toBe('Typed');
    expect(keptAsNewMessage(' \n', 'Earlier')).toBe('Earlier');
    expect(keptAsNewMessage('', '')).toBe('');
  });

  // Review of PR 9 (26 Dec): nothing typed is cut silently. Together the two may be longer than a message may be;
  // the composer then keeps Send off and says so (bodyTooLong) until the person shortens it.
  it('keeps every word of both, also when together they are longer than a message may be', () => {
    const typed = 'a'.repeat(3000);
    const earlier = 'b'.repeat(3000);
    const kept = keptAsNewMessage(typed, earlier);
    expect(kept).toBe(`${typed}\n${earlier}`);
    expect(bodyTooLong(kept)).toBe(true);
  });

  it('an emoji at the limit stays whole', () => {
    const kept = keptAsNewMessage('a'.repeat(MESSAGE_BODY_MAX - 2), '🔥🔥');
    expect(kept.endsWith('\n🔥🔥')).toBe(true);
  });
});

describe('bodyTooLong: the words in the box are longer than a message may be', () => {
  it('counts the box as it is, the way the box itself limits typing', () => {
    expect(bodyTooLong('')).toBe(false);
    expect(bodyTooLong('a'.repeat(MESSAGE_BODY_MAX))).toBe(false);
    expect(bodyTooLong('a'.repeat(MESSAGE_BODY_MAX + 1))).toBe(true);
  });
});
