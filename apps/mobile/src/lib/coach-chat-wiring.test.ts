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
    expect(api).toContain("export const MESSAGE_COLUMNS = 'id, sender_id, body, image_paths, client_msg_id, created_at, edited_at, deleted_at, reply_to_id';");
    // Four reads of the chat, and the one message read back after my own edit or delete (chat actions PR 9).
    expect(api.match(/\.select\(MESSAGE_COLUMNS\)/g)?.length).toBe(5);
    expect(api).toContain("loadReactionRows('message_reactions', messageIds)");
  });

  it('the provider holds its messages in useCoachThread: a fresh read replaces them, nothing merges by id', () => {
    expect(hook).not.toContain('mergeById');
    expect(hook).not.toContain('setMessages');
    expect(hook).toContain('const { messages, offPage, quoteChanges, hasMore, hasNewer, awayFromLatest, myReadAt, theirReadAt, live, heardRead, readAgain, loadEarlier: readEarlier, jumpTo: readAround, leaveAway, loadNewer: readNewer } = useCoachThread(me);');
    // The read marks come with the thread (one read, shown together): the provider never reads or sets them itself.
    expect(hook).not.toContain('loadReads');
    expect(hook).not.toMatch(/setMyReadAt|setTheirReadAt/);
    expect(hook.match(/live\(toMessage\(row/g)?.length).toBe(2);
  });

  it('the thread read and "Show earlier" both ask for the reactions of what they returned', () => {
    expect(hook).toContain('useCoachReactions(conversationId, viewing, messages)');
    expect(hook).toContain('syncReactions(await readAgain(id));');
    expect(hook).toContain('if (ids.length > 0) syncReactions(ids);');
  });

  it('a channel join is never skipped: it reads now, or one catch-up follows the read that is running', () => {
    expect(hook).not.toContain('createRecentGuard');
    expect(hook).toContain('if (catchUp.joined() && gate.allow({ afterFailureOnly: true })) void refetch(conversationId);');
    expect(hook.match(/catchUp\.started\(\);/g)?.length).toBe(1);
    expect(hook.match(/if \(catchUp\.ended\(\)\) void refetch\(id\);/g)?.length).toBe(2);
  });

  it('"Seen" is never on a message I deleted: it sits on my last seen message that is still there', () => {
    expect(hook).toContain('seenId: seenCoachMessageId(messages, me, theirReadAt)');
    expect(hook).not.toContain('seenMessageId(');
  });

  it('the unread badge counts from the messages that carry deletedAt', () => {
    expect(hook).toContain('unread: unreadCount(messages, me, myReadAt)');
  });

  it('the screen draws the pill, signs no photo of a deleted message, and closes its open photo', () => {
    expect(screen).toContain('pill={stored && chat.me ? reactionPillFace(messageReactionSummary(reactions[stored.id] ?? [], chat.me)) : null}');
    expect(screen).toContain('const reactions = chat?.reactions ?? NO_REACTIONS;');
    expect(screen).toContain("if (!('state' in i) && !i.removed) for (const p of i.imagePaths)");
    expect(screen).toContain('photoStillShown(sent, openPhoto.messageId)');
    expect(screen).toContain('<Modal visible={photoShown}');
  });

  it('the chats list words a deleted last message from my side', () => {
    expect(list).toContain('unreadCoach, chatMe)');
  });
});
