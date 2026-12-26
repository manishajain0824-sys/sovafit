import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  GROUP_MAX_PHOTOS,
  mergeOutbox,
  messageReactionSummary,
  reactionPillFace,
  thumbPathOf,
  type OutboxItem,
} from '@caltracker/shared';
import { ChoiceSheet, PhotoViewer, type Choice } from '@/components/community/sheets';
import { Bubble } from '@/components/messages/bubble';
import { Composer } from '@/components/messages/composer';
import { GroupIcon } from '@/components/messages/group-icon';
import { useSignedUrls } from '@/components/messages/use-signed-urls';
import { BackButton } from '@/components/ui/nav-buttons';
import { KeyboardAvoid } from '@/components/ui/keyboard-avoid';
import { buildChatRows } from '@/lib/coach-tab';
import { block } from '@/lib/community-api';
import { compressProgressPhoto } from '@/lib/compress-photo';
import { canActOn, photoStillShown, senderName } from '@/lib/group-logic';
import { reportGroupMessage, signGroupPhotos } from '@/lib/groups-api';
import { photoUri } from '@/lib/outbox-files';
import { useSession } from '@/lib/session';
import { useGroupThread } from '@/lib/use-group-thread';
import { useGroups } from '@/lib/use-groups';
import { withPressed } from '@/theme/pressed';
import { palette, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** Renew before the 10 minute links run out. */
const RESIGN_AFTER_MS = 8 * 60 * 1000;

type Sheet = { senderId: string; messageId: string; step: 'actions' | 'reasons' };

/**
 * One group chat. Live messages while open; long press on someone else's message to report or block. Edited and
 * deleted messages and reactions are shown (no reacting, editing or deleting from the phone yet).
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
  const me = groups?.me ?? '';
  const members = info?.members ?? [];

  const entries = useMemo(() => (groups?.entries ?? []).filter((e) => e.conversationId === groupId), [groups?.entries, groupId]);
  const rows = useMemo(() => {
    const outbox: OutboxItem[] = entries.map((e) => ({
      clientMsgId: e.clientMsgId,
      body: e.body,
      imagePaths: e.photos.map((p) => photoUri(p.thumbUri)),
      createdAt: e.createdAt,
      state: e.state,
    }));
    return buildChatRows({ items: mergeOutbox(messages, outbox), comments: [], hasMore: thread.hasMore, now: new Date().toISOString(), timeZone });
  }, [entries, messages, thread.hasMore, timeZone]);

  const paths = useMemo(() => {
    const out = new Set<string>();
    for (const m of messages) if (!m.removed) for (const p of m.imagePaths) out.add(p).add(thumbPathOf(p));
    return [...out];
  }, [messages]);
  const sign = useCallback((p: string[]) => signGroupPhotos(p, lostPhotos), [lostPhotos]);
  const urls = useSignedUrls(paths, { sign, resignAfterMs: RESIGN_AFTER_MS });

  // A photo open full screen closes when its message is deleted, removed, or gone with a blocked sender.
  const photoShown = openPhoto !== null && photoStillShown(messages, openPhoto.messageId);
  useEffect(() => {
    if (openPhoto && !photoShown) setOpenPhoto(null);
  }, [openPhoto, photoShown]);

  function failedAlert(e: unknown) {
    Alert.alert(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
  }

  function choices(s: Sheet): Choice[] {
    if (s.step === 'reasons') {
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
    const can = canActOn(members, s.senderId, me);
    const name = senderName(members, s.senderId);
    const out: Choice[] = [];
    if (can.report) out.push({ label: 'Report message', testID: 'group-report', icon: 'flag', onPress: () => setSheet({ ...s, step: 'reasons' }) });
    if (can.block && workspace) {
      out.push({
        label: `Block ${name}`,
        testID: 'group-block',
        icon: 'block',
        destructive: true,
        onPress: () => {
          setSheet(null);
          Alert.alert(`Block ${name}?`, 'You won’t see their messages, posts or comments. You can unblock them in Community.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Block',
              style: 'destructive',
              onPress: () =>
                void block(workspace.workspaceId, s.senderId)
                  .then(() => {
                    thread.dropReactionsOf(s.senderId);
                    thread.refresh();
                  })
                  .catch(failedAlert),
            },
          ]);
        },
      });
    }
    return out;
  }

  const count = members.filter((m) => m.role === 'client').length;
  const sub = `${count} ${count === 1 ? 'member' : 'members'}`;

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <View style={styles.column}>
        <View style={styles.header}>
          <BackButton testID="group-back" accessibilityLabel="Back" fallback="/messages" />
          <Pressable
            testID="group-info"
            accessibilityRole="button"
            accessibilityLabel={info ? `${info.name}, ${sub}` : 'Group chat'}
            accessibilityHint="Members and notifications"
            disabled={!info}
            onPress={() => router.push(`/messages/members/${groupId}`)}
            style={styles.who}
          >
            <GroupIcon name={info?.name ?? 'Group chat'} iconPath={info?.iconPath ?? null} size={36} />
            <View style={styles.whoText}>
              <Text style={text('sectionHeading')} numberOfLines={1}>{info?.name ?? 'Group chat'}</Text>
              {info ? <Text style={[text('caption'), styles.sub]}>{info.archived ? `${sub} · Archived` : sub}</Text> : null}
            </View>
          </Pressable>
        </View>
        <View style={styles.divider} />
        {thread.status === 'loading' ? (
          <View style={styles.center}><ActivityIndicator color={palette.ink} accessibilityLabel="Loading messages" /></View>
        ) : thread.status === 'gone' ? (
          <View style={styles.center}><Text style={text('body')} testID="group-gone">You’re no longer in this group.</Text></View>
        ) : (
          <KeyboardAvoid style={styles.fill} safeBottom>
            {thread.status === 'offline' ? (
              <Pressable accessibilityRole="button" onPress={thread.refresh} style={withPressed(styles.banner)}>
                <Text style={text('caption')}>Couldn’t reach the server. Tap to try again.</Text>
              </Pressable>
            ) : null}
            <FlatList
              testID="group-thread"
              style={styles.fill}
              contentContainerStyle={styles.list}
              data={rows}
              inverted
              keyboardShouldPersistTaps="handled"
              keyExtractor={(r) => r.key}
              refreshControl={<RefreshControl refreshing={thread.refreshing} onRefresh={thread.refresh} tintColor={palette.ink} />}
              ListEmptyComponent={
                // Offline, the banner says why there is nothing: don't also claim the group is empty.
                thread.status === 'offline' ? undefined : <View style={[styles.center, styles.flip]}>
                  <Text style={text('body')}>No messages yet. Say hello to the group.</Text>
                </View>
              }
              ListFooterComponent={
                thread.hasMore && rows.length > 0 ? (
                  <Pressable accessibilityRole="button" onPress={() => void thread.loadEarlier().catch(() => undefined)} style={withPressed(styles.more)}>
                    <Text style={text('caption')}>Show earlier messages</Text>
                  </Pressable>
                ) : undefined
              }
              renderItem={({ item: r }) => {
                if (r.kind !== 'message') return r.kind === 'day' ? <Text style={[text('caption'), styles.day]}>{r.label}</Text> : null;
                const stored = 'id' in r.item ? r.item : null;
                const mine = stored ? stored.senderId === me : true;
                return (
                  <Bubble
                    item={r.item}
                    mine={mine}
                    sender={stored && !mine ? senderName(members, stored.senderId) : undefined}
                    seen={false}
                    timeZone={timeZone}
                    urls={urls}
                    error={entries.find((e) => e.clientMsgId === r.item.clientMsgId)?.error}
                    onRetry={(id) => groups?.retry(id)}
                    onDelete={(id) => groups?.remove(id)}
                    onOpenPhoto={(url) => stored && setOpenPhoto({ url, messageId: stored.id })}
                    pill={stored ? reactionPillFace(messageReactionSummary(reactions[stored.id] ?? [], me)) : null}
                    onLongPress={stored && !mine ? () => setSheet({ senderId: stored.senderId, messageId: stored.id, step: 'actions' }) : undefined}
                  />
                );
              }}
            />
            {info?.archived ? (
              <Text style={[text('caption'), styles.readOnly]}>This group is archived, so no one can post.</Text>
            ) : (
              <Composer
                onSend={(draft) => groups?.send(groupId, draft)}
                placeholder="Message the group"
                maxPhotos={GROUP_MAX_PHOTOS}
                compress={compressProgressPhoto}
                coachTask={false}
              />
            )}
          </KeyboardAvoid>
        )}
        <PhotoViewer url={photoShown ? openPhoto.url : null} onClose={() => setOpenPhoto(null)} />
        {/* Always mounted: a chosen action (Report message → reasons) runs once the menu has gone. '' = no heading. */}
        <ChoiceSheet title={sheet ? (sheet.step === 'reasons' ? 'Why are you reporting this?' : '') : null} choices={sheet ? choices(sheet) : []} onClose={() => setSheet(null)} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[2.5], paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: space[3] },
  who: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space[2.5] },
  whoText: { flex: 1, justifyContent: 'center' },
  sub: { color: palette.text2 },
  divider: { height: 1, backgroundColor: palette.divider },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  // React Native inverts a list with scaleY on iOS but scale on Android; the flip back matches it.
  flip: { transform: Platform.OS === 'android' ? [{ scale: -1 }] : [{ scaleY: -1 }] },
  list: { paddingHorizontal: space[4], paddingVertical: space[3], gap: space[2] },
  day: { alignSelf: 'center', paddingVertical: space[1], color: palette.text2 },
  more: { alignSelf: 'center', justifyContent: 'center', minHeight: 44, padding: space[3] },
  banner: { minHeight: 44, justifyContent: 'center', padding: space[3], backgroundColor: palette.warningBg },
  readOnly: { textAlign: 'center', padding: space[4] },
});
