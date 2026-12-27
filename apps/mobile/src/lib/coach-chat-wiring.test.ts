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

  it('the provider holds its messages in useCoachThread: a fresh read replaces them, nothing merges by id', () => {
    expect(hook).not.toContain('mergeById');
    expect(hook).not.toContain('setMessages');
    expect(hook).toContain('const { messages, hasMore, myReadAt, theirReadAt, live, heardRead, readAgain, loadEarlier: readEarlier } = useCoachThread(me);');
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

  it('a channel join is never skipped: it reads now, one catch-up follows the read that is running, or it is read when the wait after a failed read ends', () => {
    expect(hook).not.toContain('createRecentGuard');
    // The three cases live in createFollowUpReads (shared-read.test.ts), over this screen's own gate and catch-up.
    expect(hook).toContain('const followUp = useRef(createFollowUpReads({ catchUp, gate })).current;');
    expect(hook).toContain('followUp.joined(() => void refetch(conversationId));');
    // Every read that starts stands in for a remembered join and for the delayed retry after a slow server, so the
    // two never both read about 2 s after one failure.
    expect(hook).toMatch(/catchUp\.started\(\);\n {4}gate\.started\(\);\n( {4}\/\/.*\n)* {4}followUp\.started\(\);/);
    expect(hook).toContain('if (slow) followUp.failedSlow(() => void refetch(id), backoffDelay(0));');
    expect(hook).toContain('followUp.succeeded();');
    expect(hook).not.toContain('busyTimer');
    // Leaving the chat forgets both (the provider going, and the channel).
    expect(hook.match(/followUp\.clear\(\)/g)?.length).toBe(2);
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
    expect(screen).toContain('pill={\'id\' in r.item && chat.me ? reactionPillFace(messageReactionSummary(chat.reactions[r.item.id] ?? [], chat.me)) : null}');
    expect(screen).toContain("if (!('state' in i) && !i.removed) for (const p of i.imagePaths)");
    expect(screen).toContain('photoStillShown(sent, openPhoto.messageId)');
    expect(screen).toContain('<Modal visible={photoShown}');
  });

  it('the chats list words a deleted last message from my side', () => {
    expect(list).toContain('unreadCoach, chatMe)');
  });
});
