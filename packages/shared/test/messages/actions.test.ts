import { describe, expect, it } from 'vitest';
import {
  DELETE_WINDOW_MS,
  EDIT_WINDOW_MS,
  MESSAGE_BODY_MAX,
  applyMessageReaction,
  canDeleteMessage,
  canEditMessage,
  editWindowLeftMs,
  editedLabel,
  groupRefusal,
  messageReactionSummary,
  nextReactionOnTap,
  reconcileMessageReactions,
  type MessageReactionRow,
} from '../../src';

const NOW = '2026-12-24T12:00:00.000Z';
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const base = { senderId: 'me', viewerId: 'me', createdAt: ago(60_000), deletedAt: null };

describe('canEditMessage', () => {
  it('lets the sender edit inside 15 minutes', () => {
    expect(EDIT_WINDOW_MS).toBe(15 * 60_000);
    expect(canEditMessage(base, NOW)).toBe(true);
    expect(canEditMessage({ ...base, createdAt: ago(EDIT_WINDOW_MS - 1000) }, NOW)).toBe(true);
  });
  it('refuses at and after 15 minutes', () => {
    expect(canEditMessage({ ...base, createdAt: ago(EDIT_WINDOW_MS) }, NOW)).toBe(false);
    expect(canEditMessage({ ...base, createdAt: ago(EDIT_WINDOW_MS + 1000) }, NOW)).toBe(false);
  });
  it('refuses anyone but the sender, and deleted messages', () => {
    expect(canEditMessage({ ...base, viewerId: 'coach' }, NOW)).toBe(false);
    expect(canEditMessage({ ...base, deletedAt: ago(1000) }, NOW)).toBe(false);
  });
  it('refuses a bad time instead of guessing', () => {
    expect(canEditMessage({ ...base, createdAt: 'nope' }, NOW)).toBe(false);
  });
});

describe('canDeleteMessage', () => {
  it('lets the sender delete for 2 days', () => {
    expect(DELETE_WINDOW_MS).toBe(2 * 24 * 60 * 60_000);
    expect(canDeleteMessage(base, NOW)).toBe(true);
    expect(canDeleteMessage({ ...base, createdAt: ago(DELETE_WINDOW_MS - 1000) }, NOW)).toBe(true);
  });
  it('refuses at and after 2 days', () => {
    expect(canDeleteMessage({ ...base, createdAt: ago(DELETE_WINDOW_MS) }, NOW)).toBe(false);
    expect(canDeleteMessage({ ...base, createdAt: ago(DELETE_WINDOW_MS + 1000) }, NOW)).toBe(false);
  });
  it('refuses anyone but the sender, deleted messages and a bad time', () => {
    expect(canDeleteMessage({ ...base, viewerId: 'coach' }, NOW)).toBe(false);
    expect(canDeleteMessage({ ...base, deletedAt: ago(1000) }, NOW)).toBe(false);
    expect(canDeleteMessage({ ...base, createdAt: 'nope' }, NOW)).toBe(false);
  });
});

describe('editWindowLeftMs', () => {
  it('counts down and stops at zero', () => {
    expect(editWindowLeftMs(ago(60_000), NOW)).toBe(EDIT_WINDOW_MS - 60_000);
    expect(editWindowLeftMs(ago(EDIT_WINDOW_MS * 2), NOW)).toBe(0);
  });
});

describe('editedLabel', () => {
  it('says Edited only for an edited message', () => {
    expect(editedLabel(null)).toBeNull();
    expect(editedLabel(undefined)).toBeNull();
    expect(editedLabel(ago(1000))).toBe('Edited');
  });
});

describe('MESSAGE_BODY_MAX', () => {
  it('matches the database', () => expect(MESSAGE_BODY_MAX).toBe(4000));
});

const row = (userId: string, reaction: MessageReactionRow['reaction'], updatedAt: string, name = userId): MessageReactionRow => ({
  userId,
  reaction,
  updatedAt,
  name,
});

describe('messageReactionSummary', () => {
  it('counts one reaction per person, skips cleared ones, in the fixed order', () => {
    const rows = [
      row('a', 'fire', ago(3000)),
      row('b', 'heart', ago(2000)),
      row('c', 'fire', ago(1000)),
      row('d', null, ago(500)),
    ];
    const s = messageReactionSummary(rows, 'c');
    expect(s.map((x) => [x.key, x.count, x.mine])).toEqual([
      ['heart', 1, false],
      ['fire', 2, true],
    ]);
    expect(s[1]?.userIds).toEqual(['c', 'a']);
  });
  it('is empty with none', () => expect(messageReactionSummary([], 'me')).toEqual([]));
});

describe('nextReactionOnTap', () => {
  const rows = [row('me', 'fire', ago(1000))];
  it('takes mine off when tapped again', () => expect(nextReactionOnTap(rows, 'me', 'fire')).toBeNull());
  it('replaces mine with another', () => expect(nextReactionOnTap(rows, 'me', 'clap')).toBe('clap'));
  it('adds when I had none', () => expect(nextReactionOnTap([], 'me', 'clap')).toBe('clap'));
});

