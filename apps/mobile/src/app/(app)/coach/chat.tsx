import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Image, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { KeyboardAvoid } from '@/components/ui/keyboard-avoid';
import { SafeAreaView } from 'react-native-safe-area-context';
import { canDeleteMessage, canEditMessage, deleteAskLine, messageReactionSummary, phoneMessageMenu, reactionPillFace, thumbPathOf, whoReactedList, type MessageReactionRow, type PhoneMenuItem } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { Bubble } from '@/components/messages/bubble';
import { DeleteAsk, WhoReactedSheet } from '@/components/messages/chat-action-sheets';
import { ChatBackdrop, ChatFooter, ChatHeader, ChatTitle, DayPill, useChatRoundStyle, useTitlePill } from '@/components/messages/chat-look';
import { CommentCard } from '@/components/messages/comment-card';
import { Composer } from '@/components/messages/composer';
import { useHoldList } from '@/components/messages/hold-list';
import { SwipeToReply } from '@/components/messages/swipe-to-reply';
import { ActionMenu, HeldMessage, HoldScrim, ReactionTray, type HoldAction } from '@/components/messages/hold-menu';
import { useSignedUrls } from '@/components/messages/use-signed-urls';
import { Button } from '@/components/ui';
import { ChatThreadShapes } from '@/components/ui/loading-shapes';
import { BackButton } from '@/components/ui/nav-buttons';
import { SERVER_BUSY } from '@/lib/backoff';
import { chatInfoHint, COACH_INFO_HREF } from '@/lib/coach-nav';
import { coachJumpKey, takeJump } from '@/lib/pending-jump';
import { clockTime, isLargeText } from '@/lib/chat-format';
import { chatRuns } from '@/lib/chat-runs';
import { buildChatRows, coachFirstName, type ChatRow, type WorkoutComment } from '@/lib/coach-tab';
import { photoStillShown } from '@/lib/group-logic';
import { fetchMyWorkoutComments } from '@/lib/log-api';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useGroups } from '@/lib/use-groups';
import { useChatReplies } from '@/lib/use-chat-replies';
import { useMessageActions } from '@/lib/use-message-actions';
import { useMessages, type CoachMessage } from '@/lib/use-messages';
import { withPressed } from '@/theme/pressed';
import { palette, pressedOpacity, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const ACTION_LABELS: Record<PhoneMenuItem, string> = { copy: 'Copy', edit: 'Edit', delete: 'Delete message', remove: 'Remove message', report: 'Report', block: 'Block', reply: 'Reply' };
const say = (message: string) => Alert.alert(message);
const NO_REACTIONS: Readonly<Record<string, readonly MessageReactionRow[]>> = {};
const never = () => Promise.resolve();
const nothing = () => undefined;

/**
 * The chat with the coach (build 13, chat first): opened straight from the chat bubble on Today or a tapped message push,
 * as the root of the coach stack, so Back returns to Today. The coach's photo and name in the header open the Coach
 * screen on top (its Back comes back here). Realtime messages, the offline outbox, photos, earlier messages and "Seen" come from use-messages; the
 * coach's comments on the client's workouts show inline as small cards. Press and hold a message for the reactions and its actions: Copy, Edit and Delete on my own, Copy on the coach's (chat actions PR 9).
 */
export default function CoachChat() {
  const { text } = useTheme();
  const router = useRouter();
  // Null while loading, when there is no coach link, or on first launch offline: the header then says "Your coach".
  const coach = useCoachProfile();
  const coachName = coach?.name.trim() || null;
  const first = coachFirstName(coachName);
  const chat = useMessages();
  const groups = useGroups();
  const refreshGroups = groups?.refresh;
  const [openPhoto, setOpenPhoto] = useState<{ url: string; messageId: string } | null>(null);
  const [comments, setComments] = useState<WorkoutComment[]>([]);
  const timeZone = useMemo(zone, []);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);
  const large = isLargeText(useWindowDimensions().fontScale);
  const titlePill = useTitlePill(large);
  const round = useChatRoundStyle();

  const setViewing = chat?.setViewing;
  // Messages are marked read only while the chat is on screen. Workout comments are fetched again each time it opens
  // (a failed read keeps what was shown: they are a bonus to the chat).
  useFocusEffect(
    useCallback(() => {
      setViewing?.(true);
      void refreshGroups?.();
      let alive = true;
      fetchMyWorkoutComments()
        .then((c) => alive && setComments(c))
        .catch(() => undefined);
      return () => {
        alive = false;
        setViewing?.(false);
      };
    }, [setViewing, refreshGroups]),
  );

  const items = chat?.items;
  const paths = useMemo(() => {
    const out = new Set<string>();
    for (const i of items ?? []) if (!('state' in i) && !i.removed) for (const p of i.imagePaths) out.add(p).add(thumbPathOf(p));
    return [...out];
  }, [items]);

  // A photo open full screen closes when its message is deleted.
  const sent = useMemo(() => (items ?? []).flatMap((i) => ('state' in i ? [] : [i])), [items]);
  const photoShown = openPhoto !== null && photoStillShown(sent, openPhoto.messageId);
  useEffect(() => {
    if (openPhoto && !photoShown) setOpenPhoto(null);
  }, [openPhoto, photoShown]);

  const hasMore = chat?.hasMore ?? false;
  const hasNewer = chat?.hasNewer ?? false;
  // Opened at an older message: workout comments newer than the newest message held wait for "Show newer".
  const shownComments = useMemo(() => {
    if (!hasNewer) return comments;
    const newest = sent.reduce<string | null>((max, m) => (max === null || m.createdAt > max ? m.createdAt : max), null);
    return newest === null ? comments : comments.filter((c) => c.createdAt <= newest);
  }, [comments, hasNewer, sent]);
  const rows = useMemo(
    () => buildChatRows({ items: items ?? [], comments: shownComments, hasMore, now: new Date().toISOString(), timeZone }),
    [items, shownComments, hasMore, timeZone],
  );

  const me = chat?.me ?? '';
  const runs = useMemo(() => chatRuns(rows, me), [rows, me]);
  const reactions = chat?.reactions ?? NO_REACTIONS;
  const actions = useMessageActions({
    me,
    messages: sent,
    reactions,
    react: chat?.reactTo ?? never,
    edit: chat?.editOwn ?? never,
    remove: chat?.deleteOwn ?? never,
    reread: chat?.reload ?? nothing,
    say,
  });

  /** What press and hold offers: the coach's messages have the reactions and Copy, and no Report or Block. */
  function menuOf(m: CoachMessage) {
    return phoneMessageMenu({
      mine: m.senderId === me,
      deleted: m.removed === true,
      pending: false,
      archived: false,
      editable: canEditMessage({ senderId: m.senderId, viewerId: me, createdAt: m.createdAt, deletedAt: m.deletedAt ?? null }, new Date().toISOString()),
      deletable: canDeleteMessage({ senderId: m.senderId, viewerId: me, createdAt: m.createdAt, deletedAt: m.deletedAt ?? null }, new Date().toISOString()),
      hasWords: m.body.trim() !== '',
      canReport: false,
      canBlock: false,
    });
  }

  const byId = useMemo(() => new Map(sent.map((m) => [m.id, m])), [sent]);
  const held = actions.held ? (byId.get(actions.held.id) ?? null) : null;
  const heldMenu = held ? menuOf(held) : null;
  // A row's key is its message's client id (buildChatRows).
  const wantedKey = held && heldMenu ? held.clientMsgId : null;
  const hold = useHoldList<ChatRow>(wantedKey, actions.close, { actions: heldMenu?.items.length ?? 0, tray: heldMenu?.reactions ?? false }, { top: headerHeight, bottom: footerHeight });
  // Also while the menu closes, so it can animate out.
  const heldKey = hold.shownKey;

  const loadEarlier = chat?.loadEarlier ?? never;
  const replies = useChatReplies<ChatRow>({ kind: 'message', messages: sent, rows, listRef: hold.list.ref, hasMore, loadEarlier, rereadOn: chat?.offPage ?? 0, changes: chat?.quoteChanges });
  const signed = useMemo(() => [...new Set([...paths, ...replies.paths])], [paths, replies.paths]);
  const urls = useSignedUrls(signed);
  const quoteName = () => first ?? 'Your coach';

  // Back from Search or Media with a message to show: read around it, then scroll to it and outline it.
  const jumpTo = chat?.jumpTo;
  // Kept in a ref: the jump keeps its place while the rows it reads change.
  const replyJump = useRef(replies.jump);
  useEffect(() => {
    replyJump.current = replies.jump;
  });
  useFocusEffect(
    useCallback(() => {
      const id = jumpTo ? takeJump(coachJumpKey) : null;
      if (!jumpTo || !id) return;
      let alive = true;
      jumpTo(id).then(
        (found) => {
          if (!alive) return;
          if (found) replyJump.current(id);
          else Alert.alert('This message is no longer in the chat.');
        },
        () => alive && Alert.alert('Couldn’t open the message. Check your connection and try again.'),
      );
      return () => {
        alive = false;
      };
    }, [jumpTo]),
  );

  function answer(m: CoachMessage) {
    actions.close();
    actions.cancelEdit();
    replies.reply(m);
  }

  function heldActions(m: CoachMessage, items: readonly PhoneMenuItem[]): HoldAction[] {
    const run: Record<PhoneMenuItem, () => void> = {
      reply: () => answer(m),
      copy: () => {
        actions.close();
        void Clipboard.setStringAsync(m.body).catch(() => undefined);
      },
      edit: () => actions.startEdit(m),
      delete: () => actions.askDelete(m.id),
      // Never offered in this chat (menuOf above).
      remove: actions.close,
      report: actions.close,
      block: actions.close,
    };
    return items.map((item) => ({ item, label: ACTION_LABELS[item], onPress: run[item] }));
  }

  const whoRows = actions.who ? (reactions[actions.who.id] ?? []) : [];
  const who = actions.who
    ? whoReactedList(whoRows, me, {
        nameOf: (id) => whoRows.find((x) => x.userId === id)?.name.trim() || (id === me ? 'You' : (coachName ?? 'Your coach')),
        isCoach: (id) => id !== me,
        canTakeOff: true,
      })
    : null;

  // Also after an action of mine did not get through (rule J): "Try again" loads the chat again, it does not repeat the action.
  const banner = chat && chat.status !== 'loading' ? (
    <>
      {chat.status === 'offline' || actions.offline ? (
          <View style={styles.banner}>
            <Text style={text('caption')} testID="coach-offline">
              {chat.busy ? `${SERVER_BUSY}. Messages you write will send when it’s back.` : 'Couldn’t reach the server. Messages you write will send when you’re back online.'}
            </Text>
            <Button
              title="Try again"
              variant="secondary"
              onPress={() => {
                actions.clearOffline();
                chat.reload();
              }}
            />
            {heldKey ? <HoldScrim edge="part" onClose={actions.close} /> : null}
          </View>
        ) : null}
    </>
  ) : null;

  const header = (
    <ChatHeader
      held={heldKey !== null}
      onHeight={setHeaderHeight}
      back={<BackButton testID="coach-chat-back" accessibilityLabel="Back" fallback="/today" style={round} />}
      scrim={heldKey ? <HoldScrim edge="top" onClose={actions.close} /> : null}
      below={banner}
    >
      {/* The coach's photo and name: one button (at least 44 pt tall) that opens Chat info (Search, Media, the Coach screen). */}
      <Pressable
        testID="coach-chat-profile"
        onPress={() => router.push(COACH_INFO_HREF)}
        accessibilityRole="button"
        accessibilityLabel={coachName ? `${coachName}, your coach` : 'Your coach'}
        accessibilityHint={chatInfoHint(first)}
        style={({ pressed }) => [titlePill, pressed && styles.pressed]}
      >
        <CoachAvatar name={coachName ?? 'Coach'} url={coach?.avatarUrl ?? null} size={38} tint />
        <ChatTitle name={coachName ?? 'Your coach'} sub={coachName ? 'Your coach' : null} nameTestID="coach-chat-name" />
      </Pressable>
    </ChatHeader>
  );

  if (!chat || chat.status === 'loading') {
    return (
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <View style={styles.column}>
        {header}
        <View style={[styles.body, { paddingTop: headerHeight }]}>
          <ChatThreadShapes />
        </View>
      </View>
    </SafeAreaView>
    );
  }

  const unavailable = chat.conversationId === null;
  const empty = rows.length === 0;

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <View style={styles.column}>
      {header}
      {/* Pushed without a tab bar, and the SafeAreaView leaves out 'bottom': safeBottom keeps the composer clear of the
          home indicator with the keyboard down, and straight on the keyboard when it is up. */}
      <KeyboardAvoid style={unavailable ? styles.fill : styles.withBox} safeBottom>
        {unavailable ? (
          <View style={styles.center}><Text style={text('body')}>Your conversation isn’t available right now.</Text></View>
        ) : (
          <View style={styles.body}>
          {hold.wrap(
          <View {...hold.frame}>
          <ChatBackdrop />
          <FlatList
            {...hold.list}
            onScrollToIndexFailed={replies.onScrollToIndexFailed}
            testID="coach-thread"
            style={styles.thread}
            contentContainerStyle={[styles.list, { paddingTop: footerHeight + 10, paddingBottom: headerHeight + 8 }]}
            data={rows}
            inverted
            keyboardShouldPersistTaps="handled"
            keyExtractor={(r) => r.key}
            ListEmptyComponent={
              // An inverted list flips its empty state too, so it is flipped back.
              <View style={[styles.center, styles.flip]}>
                <Text style={text('body')}>No messages yet. Say hello to {first ?? 'your coach'}.</Text>
              </View>
            }
            ListHeaderComponent={
              // Opened at an older message (Search, Media): the newer ones come a page at a time.
              chat.hasNewer && !empty ? (
                <Pressable testID="show-newer" accessibilityRole="button" disabled={heldKey !== null} accessibilityElementsHidden={heldKey !== null} onPress={() => void chat.loadNewer().catch(() => undefined)} style={withPressed(styles.more)}>
                  <Text style={text('caption')}>Show newer messages</Text>
                </Pressable>
              ) : undefined
            }
            ListFooterComponent={
              chat.hasMore && !empty ? (
                // Off while a message is held: the tap then closes the menu, like a tap on any other message.
                <Pressable accessibilityRole="button" disabled={heldKey !== null} accessibilityElementsHidden={heldKey !== null} onPress={() => void chat.loadEarlier().catch(() => undefined)} style={withPressed(styles.more)}>
                  <Text style={text('caption')}>Show earlier messages</Text>
                </Pressable>
              ) : undefined
            }
            renderItem={({ item: r }) => {
              if (r.kind === 'day') return <DayPill label={r.label} />;
              if (r.kind === 'comment')
                return (
                  <View style={styles.comment}>
                    <CommentCard title={r.title} body={r.comment.body} time={clockTime(r.comment.createdAt, timeZone)} onPress={() => router.push(`/log/${r.comment.logId}/summary`)} />
                  </View>
                );
              // A row still being sent has no id and no menu (rule G).
              const stored = 'id' in r.item ? (byId.get(r.item.id) ?? null) : null;
              const mine = stored ? stored.senderId === me : true;
              const menu = stored ? menuOf(stored) : null;
              const message = (
                <Bubble
                  item={r.item}
                  mine={mine}
                  from="your coach"
                  {...runs.get(r.key)}
                  seen={stored !== null && stored.id === chat.seenId}
                  timeZone={timeZone}
                  urls={urls}
                  error={chat.failedError[r.item.clientMsgId]}
                  onRetry={chat.retry}
                  onDelete={chat.remove}
                  onOpenPhoto={(url) => stored && setOpenPhoto({ url, messageId: stored.id })}
                  pill={stored && chat.me ? reactionPillFace(messageReactionSummary(reactions[stored.id] ?? [], chat.me)) : null}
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
            <Composer
              onSend={(draft) => {
                actions.clearNotice();
                chat.send({ ...draft, replyToId: replies.replyToId });
                replies.clear();
                hold.toNewest();
              }}
              placeholder={first ? `Message ${first}` : 'Message your coach'}
              edit={actions.editing ? { ...actions.editing, onSave: actions.saveEdit, onCancel: actions.cancelEdit } : null}
              notice={actions.notice}
              reply={replies.strip(me, quoteName, urls)}
            />
            {heldKey ? <HoldScrim edge="bottom" onClose={actions.close} /> : null}
          </ChatFooter>
          </View>
        )}
      </KeyboardAvoid>
      <WhoReactedSheet list={who} onTakeOff={actions.takeOff} onClose={actions.closeWho} />
      <DeleteAsk line={actions.asking ? deleteAskLine('private') : null} busy={actions.deleting} onDelete={actions.confirmDelete} onClose={actions.cancelDelete} />
      <Modal visible={photoShown} transparent animationType="fade" onRequestClose={() => setOpenPhoto(null)}>
        <Pressable style={styles.viewer} onPress={() => setOpenPhoto(null)} accessibilityRole="button" accessibilityLabel="Close photo">
          {photoShown ? <Image source={{ uri: openPhoto.url }} style={styles.viewerImage} resizeMode="contain" accessibilityIgnoresInvertColors /> : null}
        </Pressable>
      </Modal>
    </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  // On iPad and wider, the chat keeps a readable centred column (UI rules: chat at most ~760).
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  pressed: { opacity: pressedOpacity },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  // React Native inverts a list with scaleY on iOS but scale (both axes) on Android, so the flip back matches it
  // (the Android emulator check, 1 Dec 2026: the empty state read mirrored).
  flip: { transform: Platform.OS === 'android' ? [{ scale: -1 }] : [{ scaleY: -1 }] },
  // The list is upside down: its top padding is at the bottom of the screen (both are set from the floating parts).
  list: { paddingHorizontal: 14 },
  thread: { flex: 1 },
  withBox: { flex: 1, backgroundColor: palette.bg },
  body: { flex: 1 },
  comment: { marginTop: 13 },
  more: { alignSelf: 'center', padding: space[3] },
  banner: { marginTop: space[2], padding: space[3], gap: space[2], backgroundColor: palette.warningBg },
  viewer: { flex: 1, backgroundColor: palette.onBrand, alignItems: 'center', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '100%' },
});
