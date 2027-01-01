// What a chat thread offers and says around reactions, edit and delete (plan ~/sovafit-ops/plans/chat-actions.md §6,
// pictures desk/ rules A to K). Pure rules: the server's answer always wins over these checks.
import { REACTIONS, type ReactionKey, type ReactionSummary } from '../community/reactions';
import { MESSAGE_BODY_MAX, type MessageReactionRow } from './actions';

/** Who deleted a message: its sender, or a coach removing it. */
export type DeletedBy = 'sender' | 'coach';

/** The grey line in place of a deleted message. A coach's removal says the same to everyone. */
export function deletedLine(by: DeletedBy, mine: boolean): string {
  if (by === 'coach') return 'Message removed';
  return mine ? 'You deleted this message' : 'This message was deleted';
}

/** No reactions on a deleted or removed line, and none (not even taking one off) in an archived group. */
export function canReactToMessage(m: { deleted: boolean; archived: boolean }): boolean {
  return !m.deleted && !m.archived;
}

export type MenuItem = 'copy' | 'edit' | 'delete' | 'remove';

/**
 * The actions under a message, for the coach's website: own words get Copy, Edit (while `editable`) and Delete; a
 * client's get Copy and Remove. Copy needs words; a deleted line has no menu. There is no Report for the coach.
 * `canRemove: false` is a private chat: only the sender can take a message away there. `deletable: false` (past the 2
 * days, canDeleteMessage) drops Delete.
 */
export function messageMenuItems(m: { mine: boolean; deleted: boolean; archived: boolean; editable: boolean; hasWords: boolean; canRemove?: boolean; deletable?: boolean }): MenuItem[] {
  if (m.deleted) return [];
  const out: MenuItem[] = [];
  if (m.hasWords) out.push('copy');
  if (m.mine) {
    if (m.editable && m.hasWords && !m.archived) out.push('edit');
    if (m.deletable !== false) out.push('delete');
  } else if (m.canRemove !== false) {
    out.push('remove');
  }
  return out;
}

export type PhoneMenuItem = 'reply' | 'copy' | 'edit' | 'delete' | 'remove' | 'report' | 'block';

/**
 * What press and hold offers on the phone (pictures hold-1, private-1, rare-1): the six reactions, unless the chat is
 * archived, and the actions. Reply comes first (not in an archived group). Own words get Copy, Edit (while `editable`) and Delete; someone else's get Copy, then
 * Report and Block where the chat has them (a group; never the private chat, never blocking a coach). Copy and Edit
 * need words; `deletable: false` (past the 2 days, canDeleteMessage) drops Delete. Null: nothing to hold (a deleted line, or a message still on its way or not sent).
 */
export function phoneMessageMenu(m: {
  mine: boolean;
  deleted: boolean;
  pending: boolean;
  archived: boolean;
  editable: boolean;
  deletable?: boolean;
  hasWords: boolean;
  canReport: boolean;
  canBlock: boolean;
  /** A group admin takes down someone else's (non-coach) message: "Remove message", after Copy. */
  canRemove?: boolean;
}): { reactions: boolean; items: PhoneMenuItem[] } | null {
  if (m.deleted || m.pending) return null;
  // An archived group takes no new messages, so nothing there can be answered.
  const items: PhoneMenuItem[] = m.archived ? [] : ['reply'];
  if (m.hasWords) items.push('copy');
  if (m.mine) {
    if (m.editable && m.hasWords && !m.archived) items.push('edit');
    if (m.deletable !== false) items.push('delete');
  } else {
    if (m.canRemove === true && !m.archived) items.push('remove');
    if (m.canReport) items.push('report');
    if (m.canBlock) items.push('block');
  }
  const reactions = canReactToMessage({ deleted: false, archived: m.archived });
  return reactions || items.length > 0 ? { reactions, items } : null;
}

/** The question box before deleting your own message. */
export const DELETE_ASK_TITLE = 'Delete this message?';
export const DELETE_ASK_BUTTON = 'Delete message';
export function deleteAskLine(chat: 'group' | 'private'): string {
  return chat === 'group' ? 'It will be deleted for everyone in the group.' : 'It will be deleted for you and your coach.';
}

