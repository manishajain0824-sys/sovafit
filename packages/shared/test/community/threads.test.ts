import { describe, expect, it } from 'vitest';
import {
  AVATAR_TINTS,
  buildThreads,
  clampLines,
  countComments,
  isOnlyMention,
  mentionPrefix,
  mentionRuns,
  replyCountLabel,
  replyTarget,
  seeMoreRepliesLabel,
  tintIndex,
} from '../../src';

const c = (id: string, authorId: string, createdAt: string, parentId: string | null = null, deletedAt: string | null = null) => ({ id, authorId, parentId, createdAt, deletedAt });

describe('buildThreads', () => {
  const rows = [
    c('r2', 'u3', '2026-12-04T10:30:00Z', 't1'),
    c('t2', 'u2', '2026-12-04T10:10:00Z'),
    c('t1', 'u1', '2026-12-04T10:00:00Z'),
    c('r1', 'u2', '2026-12-04T10:20:00Z', 't1'),
    c('r3', 'u1', '2026-12-04T10:40:00Z', 't1'),
  ];
  it('top-level comments oldest first, each with its replies oldest first', () => {
    const t = buildThreads(rows);
    expect(t.map((x) => x.comment.id)).toEqual(['t1', 't2']);
    expect(t[0]!.replies.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
    expect(t[1]!.replies).toEqual([]);
  });
  it('shows the newest 2 replies and counts the older ones', () => {
    const t = buildThreads(rows)[0]!;
    expect(t.shownReplies.map((r) => r.id)).toEqual(['r2', 'r3']);
    expect(t.olderCount).toBe(1);
    expect(buildThreads(rows)[1]!.olderCount).toBe(0);
  });
  it('drops people I blocked, and a thread whose top-level comment is blocked', () => {
    expect(buildThreads(rows, new Set(['u2']))[0]!.replies.map((r) => r.id)).toEqual(['r2', 'r3']);
    expect(buildThreads(rows, new Set(['u1'])).map((x) => x.comment.id)).toEqual(['t2']);
  });
  it('keeps a deleted comment only while it has replies', () => {
    const stub = c('s', 'u1', '2026-12-04T09:00:00Z', null, '2026-12-04T11:00:00Z');
    expect(buildThreads([stub]).length).toBe(0);
    expect(buildThreads([stub, c('r', 'u2', '2026-12-04T09:05:00Z', 's')])[0]!.comment.deletedAt).toBeTruthy();
    expect(countComments([stub, c('r', 'u2', '2026-12-04T09:05:00Z', 's')])).toBe(1);
  });
});

describe('labels and replying', () => {
  it('words', () => {
    expect(replyCountLabel(1)).toBe('1 reply');
    expect(replyCountLabel(3)).toBe('3 replies');
    expect(seeMoreRepliesLabel(1)).toBe('See 1 more reply');
    expect(seeMoreRepliesLabel(3)).toBe('See 3 more replies');
  });
  it('a reply to a top-level comment has no mention; to someone else’s reply it starts with their name', () => {
    expect(replyTarget({ id: 't', parentId: null, authorId: 'u1', authorName: 'Ann' }, 'me')).toEqual({ parentId: 't', prefix: '' });
    expect(replyTarget({ id: 'r', parentId: 't', authorId: 'u1', authorName: 'Ann Lee' }, 'me')).toEqual({ parentId: 'r', prefix: '@Ann Lee ' });
    expect(replyTarget({ id: 'r', parentId: 't', authorId: 'me', authorName: 'Me' }, 'me').prefix).toBe('');
    expect(mentionPrefix(' Ann ')).toBe('@Ann ');
    expect(isOnlyMention('@Ann ', '@Ann ')).toBe(true);
    expect(isOnlyMention('@Ann hi', '@Ann ')).toBe(false);
  });
  it('shows a leading @Name in bold, only when it is the person named', () => {
    expect(mentionRuns('@Dana Kowalczyk 140 for 3', 'Dana Kowalczyk')).toEqual([
      { text: '@Dana Kowalczyk', mention: true },
      { text: ' 140 for 3', mention: false },
    ]);
    expect(mentionRuns('@Danaa hi', 'Dana')).toEqual([{ text: '@Danaa hi', mention: false }]);
    expect(mentionRuns('hi', null)).toEqual([{ text: 'hi', mention: false }]);
    expect(mentionRuns('@Dana', 'Dana')).toEqual([{ text: '@Dana', mention: true }]);
  });
});

describe('clampLines', () => {
  const lines = ['Honestly the best set I have done all ', 'month. The warm-up felt slow, the first ', 'two working sets moved like paint, and ', 'then everything clicked: three personal ', 'bests inside one session.'];
  it('fits: no clamp', () => {
    expect(clampLines(lines.slice(0, 4))).toBeNull();
    expect(clampLines(['a'], 4)).toBeNull();
  });
  it('cuts to 4 lines on a whole word with room for "… more"', () => {
    const out = clampLines(lines)!;
    expect(out.split('\n').length).toBe(1);
    expect(out.startsWith('Honestly the best set I have done all month.')).toBe(true);
    expect(out.endsWith('three')).toBe(true);
    expect(out + '… more').toBe('Honestly the best set I have done all month. The warm-up felt slow, the first two working sets moved like paint, and then everything clicked: three… more');
  });
  it('never splits a word', () => {
    const out = clampLines(['aaaa bbbb ', 'cccc dddd ', 'eeee ffff ', 'gggg hhhh ', 'iiii'], 4)!;
    expect(out.split(' ').every((w) => ['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff', 'gggg', 'hhhh'].includes(w))).toBe(true);
  });
});

describe('tintIndex', () => {
  it('is stable and within the table of 6', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `user-${i}-${i * 7919}`);
    for (const id of ids) {
      expect(tintIndex(id)).toBe(tintIndex(id));
      expect(tintIndex(id)).toBeGreaterThanOrEqual(0);
      expect(tintIndex(id)).toBeLessThan(AVATAR_TINTS);
    }
    expect(new Set(ids.map(tintIndex)).size).toBe(AVATAR_TINTS);
  });
  it('known values (so the phone and the site never disagree)', () => {
    expect(tintIndex('')).toBe(2166136261 % 6);
  });
});
