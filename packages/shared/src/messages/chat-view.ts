// What a chat thread offers and says around reactions, edit and delete (plan ~/sovafit-ops/plans/chat-actions.md §6,
// pictures desk/ rules A to K). Pure rules: the server's answer always wins over these checks.
import type { ReactionSummary } from '../community/reactions';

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
 * `canRemove: false` is a private chat: only the sender can take a message away there.
 */
export function messageMenuItems(m: { mine: boolean; deleted: boolean; archived: boolean; editable: boolean; hasWords: boolean; canRemove?: boolean }): MenuItem[] {
  if (m.deleted) return [];
  const out: MenuItem[] = [];
  if (m.hasWords) out.push('copy');
  if (m.mine) {
    if (m.editable && m.hasWords && !m.archived) out.push('edit');
    out.push('delete');
  } else if (m.canRemove !== false) {
    out.push('remove');
  }
  return out;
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
