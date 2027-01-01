import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { errorMessage } from '@caltracker/shared';

// Source-text checks for the press-and-hold menu (chat actions PR 9): both chats wire the same pieces, a message
// still being sent has no menu, and the build needs nothing native that build 21 does not already have.
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const group = read('app/(app)/messages/group/[groupId].tsx');
const coach = read('app/(app)/coach/chat.tsx');
const composer = read('components/messages/composer.tsx');
const holdList = read('components/messages/hold-list.tsx');
const actions = read('lib/chat-actions.ts');

describe('press and hold: both chats', () => {
  it('both chats hide Delete after the 2 days, from the shared rule', () => {
    for (const screen of [group, coach]) {
      expect(screen).toContain('deletable: canDeleteMessage({ senderId: m.senderId, viewerId: me, createdAt: m.createdAt, deletedAt: m.deletedAt ?? null }, new Date().toISOString()),');
    }
  });
  it('each screen hands its own data actions to the one menu hook', () => {
    expect(group).toContain('useMessageActions({ me, messages, reactions, react: thread.reactTo, edit: thread.editOwn, remove: removeOrDelete, reread: thread.refresh, say })');
    // Mine is deleted; an admin's removal of someone else's goes through remove_group_message.
    expect(group).toContain('await removeGroupMessage(id);');
    expect(group).toContain('await thread.deleteOwn(id);');
    expect(coach).toMatch(/useMessageActions\(\{\s+me,\s+messages: sent,\s+reactions,\s+react: chat\?\.reactTo \?\? never,\s+edit: chat\?\.editOwn \?\? never,\s+remove: chat\?\.deleteOwn \?\? never,\s+reread: chat\?\.reload \?\? nothing,\s+say,\s+\}\)/);
  });

  it.each([['group', group], ['private', coach]])('%s: only a stored message with something to offer can be held (rule G: none while sending)', (_n, screen) => {
    expect(screen).toContain("const stored = 'id' in r.item ? (byId.get(r.item.id) ?? null) : null;");
    expect(screen).toContain('pending: false,');
    expect(screen).toContain('onLongPress={stored && menu ? () => actions.hold(stored.id) : undefined}');
    expect(screen).toContain('if (!stored || !menu || r.key !== heldKey) return bubble;');
  });

  it.each([['group', group], ['private', coach]])('%s: the held row has the reactions, the cut-off bubble and the actions; the rest of the screen dims', (_n, screen) => {
    expect(screen).toContain('heldMaxHeight={r.key === heldKey ? hold.heldMaxHeight : undefined}');
    expect(screen).toContain('tray={menu.reactions ? <ReactionTray mine={myReaction} onPick={(key) => actions.pickReaction(stored.id, key)} /> : null}');
    expect(screen).toContain('menu={<ActionMenu actions={heldActions(stored, menu.items)} />}');
    expect(screen).toContain('{...hold.list}');
    expect(screen).toContain('<View {...hold.frame}>');
    expect(screen.match(/\{heldKey \? <HoldScrim edge="(top|part|bottom)" onClose=\{actions\.close\} \/> : null\}/g)).toHaveLength(3);
    // "Show earlier messages" is not a list row: it is switched off, so a tap on it closes the menu too.
    expect(screen).toMatch(/<Pressable accessibilityRole="button" disabled=\{heldKey !== null\} accessibilityElementsHidden=\{heldKey !== null\} onPress=\{\(\) => void (thread|chat)\.loadEarlier\(\)/);
  });

  it.each([['group', group], ['private', coach]])('%s: Copy puts the words on the clipboard and closes; the pill opens who reacted; the edited message is outlined', (_n, screen) => {
    expect(screen).toMatch(/copy: \(\) => \{\s+actions\.close\(\);\s+void Clipboard\.setStringAsync\(m\.body\)\.catch\(\(\) => undefined\);\s+\}/);
    expect(screen).toContain('edit: () => actions.startEdit(m),');
    expect(screen).toContain('delete: () => actions.askDelete(m.id),');
    expect(screen).toContain('onOpenReactions={stored ? () => actions.openWho(stored.id) : undefined}');
    expect(screen).toContain('lit={stored !== null && actions.editing?.id === stored.id}');
    expect(screen).toContain('<WhoReactedSheet list={who} onTakeOff={actions.takeOff} onClose={actions.closeWho} />');
    expect(screen).toContain('edit={actions.editing ? { ...actions.editing, onSave: actions.saveEdit, onCancel: actions.cancelEdit } : null}');
    expect(screen).toContain('notice={actions.notice}');
    expect(screen).toContain('actions.clearNotice();');
  });

  it('the group: an archived group offers no reactions and no Edit; Report and Block follow who may be acted on', () => {
    expect(group).toContain('archived,');
    expect(group).toContain('canReport: can.report,');
    expect(group).toContain('canBlock: can.block && workspace !== null,');
    expect(group).toContain('canTakeOff: !archived,');
    expect(group).toContain("deleteAskLine('group')");
    expect(group).toContain('canRemove: canRemoveOthers(members, m.senderId, me),');
    // An edit open when the group is archived ends: the write box is gone.
    expect(group).toMatch(/if \(archived\) cancelEdit\(\);/);
  });

  it('the private chat: the coach\'s messages have the reactions and Copy, never Report or Block', () => {
    expect(coach).toContain('canReport: false,');
    expect(coach).toContain('canBlock: false,');
    expect(coach).toContain('archived: false,');
    expect(coach).toContain('from="your coach"');
    expect(coach).toContain("<DeleteAsk line={actions.asking ? deleteAskLine('private') : null} busy={actions.deleting} onDelete={actions.confirmDelete} onClose={actions.cancelDelete} />");
  });

  it('no signal during an action: today\'s no-connection banner shows, and its tap reads the chat again (rule J: nothing is sent again)', () => {
    expect(group).toContain("const offline = thread.status === 'offline' || actions.offline;");
    expect(group).toMatch(/onPress=\{\(\) => \{\s+actions\.clearOffline\(\);\s+thread\.refresh\(\);\s+\}\}/);
    expect(coach).toContain("{chat.status === 'offline' || actions.offline ? (");
    expect(coach).toMatch(/onPress=\{\(\) => \{\s+actions\.clearOffline\(\);\s+chat\.reload\(\);\s+\}\}/);
  });
});

describe('the list while a message is held', () => {
  it('the held cell is lifted, the others can\'t be touched or read out, and a tap beside the menu closes it', () => {
    expect(holdList).toContain("style={[style, item.key === held ? styles.heldCell : null]}");
    expect(holdList).toContain("pointerEvents={other ? 'none' : 'auto'}");
    expect(holdList).toContain('accessibilityElementsHidden={other}');
    expect(holdList).toContain('onStartShouldSetResponder: () => open,');
    expect(holdList).toContain('onResponderRelease: onClose,');
    expect(holdList).toContain('scrollEnabled: !open,');
  });

  it('opening it puts the keyboard away, and Android\'s back button closes it', () => {
    expect(holdList).toContain('Keyboard.dismiss();');
    expect(holdList).toMatch(/BackHandler\.addEventListener\('hardwareBackPress', \(\) => \{\s+onClose\(\);\s+return true;\s+\}\)/);
    expect(holdList).toContain('return () => back.remove();');
  });
});

describe('the write box while editing (picture edit-1, rare-1)', () => {
  it('Save follows the shared rule; the time running out or the server saying so turns it off with the red line', () => {
    expect(composer).toContain('editSaveState({ original: edit.original, draft: body, saving: edit.saving, leftMs: over ? 0 : 1 })');
    expect(composer).toContain("saveState === 'over' ? 'message_edit_too_late' : edit.failed");
    expect(composer).toContain('setTimeout(() => setOver(true), Math.max(0, endsAt - Date.now()))');
  });

  it('no camera while editing, Save in place of Send, and the keyboard comes up', () => {
    expect(composer).toContain('testID="edit-save"');
    expect(composer).toContain('testID="edit-cancel"');
    expect(composer).toContain('if (editId !== null) input.current?.focus();');
  });

  it('removed while editing: the typed words stay as a new message, with the earlier draft after them (rule H)', () => {
    expect(composer).toContain('setBody(notice ? keptAsNewMessage(body, before) : before);');
  });

  // Review of PR 9 (26 Dec): the kept words may be longer than a message may be. None are cut: Send stays off and the
  // "Messages can be up to 4,000 characters." line shows until the person has shortened them.
  it('words longer than a message may be: all kept, Send off, and a line says why', () => {
    expect(composer).toContain('const tooLong = bodyTooLong(body);');
    expect(composer).toContain("const canSend = !busy && !tooLong && (body.trim() !== '' || photos.length > 0);");
    expect(composer).toContain('{!edit && tooLong ? <ErrorText code="message_too_long" /> : null}');
    // Typing stops at the longest message as before; the limit is lifted only while the box is already over it, so
    // the box itself never cuts the kept words (Android applies the limit to words put in the box too).
    expect(composer).toContain('maxLength={tooLong ? undefined : MESSAGE_BODY_MAX}');
  });

  it('the line uses the words the app already has for a message that is too long', () => {
    expect(errorMessage('message_too_long')).toBe('Messages can be up to 4,000 characters.');
  });

  it('the box cannot be typed in while a save is on its way (words typed then would vanish)', () => {
    expect(composer).toContain('editable={!edit?.saving}');
  });

  it('the new message\'s photos are only hidden during an edit, never moved, so one still being shrunk is not lost', () => {
    expect(composer).toContain('{!edit && photos.length > 0 ? (');
    expect(composer).not.toContain('setPhotos([]);\n    } else');
    expect(composer).not.toContain('before.photos');
    // The only places the photos change: a picked photo, a removed one, and a sent message.
    expect(composer.match(/setPhotos\(/g)).toHaveLength(3);
  });
});

describe('the menu moves in and out', () => {
  const list = () => holdList;

  it.each([['group', group], ['private', coach]])('%s: the row stays drawn held while the menu closes', (_n, screen) => {
    expect(screen).toContain('const hold = useHoldList<ChatRow>(wantedKey, ');
    expect(screen).toContain('const heldKey = hold.shownKey;');
    expect(screen).toContain('first={runs.get(r.key)?.first ?? true}');
  });

  it('the list runs one native animation, and touches come back as soon as the menu is closed', () => {
    expect(list()).toContain('useNativeDriver: true');
    expect(list()).toContain('const other = keys.held !== null && item.key !== keys.held;');
    expect(list()).toContain('if (finished && !open) setLast(null);');
  });

  it('Reduce Motion is respected', () => {
    expect(read('components/messages/hold-motion.tsx')).toContain('const reduceMotion = useReduceMotion();');
  });
});

describe('nothing native is added', () => {
  it('Copy and the tap feedback use packages build 21 already has', () => {
    const pkg = JSON.parse(read('../package.json')) as { dependencies: Record<string, string> };
    expect(pkg.dependencies['expo-clipboard']).toBeDefined();
    expect(pkg.dependencies['expo-haptics']).toBeDefined();
    expect(pkg.dependencies['react-native-svg']).toBeDefined();
    expect(pkg.dependencies['expo-linear-gradient']).toBeUndefined();
  });

  it('the private delete names the database function of chat actions PR 6, which is not built yet', () => {
    expect(actions).toContain("const PRIVATE_DELETE = 'delete_own_message' as 'delete_own_group_message';");
  });
});
