// Comment threads on a post: one level of replies. Pure, so the phone and the coach site group, clamp and tint the same way.

/** The fields threading needs from a comment. A deleted comment that still has replies arrives with `deletedAt` set. */
export type ThreadComment = { id: string; authorId: string; parentId: string | null; createdAt: string; deletedAt?: string | null };

export type Thread<T extends ThreadComment> = {
  comment: T;
  /** Every visible reply, oldest first. */
  replies: T[];
  /** The newest few replies (still oldest first), shown before "See N more replies". */
  shownReplies: T[];
  /** Replies hidden behind "See N more replies". */
  olderCount: number;
};

/** How many replies show before "See N more replies". */
export const REPLIES_SHOWN = 2;

const byTime = <T extends ThreadComment>(a: T, b: T) => (a.createdAt === b.createdAt ? (a.id < b.id ? -1 : 1) : a.createdAt < b.createdAt ? -1 : 1);

/**
 * Top-level comments oldest first, each with its replies oldest first. Comments by people I blocked are dropped (the
 * database hides them too); replies whose top-level comment is gone from view go with it. A comment that was deleted
 * and has no visible replies left is dropped, so no empty stub shows.
 */
export function buildThreads<T extends ThreadComment>(comments: readonly T[], blocked: ReadonlySet<string> = new Set(), shown = REPLIES_SHOWN): Thread<T>[] {
  const visible = comments.filter((c) => !blocked.has(c.authorId));
  const repliesOf = new Map<string, T[]>();
  for (const c of visible) {
    if (c.parentId) repliesOf.set(c.parentId, [...(repliesOf.get(c.parentId) ?? []), c]);
  }
  return visible
    .filter((c) => !c.parentId)
    .sort(byTime)
    .flatMap((c) => {
      const replies = (repliesOf.get(c.id) ?? []).sort(byTime);
      if (c.deletedAt && replies.length === 0) return [];
      const cut = Math.max(replies.length - shown, 0);
      return [{ comment: c, replies, shownReplies: replies.slice(cut), olderCount: cut }];
    });
}

/** Comments and replies that are not stubs: what "N comments" counts. */
export const countComments = (comments: readonly ThreadComment[]): number => comments.filter((c) => !c.deletedAt).length;

/** "1 reply", "3 replies". */
export const replyCountLabel = (n: number): string => `${n} ${n === 1 ? 'reply' : 'replies'}`;

/** "See 1 more reply", "See 3 more replies". */
export const seeMoreRepliesLabel = (n: number): string => `See ${n} more ${n === 1 ? 'reply' : 'replies'}`;

/**
 * A comment's words as runs: "@Name" in front (bold) from the mentioned person's CURRENT name, then the words as stored.
 * Without a name (nobody was named, or the person is gone) it is just the words.
 */
export function mentionRuns(body: string, mentionName: string | null | undefined): { text: string; mention: boolean }[] {
  const name = mentionName?.trim();
  return name ? [{ text: `@${name}`, mention: true }, { text: ` ${body}`, mention: false }] : [{ text: body, mention: false }];
}

// ---- Clamping long comments ----------------------------------------------------------------------------------------

export const CLAMP_LINES = 4;
export const MORE_LABEL = '… more';

/** One laid-out line: its text and how wide it drew (points). */
export type LaidOutLine = { text: string; width: number };

/**
 * A long comment cut to `maxLines` lines ending on a whole word, with "… more" fitting on the last line. `lines` are the
 * comment as laid out in full (the phone's text layout gives them; each already breaks between words). Returns null when it fits.
 *
 * Given widths (the phone), the room is the widest line and "… more" is budgeted by its drawn width (average letter width
 * of the whole comment), with a 10% margin so it never wraps to a fifth line. Given plain strings, it counts characters.
 */
export function clampLines(lines: readonly (string | LaidOutLine)[], maxLines = CLAMP_LINES, more = MORE_LABEL): string | null {
  if (lines.length <= maxLines) return null;
  const laid = lines.map((l) => (typeof l === 'string' ? { text: l, width: l.trimEnd().length } : { text: l.text, width: l.width }));
  const lastText = laid[maxLines - 1]?.text ?? '';
  const chars = laid.reduce((n, l) => n + l.text.trimEnd().length, 0);
  const measured = typeof lines[0] !== 'string';
  const perChar = measured ? laid.reduce((n, l) => n + l.width, 0) / Math.max(chars, 1) : 1;
  const budget = Math.max(...laid.map((l) => l.width));
  const moreWidth = more.length * perChar * (measured ? 1.1 : 1);
  const head = laid.slice(0, maxLines - 1).map((l) => l.text).join('');
  const words = lastText.trimEnd().split(/(?<=\s)/);
  while (words.length > 0 && words.join('').trimEnd().length * perChar + moreWidth > budget) words.pop();
  const last = words.join('').trimEnd();
  // Never end on a dangling mark of punctuation joined to nothing: "three, … more" reads as "three… more".
  const out = `${head}${last}`;
  let end = out.length;
  while (end > 0 && /[\s,;:–-]/.test(out.charAt(end - 1))) end--; // a loop, not `[…]+$` (that regex is quadratic on long input)
  return out.slice(0, end);
}

// ---- Avatar tints --------------------------------------------------------------------------------------------------

/** The number of tints in the fixed table (the apps hold the colours, Light and Dark). */
export const AVATAR_TINTS = 6;

/** A stable tint (0 to 5) for a user: the same person always gets the same colour, on every device. FNV-1a over the id. */
export function tintIndex(userId: string): number {
  let h = 2166136261;
  for (const ch of userId) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % AVATAR_TINTS;
}