/** The message went while its words were being edited: what was typed stays in the write box as a new message. */
export function editGoneLine(by: DeletedBy): string {
  return `${by === 'coach' ? 'Your coach removed this message.' : 'You deleted this message.'} Your words are still here as a new message.`;
}

export type ReactedPerson = { userId: string; name: string; initials: string; note: string | null; emoji: string; reaction: ReactionKey; mine: boolean };

/**
 * The "who reacted" list (picture react-1): me first, as "You", then the others in the fixed reaction order, earliest
 * first. A coach has "Coach" under the name; my own row says how to take the reaction off, unless that is not
 * possible (an archived group).
 */
export function whoReactedList(
  rows: readonly MessageReactionRow[],
  viewerId: string,
  who: { nameOf: (userId: string) => string; isCoach: (userId: string) => boolean; canTakeOff: boolean },
): { title: string; people: ReactedPerson[] } {
  const order = new Map<string, number>(REACTIONS.map((r, i) => [r.key, i]));
  const shown = rows.flatMap((r) => (r.reaction === null ? [] : [{ ...r, reaction: r.reaction }]));
  shown.sort(
    (a, b) =>
      Number(b.userId === viewerId) - Number(a.userId === viewerId) ||
      order.get(a.reaction)! - order.get(b.reaction)! ||
      Date.parse(a.updatedAt) - Date.parse(b.updatedAt),
  );
  const people = shown.map((r): ReactedPerson => {
    const mine = r.userId === viewerId;
    const name = who.nameOf(r.userId);
    return {
      userId: r.userId,
      name: mine ? 'You' : name,
      initials: reactorInitials(name),
      note: mine ? (who.canTakeOff ? 'Tap to take it off' : null) : who.isCoach(r.userId) ? 'Coach' : null,
      emoji: REACTIONS[order.get(r.reaction)!]!.emoji,
      reaction: r.reaction,
      mine,
    };
  });
  return { title: `${people.length} ${people.length === 1 ? 'reaction' : 'reactions'}`, people };
}

export const PHOTO_PREVIEW_LINE = '📷 Photo';

/** One line for a chat list: the words, "📷 Photo" for photos alone, or what happened to a deleted message. */
export function listPreviewLine(m: { body: string; imagePaths: readonly string[]; mine: boolean; deleted: DeletedBy | null }): string {
  if (m.deleted) return deletedLine(m.deleted, m.mine);
  const text = m.body.replace(/\s+/g, ' ').trim();
  if (text) return text;
  return m.imagePaths.length > 0 ? PHOTO_PREVIEW_LINE : '';
}

export type ReactionPillModel = {
  emojis: string[];
  total: number;
  /** The number shown: only from two people up (a single reaction shows none). */
  countLabel: string | null;
  mine: boolean;
  /** For screen readers. */
  label: string;
};

/** The one pill under a message: each used emoji once and the number of people. Null with no reactions. */
export function reactionPill(summary: readonly ReactionSummary[]): ReactionPillModel | null {
  if (summary.length === 0) return null;
  const total = summary.reduce((n, s) => n + s.count, 0);
  const parts = summary.map((s) => `${s.count} ${s.label}`).join(', ');
  return {
    emojis: summary.map((s) => s.emoji),
    total,
    countLabel: total >= 2 ? String(total) : null,
    mine: summary.some((s) => s.mine),
    label: `${total} ${total === 1 ? 'reaction' : 'reactions'}: ${parts}. Show who reacted`,
  };
}

export type ReactionPillFace = {
  /** The three most used emojis at most (ties in the fixed order). */
  emojis: string[];
  /** The number of people from two up, "99+" over 99; null for a single reaction. */
  countLabel: string | null;
  mine: boolean;
  /** For screen readers: every reaction, with no action offered (the pill is only shown). */
  label: string;
};

