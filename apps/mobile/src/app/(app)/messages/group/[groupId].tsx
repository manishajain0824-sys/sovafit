import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { groupJumpKey, takeJump } from '@/lib/pending-jump';
import { ActivityIndicator, Alert, FlatList, Platform, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  GROUP_MAX_PHOTOS,
  groupMemberLine, groupSenderLabel,
  canDeleteMessage,
  canEditMessage,
  deleteAskLine,
  mergeOutbox,
  messageReactionSummary,
  phoneMessageMenu,
  reactionPillFace,
  thumbPathOf,
  whoReactedList,
  type OutboxItem,
  type PhoneMenuItem,
} from '@caltracker/shared';
import { ChoiceSheet, PhotoViewer, type Choice } from '@/components/community/sheets';
import { Bubble } from '@/components/messages/bubble';
import { DeleteAsk, WhoReactedSheet } from '@/components/messages/chat-action-sheets';
import { ChatBackdrop, ChatFooter, ChatHeader, ChatTitle, DayPill, useChatRoundStyle, useTitlePill } from '@/components/messages/chat-look';
import { Composer } from '@/components/messages/composer';
import { useHoldList } from '@/components/messages/hold-list';
import { SwipeToReply } from '@/components/messages/swipe-to-reply';
import { ActionMenu, HeldMessage, HoldScrim, ReactionTray, type HoldAction } from '@/components/messages/hold-menu';
import { GroupIcon } from '@/components/messages/group-icon';
import { useSignedUrls } from '@/components/messages/use-signed-urls';
import { BackButton } from '@/components/ui/nav-buttons';
import { KeyboardAvoid } from '@/components/ui/keyboard-avoid';
import { isLargeText } from '@/lib/chat-format';
import { chatRuns } from '@/lib/chat-runs';
import { buildChatRows, type ChatRow } from '@/lib/coach-tab';
import { block } from '@/lib/community-api';
import { compressProgressPhoto } from '@/lib/compress-photo';
import { canActOn, canRemoveOthers, photoStillShown, senderName, senderPicturePath, type GroupMessage } from '@/lib/group-logic';
import { avatarThumb } from '@/lib/community-media';
import { useCommunity } from '@/lib/use-community';
import { useSignedUrls as useAvatarUrls } from '@/components/community/parts';
import { removeGroupMessage } from '@/lib/group-icon';
import { reportGroupMessage, signGroupPhotos } from '@/lib/groups-api';
import { photoUri } from '@/lib/outbox-files';
import { useSession } from '@/lib/session';
import { useGroupThread } from '@/lib/use-group-thread';
import { useGroups } from '@/lib/use-groups';
import { useChatReplies } from '@/lib/use-chat-replies';
import { useMessageActions } from '@/lib/use-message-actions';
import { withPressed } from '@/theme/pressed';
import { palette, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** Renew before the 10 minute links run out. */
const RESIGN_AFTER_MS = 8 * 60 * 1000;

/** The message being reported: the list of reasons is open. */
type Sheet = { messageId: string };

const ACTION_LABELS: Record<Exclude<PhoneMenuItem, 'block'>, string> = { copy: 'Copy', edit: 'Edit', delete: 'Delete message', remove: 'Remove message', report: 'Report', reply: 'Reply' };
const say = (message: string) => Alert.alert(message);

/**
 * One group chat. Live messages while open. Press and hold a message for the reactions and its
 * actions: Copy, Edit and Delete on my own, Copy, Report and Block on someone else's (chat actions PR 9).
 */
export default function GroupThread() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { text } = useTheme();
  const router = useRouter();
  const { workspace } = useSession();
  const groups = useGroups();
  const thread = useGroupThread(groupId);
  const { info, messages, reactions, lostPhotos } = thread;
  const [openPhoto, setOpenPhoto] = useState<{ url: string; messageId: string } | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const timeZone = useMemo(zone, []);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);
  const large = isLargeText(useWindowDimensions().fontScale);
  const titlePill = useTitlePill(large);
  const round = useChatRoundStyle();
  const me = groups?.me ?? '';
  const members = info?.members ?? [];
  const { blocked } = useCommunity();

  const entries = useMemo(() => (groups?.entries ?? []).filter((e) => e.conversationId === groupId), [groups?.entries, groupId]);
  const rows = useMemo(() => {
    const outbox: OutboxItem[] = entries.map((e) => ({
      clientMsgId: e.clientMsgId,
      body: e.body,
      imagePaths: e.photos.map((p) => photoUri(p.thumbUri)),
      createdAt: e.createdAt,
      state: e.state,
      ...(e.replyToId ? { replyToId: e.replyToId } : null),
    }));
    return buildChatRows({ items: mergeOutbox(messages, outbox), comments: [], hasMore: thread.hasMore, now: new Date().toISOString(), timeZone });
  }, [entries, messages, thread.hasMore, timeZone]);

  const runs = useMemo(() => chatRuns(rows, me), [rows, me]);

  const paths = useMemo(() => {
    const out = new Set<string>();
    for (const m of messages) if (!m.removed) for (const p of m.imagePaths) out.add(p).add(thumbPathOf(p));
    return [...out];
  }, [messages]);

  // A photo open full screen closes when its message is deleted, removed, or gone with a blocked sender.
  const photoShown = openPhoto !== null && photoStillShown(messages, openPhoto.messageId);
  useEffect(() => {
    if (openPhoto && !photoShown) setOpenPhoto(null);
  }, [openPhoto, photoShown]);

  function failedAlert(e: unknown) {
    Alert.alert(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
  }

  function choices(s: Sheet): Choice[] {
    return REPORT_REASONS.map((reason) => ({
      label: REPORT_REASON_LABELS[reason],
      testID: `report-reason-${reason}`,
      onPress: () => {
        setSheet(null);
        reportGroupMessage(s.messageId, reason)
          .then(() => Alert.alert('Report sent', 'Your coach will check it.'))
          .catch(failedAlert);
      },
    }));
  }

  function askBlock(senderId: string) {
    if (!workspace) return;
    const name = senderName(members, senderId);
    Alert.alert(`Block ${name}?`, 'You won’t see their messages, posts or comments. You can unblock them in Community.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () =>
          void block(workspace.workspaceId, senderId)
            .then(() => {
              thread.dropMessagesOf(senderId);
              thread.dropReactionsOf(senderId);
              thread.refresh();
            })
            .catch(failedAlert),
      },
    ]);
  }

  const archived = info?.archived ?? false;
  /** My own message is deleted; an admin removes someone else's (it then reads "Message removed", as for a coach). */
  const removeOrDelete = async (id: string) => {
    const m = messages.find((x) => x.id === id);
    if (m && m.senderId !== me) {
      await removeGroupMessage(id);
      await thread.markRemoved(id);
      return;
    }
    await thread.deleteOwn(id);
  };
  const actions = useMessageActions({ me, messages, reactions, react: thread.reactTo, edit: thread.editOwn, remove: removeOrDelete, reread: thread.refresh, say });
  // An archived group has no write box: an edit open when it was archived ends.
  const { cancelEdit } = actions;
  useEffect(() => {
    if (archived) cancelEdit();
  }, [archived, cancelEdit]);

  /** What press and hold offers for a message, or null for nothing (then the message has no menu). */
  function menuOf(m: GroupMessage) {
    const mine = m.senderId === me;
    const can = canActOn(members, m.senderId, me);
    return phoneMessageMenu({
      mine,
      deleted: m.removed === true,
      pending: false,
      archived,
      editable: canEditMessage({ senderId: m.senderId, viewerId: me, createdAt: m.createdAt, deletedAt: m.deletedAt ?? null }, new Date().toISOString()),
      deletable: canDeleteMessage({ senderId: m.senderId, viewerId: me, createdAt: m.createdAt, deletedAt: m.deletedAt ?? null }, new Date().toISOString()),
      hasWords: m.body.trim() !== '',
      canReport: can.report,
      canBlock: can.block && workspace !== null,
      canRemove: canRemoveOthers(members, m.senderId, me),
    });
  }

  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const held = actions.held ? (byId.get(actions.held.id) ?? null) : null;
  const heldMenu = held ? menuOf(held) : null;
  // A row's key is its message's client id (buildChatRows).
  const wantedKey = held && heldMenu ? held.clientMsgId : null;
  const hold = useHoldList<ChatRow>(wantedKey, actions.close, { actions: heldMenu?.items.length ?? 0, tray: heldMenu?.reactions ?? false }, { top: headerHeight, bottom: footerHeight });
  // Also while the menu closes, so it can animate out.
  const heldKey = hold.shownKey;

  const replies = useChatReplies<ChatRow>({ kind: 'group_message', messages, rows, listRef: hold.list.ref, hasMore: thread.hasMore, loadEarlier: thread.loadEarlier, rereadOn: thread.offPage, changes: thread.quoteChanges });

  // Back from Search or Media with a message to show: read around it, then scroll to it and outline it.
  const { jumpTo, landed } = thread;
  useFocusEffect(
    useCallback(() => {
      const id = takeJump(groupJumpKey(groupId));
      if (id) void jumpTo(id);
    }, [groupId, jumpTo]),
  );
  const replyJump = replies.jump;
  const handled = useRef(landed);
  useEffect(() => {
    // Once per landing, whatever else changes.
    if (!landed || handled.current === landed) return;
    handled.current = landed;
    if (landed.found) replyJump(landed.id);
    else Alert.alert('This message is no longer in the chat.');
  }, [landed, replyJump]);
  const sign = useCallback((p: string[]) => signGroupPhotos(p, lostPhotos), [lostPhotos]);
  const signed = useMemo(() => [...new Set([...paths, ...replies.paths])], [paths, replies.paths]);
  const urls = useSignedUrls(signed, { sign, resignAfterMs: RESIGN_AFTER_MS });
  const quoteName = (id: string) => bubbleName(id);

  function answer(m: GroupMessage) {
    actions.close();
    actions.cancelEdit();
    replies.reply(m);
  }

  function heldActions(m: GroupMessage, items: readonly PhoneMenuItem[]): HoldAction[] {
    const run: Record<PhoneMenuItem, () => void> = {
      reply: () => answer(m),
      copy: () => {
        actions.close();
        void Clipboard.setStringAsync(m.body).catch(() => undefined);
      },
      edit: () => actions.startEdit(m),
      delete: () => actions.askDelete(m.id),
      remove: () => actions.askDelete(m.id),
      report: () => {
        actions.close();
        setSheet({ messageId: m.id });
      },
      block: () => {
        actions.close();
        askBlock(m.senderId);
      },
    };
    return items.map((item) => ({ item, label: item === 'block' ? `Block ${senderName(members, m.senderId)}` : ACTION_LABELS[item], onPress: run[item] }));
  }

  const who = actions.who
    ? whoReactedList(reactions[actions.who.id] ?? [], me, {
        nameOf: (id) => senderName(members, id),
        isCoach: (id) => members.find((m) => m.userId === id)?.role === 'coach',
        canTakeOff: !archived,
      })
    : null;
  const offline = thread.status === 'offline' || actions.offline;

  const bubbleName = (id: string) => {
    const member = members.find((m) => m.userId === id);
    return groupSenderLabel({ name: member?.name ?? '', role: member?.role ?? 'client' }) || senderName(members, id);
  };
  const count = members.filter((m) => m.role !== 'coach').length;
  const sub = `${count} ${count === 1 ? 'member' : 'members'}`;

  const banner = offline && thread.status !== 'loading' && thread.status !== 'gone' ? (
    <View>
      {/* Also after an action of mine did not get through (rule J): the tap loads the chat again, it does not repeat the action. */}
      <Pressable
        accessibilityRole="button"
        testID="group-offline"
        onPress={() => {
          actions.clearOffline();
          thread.refresh();
        }}
        style={withPressed(styles.banner)}
      >
        <Text style={text('caption')}>Couldn’t reach the server. Tap to try again.</Text>
      </Pressable>
      {heldKey ? <HoldScrim edge="part" onClose={actions.close} /> : null}
    </View>
  ) : null;
  // Sender pictures (drawing 2026-12-30, 5): the Community avatar thumbnails, none at the largest text.
  const picturePaths = useMemo(() => {
    const out = new Set<string>();
    for (const m of members) {
      const p = senderPicturePath(members, m.userId, me, blocked, large);
      if (p) out.add(avatarThumb(p));
    }
    return [...out];
  }, [members, me, blocked, large]);
  const pictures = useAvatarUrls('avatars', picturePaths);
  const pictureOf = (id: string) => {
    const p = senderPicturePath(members, id, me, blocked, large);
    return p ? pictures[avatarThumb(p)] : undefined;
  };
  const askingMessage = actions.asking ? (byId.get(actions.asking) ?? null) : null;
  const askingRemove = askingMessage !== null && askingMessage.senderId !== me;
  const names = groupMemberLine(members, me);
  const subLine = !info ? null : info.archived ? `Archived · ${names}` : names;

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <View style={styles.column}>
        <ChatHeader
          held={heldKey !== null}
          onHeight={setHeaderHeight}
          back={<BackButton testID="group-back" accessibilityLabel="Back" fallback="/messages" style={round} />}
          scrim={heldKey ? <HoldScrim edge="top" onClose={actions.close} /> : null}
          below={banner}
        >
          <Pressable
            testID="group-info"
            accessibilityRole="button"
            accessibilityLabel={info ? `${info.name}, ${sub}` : 'Group chat'}
            accessibilityHint="Search, photos, members and notifications"
            disabled={!info}
            onPress={() => router.push(`/messages/members/${groupId}`)}
            style={titlePill}
          >
            <GroupIcon name={info?.name ?? 'Group chat'} iconPath={info?.iconPath ?? null} size={38} tint />
            <ChatTitle name={info?.name ?? 'Group chat'} sub={subLine} />
          </Pressable>
        </ChatHeader>
        {thread.status === 'loading' ? (
          <View style={styles.center}><ActivityIndicator color={palette.ink} accessibilityLabel="Loading messages" /></View>
        ) : thread.status === 'gone' ? (
          <View style={styles.center}><Text style={text('body')} testID="group-gone">You’re no longer in this group.</Text></View>
        ) : (
          <KeyboardAvoid style={archived ? styles.fill : styles.withBox} safeBottom>
            <View style={styles.body}>
            {hold.wrap(
            <View {...hold.frame}>
            <ChatBackdrop />
            <FlatList
              {...hold.list}
            onScrollToIndexFailed={replies.onScrollToIndexFailed}
              testID="group-thread"
              style={styles.thread}
              contentContainerStyle={[styles.list, { paddingTop: footerHeight + 10, paddingBottom: headerHeight + 8 }, !large && styles.listGroup]}
              data={rows}
              inverted
              keyboardShouldPersistTaps="handled"
              keyExtractor={(r) => r.key}
              refreshControl={<RefreshControl refreshing={thread.refreshing} onRefresh={thread.refresh} tintColor={palette.ink} progressViewOffset={footerHeight} />}
              ListEmptyComponent={
                // Offline, the banner says why there is nothing: don't also claim the group is empty.
                thread.status === 'offline' ? undefined : <View style={[styles.center, styles.flip]}>
                  <Text style={text('body')}>No messages yet. Say hello to the group.</Text>
                </View>
              }
              ListHeaderComponent={
                // Opened at an older message (Search, Media): the newer ones come a page at a time.
                thread.hasNewer && rows.length > 0 ? (
                  <Pressable testID="show-newer" accessibilityRole="button" disabled={heldKey !== null} accessibilityElementsHidden={heldKey !== null} onPress={() => void thread.loadNewer().catch(() => undefined)} style={withPressed(styles.more)}>
                    <Text style={text('caption')}>Show newer messages</Text>
                  </Pressable>
                ) : undefined
              }
              ListFooterComponent={
                thread.hasMore && rows.length > 0 ? (
                  // Off while a message is held: the tap then closes the menu, like a tap on any other message.
                  <Pressable accessibilityRole="button" disabled={heldKey !== null} accessibilityElementsHidden={heldKey !== null} onPress={() => void thread.loadEarlier().catch(() => undefined)} style={withPressed(styles.more)}>
                    <Text style={text('caption')}>Show earlier messages</Text>
                  </Pressable>
                ) : undefined
              }
              renderItem={({ item: r }) => {
                if (r.kind !== 'message') return r.kind === 'day' ? <DayPill label={r.label} /> : null;
                // A row still being sent has no id and no menu (rule G).
                const stored = 'id' in r.item ? (byId.get(r.item.id) ?? null) : null;
                const mine = stored ? stored.senderId === me : true;
                const menu = stored ? menuOf(stored) : null;
                const message = (
                  <Bubble
                    item={r.item}
                    mine={mine}
                    group
                    {...runs.get(r.key)}
                    sender={stored && !mine ? bubbleName(stored.senderId) : undefined}
                    initialsOf={stored && !mine ? senderName(members, stored.senderId) : undefined}
                    avatarUrl={stored && !mine ? pictureOf(stored.senderId) : undefined}
                    seen={false}
                    timeZone={timeZone}
                    urls={urls}
                    error={entries.find((e) => e.clientMsgId === r.item.clientMsgId)?.error}
                    onRetry={(id) => groups?.retry(id)}
                    onDelete={(id) => groups?.remove(id)}
                    onOpenPhoto={(url) => stored && setOpenPhoto({ url, messageId: stored.id })}
                    pill={stored ? reactionPillFace(messageReactionSummary(reactions[stored.id] ?? [], me)) : null}
                    onOpenReactions={stored ? () => actions.openWho(stored.id) : undefined}
                    onLongPress={stored && menu ? () => actions.hold(stored.id) : undefined}
                    lit={stored !== null && actions.editing?.id === stored.id}
                    flash={stored !== null && replies.flashId === stored.id}
                    {...replies.bubble(r.item, me, quoteName, urls)}
                    heldMaxHeight={r.key === heldKey ? hold.heldMaxHeight : undefined}
                  />
                );
                // Swipe right answers, where the menu would offer Reply.
                const swipe = stored && menu?.items.includes('reply') && heldKey === null ? () => answer(stored) : undefined;
                const bubble = r.key === heldKey ? message : <SwipeToReply onReply={swipe}>{message}</SwipeToReply>;
                if (!stored || !menu || r.key !== heldKey) return bubble;
                const myReaction = (reactions[stored.id] ?? []).find((x) => x.userId === me)?.reaction ?? null;
                return (
                  <HeldMessage
                    ref={hold.heldRef}
                    onLayout={hold.onHeldLayout}
                    onClose={actions.close}
                    mine={mine}
                    first={runs.get(r.key)?.first ?? true}
                    initials={!mine}
                    tray={menu.reactions ? <ReactionTray mine={myReaction} onPick={(key) => actions.pickReaction(stored.id, key)} /> : null}
                    menu={<ActionMenu actions={heldActions(stored, menu.items)} />}
                  >
                    {bubble}
                  </HeldMessage>
                );
              }}
            />
            </View>,
            )}
            <ChatFooter held={heldKey !== null} onHeight={setFooterHeight}>
            {archived ? (
              <Text style={[text('caption'), styles.readOnly]}>This group is archived, so no one can post.</Text>
            ) : (
              <Composer
                onSend={(draft) => {
                  actions.clearNotice();
                  groups?.send(groupId, { ...draft, replyToId: replies.replyToId });
                  replies.clear();
                  hold.toNewest();
                }}
                placeholder="Message the group"
                maxPhotos={GROUP_MAX_PHOTOS}
                compress={compressProgressPhoto}
                coachTask={false}
                edit={actions.editing ? { ...actions.editing, onSave: actions.saveEdit, onCancel: actions.cancelEdit } : null}
                notice={actions.notice}
                reply={replies.strip(me, quoteName, urls)}
              />
            )}
            {heldKey ? <HoldScrim edge="bottom" onClose={actions.close} /> : null}
            </ChatFooter>
            </View>
          </KeyboardAvoid>
        )}
        <PhotoViewer url={photoShown ? openPhoto.url : null} onClose={() => setOpenPhoto(null)} />
        <ChoiceSheet title={sheet ? 'Why are you reporting this?' : null} choices={sheet ? choices(sheet) : []} onClose={() => setSheet(null)} />
        <WhoReactedSheet list={who} onTakeOff={actions.takeOff} onClose={actions.closeWho} />
        <DeleteAsk
          title={askingRemove ? 'Remove this message?' : undefined}
          button={askingRemove ? 'Remove message' : undefined}
          accent={askingRemove}
          line={actions.asking ? (askingRemove ? 'It will be removed for everyone in the group.' : deleteAskLine('group')) : null}
          busy={actions.deleting} onDelete={actions.confirmDelete} onClose={actions.cancelDelete} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  // React Native inverts a list with scaleY on iOS but scale on Android; the flip back matches it.
  flip: { transform: Platform.OS === 'android' ? [{ scale: -1 }] : [{ scaleY: -1 }] },
  // The list is upside down: its top padding is at the bottom of the screen (both are set from the floating parts).
  list: { paddingHorizontal: 14 },
  // Room for the initials beside others' bubbles.
  listGroup: { paddingLeft: 8 },
  thread: { flex: 1 },
  withBox: { flex: 1, backgroundColor: palette.bg },
  body: { flex: 1 },
  more: { alignSelf: 'center', justifyContent: 'center', minHeight: 44, padding: space[3] },
  banner: { marginTop: space[2], minHeight: 44, justifyContent: 'center', padding: space[3], backgroundColor: palette.warningBg },
  readOnly: { textAlign: 'center', padding: space[4] },
});