describe('applyMessageReaction', () => {
  it('replaces the person row, never duplicating', () => {
    const rows = [row('me', 'fire', ago(2000)), row('a', 'heart', ago(2000))];
    const next = applyMessageReaction(rows, row('me', 'clap', ago(0)));
    expect(next).toHaveLength(2);
    expect(next.find((r) => r.userId === 'me')?.reaction).toBe('clap');
  });
  it('keeps a cleared row as null so the live update is not lost', () => {
    const next = applyMessageReaction([row('me', 'fire', ago(2000))], row('me', null, ago(0)));
    expect(next).toEqual([row('me', null, ago(0))]);
  });
  it('ignores an older update than the one held', () => {
    const held = [row('me', 'clap', ago(0))];
    expect(applyMessageReaction(held, row('me', 'fire', ago(5000)))).toEqual(held);
  });
  it('adds a new person', () => expect(applyMessageReaction([], row('a', 'heart', ago(0)))).toHaveLength(1));
});

describe('groupRefusal for message actions', () => {
  it('names the new hints', () => {
    expect(groupRefusal({ hint: 'edit_too_late' })).toBe('message_edit_too_late');
    expect(groupRefusal({ hint: 'delete_too_late' })).toBe('message_delete_too_late');
    expect(groupRefusal({ hint: 'message_gone' })).toBe('message_gone');
    expect(groupRefusal({ hint: 'group_archived' })).toBe('group_archived');
  });
});

describe('reconcileMessageReactions (a read that returns only the reactions still on)', () => {
  const never = () => false;
  const always = () => true;
  it('adds and updates rows from the snapshot', () => {
    const next = reconcileMessageReactions([row('a', 'fire', ago(2000))], [row('a', 'clap', ago(1000)), row('b', 'heart', ago(500))], always);
    expect(next.map((r) => [r.userId, r.reaction])).toEqual([['a', 'clap'], ['b', 'heart']]);
  });
  it('removes a reaction taken off while the page was away (missing from the snapshot, nothing newer seen)', () => {
    const next = reconcileMessageReactions([row('a', 'fire', ago(2000)), row('b', 'heart', ago(2000))], [row('b', 'heart', ago(2000))], always);
    expect(next.map((r) => r.userId)).toEqual(['b']);
  });
  it('keeps a row a live change or tap touched after the read began, even when the snapshot lacks it', () => {
    const next = reconcileMessageReactions([row('a', 'fire', ago(100))], [], (u) => u !== 'a');
    expect(next.map((r) => r.userId)).toEqual(['a']);
  });
  it('never undoes a newer live change: an older snapshot row loses, and a taken-off marker stays', () => {
    const held = [row('a', null, ago(0)), row('b', 'clap', ago(0))];
    const next = reconcileMessageReactions(held, [row('a', 'fire', ago(5000)), row('b', 'heart', ago(5000))], never);
    expect(next.find((r) => r.userId === 'a')?.reaction).toBeNull();
    expect(next.find((r) => r.userId === 'b')?.reaction).toBe('clap');
  });
  it('an empty snapshot with nothing touched clears the message', () => {
    expect(reconcileMessageReactions([row('a', 'fire', ago(2000))], [], always)).toEqual([]);
  });
  it('a pinned person keeps the held row whatever the snapshot says (my own tap not yet settled)', () => {
    const pinned = (u: string) => u === 'a';
    const guess = '1970-01-01T00:00:00.000Z';
    // my tap puts fire (dated 1970); the snapshot has my old heart, which would win by date
    expect(reconcileMessageReactions([row('a', 'fire', guess)], [row('a', 'heart', ago(5000))], always, pinned).map((r) => r.reaction)).toEqual(['fire']);
    // my tap takes mine off (marker dated 1970); the snapshot still lists it
    expect(reconcileMessageReactions([row('a', null, guess)], [row('a', 'heart', ago(5000))], always, pinned)[0]?.reaction).toBeNull();
    // nothing held for me (took off a reaction that was never shown): the snapshot row is not drawn
    expect(reconcileMessageReactions([], [row('a', 'heart', ago(5000)), row('b', 'clap', ago(5000))], always, pinned).map((r) => r.userId)).toEqual(['b']);
    // a pinned held row stays even when the snapshot lacks it
    expect(reconcileMessageReactions([row('a', 'fire', guess)], [], always, pinned).map((r) => r.userId)).toEqual(['a']);
  });
  it('once nothing is pinned a later snapshot wins again over a row dated 1970', () => {
    const next = reconcileMessageReactions([row('a', 'fire', '1970-01-01T00:00:00.000Z')], [row('a', 'heart', ago(5000))], always, () => false);
    expect(next.map((r) => r.reaction)).toEqual(['heart']);
  });
});