/** The pill as the phone pictures draw it (react-1): three emojis at most and "99+" over 99. Null with no reactions. */
export function reactionPillFace(summary: readonly ReactionSummary[]): ReactionPillFace | null {
  const model = reactionPill(summary);
  if (!model) return null;
  // Array.sort is stable, so equal counts keep the fixed order.
  const top = [...summary].sort((a, b) => b.count - a.count).slice(0, 3);
  const parts = summary.map((s) => `${s.count} ${s.label}`).join(', ');
  return {
    emojis: top.map((s) => s.emoji),
    countLabel: model.total > 99 ? '99+' : model.countLabel,
    mine: model.mine,
    label: `${model.total} ${model.total === 1 ? 'reaction' : 'reactions'}: ${parts}${model.mine ? '. One is yours' : ''}`,
  };
}

/** One or two capital letters for a small avatar. */
export function reactorInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const letters = words.length === 1 ? [words[0]!] : [words[0]!, words[words.length - 1]!];
  return letters.map((w) => [...w][0]!.toUpperCase()).join('');
}

export type EditSaveState = 'ok' | 'empty' | 'unchanged' | 'saving' | 'over';

/** Save is off while the words are empty or unchanged, while a save is on its way, and once the 15 minutes are over. */
export function editSaveState(s: { original: string; draft: string; saving: boolean; leftMs: number }): EditSaveState {
  if (s.leftMs <= 0) return 'over';
  if (s.saving) return 'saving';
  const draft = s.draft.trim();
  if (draft === '') return 'empty';
  if (draft === s.original.trim()) return 'unchanged';
  return 'ok';
}

/**
 * Rule H: the message being edited went while its words were in the box. They stay, as a new message, with what was
 * being written before the edit after them. Every word of both is kept: together they may be longer than a message
 * may be (bodyTooLong), and the composer then keeps Send off and says so until the person has shortened them.
 */
export function keptAsNewMessage(typed: string, earlier: string): string {
  return [typed, earlier].filter((t) => t.trim() !== '').join('\n');
}

/** The words in the message box are longer than a message may be. Counted as the box itself limits typing. */
export function bodyTooLong(body: string): boolean {
  return body.length > MESSAGE_BODY_MAX;
}

type Versioned = { id: string; createdAt: string; editedAt?: string | null | undefined; deletedAt?: string | null | undefined };

const when = (iso: string | null | undefined) => (iso ? Date.parse(iso) : 0);

/** The copy held is newer than the one that just arrived (a slow page load must not undo a fresh edit or delete). */
function heldIsNewer(held: Versioned, incoming: Versioned): boolean {
  if (held.deletedAt) return !incoming.deletedAt || when(held.deletedAt) > when(incoming.deletedAt);
  if (incoming.deletedAt) return false;
  return when(held.editedAt) > when(incoming.editedAt);
}

/** Messages merged by id, oldest first; a held copy that is newer (by edited_at / deleted_at) is not overwritten. */
export function mergeFresh<T extends Versioned>(existing: T[], incoming: T[]): T[] {
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) {
    const held = byId.get(m.id);
    if (held && heldIsNewer(held, m)) continue;
    byId.set(m.id, m);
  }
  return [...byId.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export type ReportCardParts = {
  /** The reported words, or null when there are none (cleared 90 days after the report closed, or photos only). */
  words: string | null;
  photos: number;
  /** The reporter's note, or null when empty (also cleared after 90 days). */
  note: string | null;
  /** The sender deleted the message after it was reported. */
  senderDeleted: boolean;
  /** A coach removed it (not drawn on the report card yet). */
  coachRemoved: boolean;
  /** The report still holds words (false once cleared, and for a photo-only message): only then does the card say they stay. */
  wordsStay: boolean;
};

/** What the coach's report card shows. Anything empty is left out; no text is invented. */
export function reportCardParts(r: {
  body: string | null;
  imageCount: number;
  note: string | null;
  /** The message as stored now, or null when the row is gone. */
  message: { deletedAt: string | null; deletedBy: string | null; senderId: string } | null;
}): ReportCardParts {
  const deleted = r.message?.deletedAt != null;
  const bySender = deleted && r.message?.deletedBy === r.message?.senderId;
  return {
    words: r.body && r.body.trim() !== '' ? r.body : null,
    photos: r.imageCount,
    note: r.note && r.note.trim() !== '' ? r.note : null,
    senderDeleted: deleted && bySender,
    coachRemoved: deleted && !bySender,
    wordsStay: r.body != null && r.body.trim() !== '',
  };
}
