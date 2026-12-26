import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Source-text checks: the private chat reads the new columns, merges without undoing a newer edit or delete, and the
// screen draws the pill and closes a deleted message's photo (chat actions, display only).
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const api = read('lib/messages-api.ts');
const hook = read('lib/use-messages.tsx');
const screen = read('app/(app)/coach/chat.tsx');
const list = read('app/(app)/messages/index.tsx');

describe('private chat display: wiring', () => {
  it('every read of a message names edited_at and deleted_at', () => {
    expect(api).toContain("export const MESSAGE_COLUMNS = 'id, sender_id, body, image_paths, client_msg_id, created_at, edited_at, deleted_at';");
    expect(api.match(/\.select\(MESSAGE_COLUMNS\)/g)?.length).toBe(4);
    expect(api).toContain("loadReactionRows('message_reactions', messageIds)");
  });

  it('messages are merged with mergeFresh everywhere (never mergeById, which lets a slow read undo an edit or delete)', () => {
    expect(hook).not.toContain('mergeById');
    expect(hook.match(/mergeFresh\(prev, /g)?.length).toBe(2);
  });

  it('the thread read and "Show earlier" both ask for the reactions of what they returned', () => {
    expect(hook).toContain('useCoachReactions(conversationId, viewing, messages)');
    expect(hook.match(/syncReactions\(rows\.map\(\(r\) => r\.id\)\);/g)?.length).toBe(2);
  });

  it('the unread badge counts from the messages that carry deletedAt', () => {
    expect(hook).toContain('unread: unreadCount(messages, me, myReadAt)');
  });

  it('the screen draws the pill, signs no photo of a deleted message, and closes its open photo', () => {
    expect(screen).toContain('pill={\'id\' in r.item && chat.me ? reactionPillFace(messageReactionSummary(chat.reactions[r.item.id] ?? [], chat.me)) : null}');
    expect(screen).toContain("if (!('state' in i) && !i.removed) for (const p of i.imagePaths)");
    expect(screen).toContain('photoStillShown(sent, openPhoto.messageId)');
    expect(screen).toContain('<Modal visible={photoShown}');
  });

  it('the chats list words a deleted last message from my side', () => {
    expect(list).toContain('unreadCoach, chatMe)');
  });
});
