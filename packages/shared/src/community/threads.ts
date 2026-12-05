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

/** What a Reply tap sets up: the comment the reply is sent to (the database moves it under the top-level one) and the words to start with. */
export function replyTarget(target: { id: string; parentId: string | null; authorId: string; authorName: string }, me: string): { parentId: string; prefix: string } {
  // Answering someone else's reply starts with their name; answering a top-level comment, or yourself, does not.
  return { parentId: target.id, prefix: target.parentId && target.authorId !== me ? mentionPrefix(target.authorName) : '' };
}

/** "@Dana Kowalczyk " */
export const mentionPrefix = (name: string): string => `@${name.trim()} `;

/** A reply that is only its @mention has nothing to say. */
export const isOnlyMention = (draft: string, prefix: string): boolean => draft.trim() === prefix.trim();

/** A comment's words as [text, isMention] runs: a leading "@Name" the reader can see is shown bold. */
export function mentionRuns(body: string, mentionName: string | null | undefined): { text: string; mention: boolean }[] {
  const lead = mentionName ? `@${mentionName.trim()}` : null;
  if (lead && body.startsWith(lead) && (body.length === lead.length || /\s/.test(body[lead.length]!))) {
    return [{ text: lead, mention: true }, ...(body.length > lead.length ? [{ text: body.slice(lead.length), mention: false }] : [])];
  }
  return [{ text: body, mention: false }];
}

// ---- Clamping long comments ----------------------------------------------------------------------------------------

export const CLAMP_LINES = 4;
export const MORE_LABEL = '… more';

/**
 * A long comment cut to `maxLines` lines ending on a whole word, with "… more" fitting on the last line. `lines` are the
 * comment as laid out in full (the phone's text layout gives them; each already breaks between words). Returns null when it fits.
 */
export function clampLines(lines: readonly string[], maxLines = CLAMP_LINES, more = MORE_LABEL): string | null {
  if (lines.length <= maxLines) return null;
  const budget = Math.max(...lines.map((l) => l.trimEnd().length));
  const head = lines.slice(0, maxLines - 1).join('');
  const words = (lines[maxLines - 1] ?? '').trimEnd().split(/(?<=\s)/);
  while (words.length > 0 && words.join('').trimEnd().length + more.length > budget) words.pop();
  const last = words.join('').trimEnd();
  // Never end on a dangling mark of punctuation joined to nothing: "three, … more" reads as "three… more".
  return `${head}${last}`.replace(/[\s,;:–-]+$/, '');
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
