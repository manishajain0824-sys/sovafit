import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { KeyboardAvoid } from '@/components/ui/keyboard-avoid';
import { SafeAreaView } from 'react-native-safe-area-context';
import { messageReactionSummary, reactionPillFace, thumbPathOf } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { Bubble } from '@/components/messages/bubble';
import { CommentCard } from '@/components/messages/comment-card';
import { Composer } from '@/components/messages/composer';
import { useSignedUrls } from '@/components/messages/use-signed-urls';
import { Button } from '@/components/ui';
import { ChatThreadShapes } from '@/components/ui/loading-shapes';
import { BackButton } from '@/components/ui/nav-buttons';
import { SERVER_BUSY } from '@/lib/backoff';
import { COACH_PROFILE_HREF, coachProfileHint } from '@/lib/coach-nav';
import { buildChatRows, coachFirstName, type WorkoutComment } from '@/lib/coach-tab';
import { photoStillShown } from '@/lib/group-logic';
import { fetchMyWorkoutComments } from '@/lib/log-api';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useGroups } from '@/lib/use-groups';
import { useMessages } from '@/lib/use-messages';
import { withPressed } from '@/theme/pressed';
import { palette, pressedOpacity, space } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/**
 * The chat with the coach (build 13, chat first): opened straight from the chat bubble on Today or a tapped message push,
 * as the root of the coach stack, so Back returns to Today. The coach's photo and name in the header open the Coach
 * screen on top (its Back comes back here). Realtime messages, the offline outbox, photos, earlier messages and "Seen" come from use-messages; the
 * coach's comments on the client's workouts show inline as small cards.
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
  const urls = useSignedUrls(paths);

  // A photo open full screen closes when its message is deleted.
  const sent = useMemo(() => (items ?? []).flatMap((i) => ('state' in i ? [] : [i])), [items]);
  const photoShown = openPhoto !== null && photoStillShown(sent, openPhoto.messageId);
  useEffect(() => {
    if (openPhoto && !photoShown) setOpenPhoto(null);
  }, [openPhoto, photoShown]);

  const hasMore = chat?.hasMore ?? false;
  const rows = useMemo(
    () => buildChatRows({ items: items ?? [], comments, hasMore, now: new Date().toISOString(), timeZone }),
    [items, comments, hasMore, timeZone],
  );

  const header = (
    <View>
      <View style={styles.header}>
        <BackButton testID="coach-chat-back" accessibilityLabel="Back" fallback="/today" />
        {/* The coach's photo and name: one button (at least 44 pt tall) that opens the Coach screen. */}
        <Pressable
          testID="coach-chat-profile"
          onPress={() => router.push(COACH_PROFILE_HREF)}
          accessibilityRole="button"
          accessibilityLabel={coachName ? `${coachName}, your coach` : 'Your coach'}
          accessibilityHint={coachProfileHint(first)}
          style={({ pressed }) => [styles.who, pressed && styles.pressed]}
        >
          <CoachAvatar name={coachName ?? 'Coach'} url={coach?.avatarUrl ?? null} size={40} />
          <View style={styles.headerText}>
            <Text style={[text('sectionHeading'), styles.headerName]} testID="coach-chat-name" numberOfLines={1}>{coachName ?? 'Your coach'}</Text>
            {coachName ? <Text style={[text('body'), styles.headerSub]}>Your coach</Text> : null}
          </View>
        </Pressable>
      </View>
      {/* A 1 pt line, not borderBottomColor: iOS draws per-side border colours in the wrong theme after a re-render
          when the in-app Appearance differs from the phone's. */}
      <View style={styles.divider} />
    </View>
  );

  if (!chat || chat.status === 'loading') {
    return (
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <View style={styles.column}>
        {header}
        <ChatThreadShapes />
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
      {chat.status === 'offline' ? (
        <View style={styles.banner}>
          <Text style={text('caption')} testID="coach-offline">
            {chat.busy ? `${SERVER_BUSY}. Messages you write will send when it’s back.` : 'Couldn’t reach the server. Messages you write will send when you’re back online.'}
          </Text>
          <Button title="Try again" variant="secondary" onPress={chat.reload} />
        </View>
      ) : null}
      {/* Pushed without a tab bar, and the SafeAreaView leaves out 'bottom': safeBottom keeps the composer clear of the
          home indicator with the keyboard down, and straight on the keyboard when it is up. */}
      <KeyboardAvoid style={styles.fill} safeBottom>
        {unavailable ? (
          <View style={styles.center}><Text style={text('body')}>Your conversation isn’t available right now.</Text></View>
        ) : (
          <FlatList
            testID="coach-thread"
            style={styles.fill}
            contentContainerStyle={styles.list}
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
            ListFooterComponent={
              chat.hasMore && !empty ? (
                <Pressable accessibilityRole="button" onPress={() => void chat.loadEarlier().catch(() => undefined)} style={withPressed(styles.more)}>
                  <Text style={text('caption')}>Show earlier messages</Text>
                </Pressable>
              ) : undefined
            }
            renderItem={({ item: r }) =>
              r.kind === 'day' ? (
                <Text style={[text('sectionHeading'), styles.day]}>{r.label}</Text>
              ) : r.kind === 'comment' ? (
                <CommentCard title={r.title} body={r.comment.body} onPress={() => router.push(`/log/${r.comment.logId}/summary`)} />
              ) : (
                <Bubble
                  item={r.item}
                  mine={'id' in r.item ? r.item.senderId === chat.me : true}
                  seen={'id' in r.item && r.item.id === chat.seenId}
                  timeZone={timeZone}
                  urls={urls}
                  error={chat.failedError[r.item.clientMsgId]}
                  onRetry={chat.retry}
                  onDelete={chat.remove}
                  onOpenPhoto={(url) => 'id' in r.item && setOpenPhoto({ url, messageId: r.item.id })}
                  // Reactions are only shown here: the client can't react from the phone yet.
                  pill={'id' in r.item && chat.me ? reactionPillFace(messageReactionSummary(chat.reactions[r.item.id] ?? [], chat.me)) : null}
                />
              )
            }
          />
        )}
        {unavailable ? null : (
          <Composer
            onSend={chat.send}
            placeholder={first ? `Message ${first}` : 'Message your coach'}
          />
        )}
      </KeyboardAvoid>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2.5],
    paddingHorizontal: space[4],
    paddingTop: space[2],
    paddingBottom: space[3],
  },
  divider: { height: 1, backgroundColor: palette.divider },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2.5], minHeight: 44 },
  pressed: { opacity: pressedOpacity },
  headerText: { flex: 1 },
  headerName: { fontSize: 18 },
  headerSub: { fontSize: 14, color: palette.text2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  // React Native inverts a list with scaleY on iOS but scale (both axes) on Android, so the flip back matches it
  // (the Android emulator check, 1 Dec 2026: the empty state read mirrored).
  flip: { transform: Platform.OS === 'android' ? [{ scale: -1 }] : [{ scaleY: -1 }] },
  list: { paddingHorizontal: space[4], paddingVertical: space[3], gap: space[2] },
  day: { alignSelf: 'center', paddingVertical: space[1], fontSize: 13, fontFamily: fontFamilyFor('sans', 800), color: palette.text2 },
  more: { alignSelf: 'center', padding: space[3] },
  banner: { padding: space[3], gap: space[2], backgroundColor: palette.warningBg },
  viewer: { flex: 1, backgroundColor: palette.onBrand, alignItems: 'center', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '100%' },
});
