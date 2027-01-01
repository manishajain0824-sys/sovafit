import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isMuted, muteUntil, type MuteChoice } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { useSignedUrls } from '@/components/community/parts';
import { AdminBadge, CoachBadge } from '@/components/community/post-item';
import { ProfileCardSheet, type CardPerson } from '@/components/community/profile-card-sheet';
import { ChoiceSheet } from '@/components/community/sheets';
import { DeleteAsk, GroupNameAsk } from '@/components/messages/chat-action-sheets';
import { chooseGroupIcon, removeGroupIcon, renameGroup } from '@/lib/group-icon';
import { useSession } from '@/lib/session';
import { AccentRing, InfoHeader, InfoHero, MediaCard } from '@/components/messages/chat-info';
import { ChatBackdrop } from '@/components/messages/chat-look';
import { GroupIcon } from '@/components/messages/group-icon';
import { useSignedUrls as useMessageUrls } from '@/components/messages/use-signed-urls';
import { SwitchRow } from '@/components/metrics/parts';
import { SettingsGroup } from '@/components/settings/settings-list';
import { Button } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { avatarThumb } from '@/lib/community-media';
import { isGroupAdmin, memberCountLabel, memberRows, type MemberRow } from '@/lib/group-logic';
import { leaveGroup, loadGroup, setGroupMute, signGroupPhotos, type GroupInfo } from '@/lib/groups-api';
import { useChatMedia } from '@/lib/use-chat-media';
import { useCommunity } from '@/lib/use-community';
import { useGroups } from '@/lib/use-groups';
import { palette, pressedOpacity, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const MUTES: { choice: MuteChoice; label: string }[] = [
  { choice: '1h', label: 'Mute for 1 hour' },
  { choice: '8h', label: 'Mute for 8 hours' },
  { choice: 'forever', label: 'Mute until I turn it on' },
];

/** Group info (drawing 2026-12-30): Search, the group's photos, who is in it, its notifications, and leaving it. */
export default function GroupMembers() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { text, lift, colors } = useTheme();
  const router = useRouter();
  const groups = useGroups();
  const me = groups?.me ?? null;
  const [info, setInfo] = useState<GroupInfo | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'gone' | 'failed'>('loading');
  const [muting, setMuting] = useState(false);
  const { workspace } = useSession();
  const [photoMenu, setPhotoMenu] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { community, blocked } = useCommunity();
  const [cardFor, setCardFor] = useState<CardPerson | null>(null);
  const rows = useMemo(() => memberRows(info?.members ?? [], me ?? '', blocked, community !== null), [info, me, blocked, community]);
  // The same photo links Community makes (the small thumbnail), for the list and the card.
  const avatarPaths = useMemo(() => rows.flatMap((r) => (r.avatarPath ? [avatarThumb(r.avatarPath)] : [])), [rows]);
  const avatars = useSignedUrls('avatars', avatarPaths);
  const avatarOf = (r: MemberRow) => (r.avatarPath ? (avatars[avatarThumb(r.avatarPath)] ?? null) : null);

  const media = useChatMedia({ kind: 'group', id: groupId }, { count: true });
  const thumbPaths = useMemo(() => media.photos.slice(0, 4).map((p) => p.thumbPath), [media.photos]);
  const signThumbs = useCallback((p: string[]) => signGroupPhotos(p, () => media.reload()), [media.reload]);
  const thumbUrls = useMessageUrls(thumbPaths, { sign: signThumbs });

  const load = useCallback(() => {
    media.reload();
    if (!me) return;
    loadGroup(groupId, me)
      .then((g) => {
        setInfo(g);
        setState(g ? 'ready' : 'gone');
      })
      .catch(() => setState((s) => (s === 'loading' ? 'failed' : s)));
  }, [groupId, me, media.reload]);
  useFocusEffect(load);

  const failed = (e: unknown) => Alert.alert(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
  const muted = info ? isMuted(info.mutedUntil, new Date()) : false;

  // An admin of this group (the coach changes these on the website): picture and name (drawing 2026-12-30, 1 and 3).
  const admin = info ? !info.archived && isGroupAdmin(info.members, me ?? '') : false;

  function choosePhoto() {
    setPhotoMenu(false);
    if (!workspace) return;
    setBusy(true);
    chooseGroupIcon(workspace.workspaceId, groupId).then(() => load()).catch(failed).finally(() => setBusy(false));
  }
  function removePhoto() {
    setBusy(true);
    removeGroupIcon(groupId).then(() => load()).catch(failed).finally(() => {
      setBusy(false);
      setRemovingPhoto(false);
    });
  }
  function saveName(name: string) {
    setBusy(true);
    renameGroup(groupId, name).then(() => {
      setRenaming(false);
      void groups?.refresh();
      load();
    }).catch((e) => {
      setRenaming(false);
      failed(e);
    }).finally(() => setBusy(false));
  }

  function mute(choice: MuteChoice) {
    setMuting(false);
    setGroupMute(groupId, muteUntil(choice, new Date())).then(load).catch(failed);
  }

  function leave() {
    Alert.alert(`Leave ${info?.name ?? 'this group'}?`, 'You won’t see its messages any more. Your coach can add you again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () =>
          void leaveGroup(groupId)
            .then(() => {
              void groups?.refresh();
              router.dismissTo('/messages');
            })
            .catch(failed),
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <ChatBackdrop />
      <View style={styles.column}>
        <InfoHeader title="Group info" backTestID="members-back" fallback="/messages" />
        {state === 'loading' ? (
          <ActivityIndicator color={palette.ink} accessibilityLabel="Loading members" />
        ) : !info ? (
          <View style={styles.content}>
            <Text style={[text('body'), styles.note]}>{state === 'gone' ? 'You’re no longer in this group.' : 'Couldn’t load the members. Please try again.'}</Text>
            {state === 'failed' ? <Button title="Try again" variant="secondary" onPress={load} /> : null}
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <InfoHero
              avatar={info.iconPath ? <GroupIcon name={info.name} iconPath={info.iconPath} size={72} /> : <CoachAvatar name={info.name} url={null} size={72} />}
              title={info.name}
              titleTestID="group-name"
              sub={memberCountLabel(rows.length)}
              onSearch={() => router.push(`/messages/search/${groupId}`)}
              {...(admin ? { onChangePhoto: () => setPhotoMenu(true), onRename: () => setRenaming(true) } : null)}
            />
            <MediaCard
              count={media.count?.count ?? 0}
              more={media.count?.more ?? false}
              ready={media.status !== 'loading'}
              thumbs={media.photos.slice(0, 4).map((p) => ({ key: p.key, url: thumbUrls[p.thumbPath] }))}
              onOpen={() => router.push(`/messages/media/${groupId}`)}
            />
            <SettingsGroup title="Members" maxScale={TITLE_MAX_SCALE}>
              {rows.map((r, i) => (
                <Pressable
                  key={r.userId}
                  testID="group-member"
                  disabled={!r.opensCard}
                  accessibilityRole={r.opensCard ? 'button' : 'text'}
                  accessibilityLabel={r.isCoach ? `${r.label}, Coach` : r.isAdmin ? `${r.label}, Admin` : r.label}
                  accessibilityHint={r.opensCard ? 'Opens the profile' : undefined}
                  onPress={() => setCardFor({ id: r.userId, name: r.name, avatarUrl: avatarOf(r) })}
                  style={({ pressed }) => [styles.member, pressed && styles.pressed]}
                >
                  <AccentRing width={1} darkOnly>
                    <CoachAvatar name={r.name} url={avatarOf(r)} size={36} self={r.self} />
                  </AccentRing>
                  <View style={styles.memberText}>
                    <Text style={[text('body'), styles.memberName]} numberOfLines={1} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{r.label}</Text>
                    {r.isCoach ? <CoachBadge maxScale={TITLE_MAX_SCALE} /> : r.isAdmin ? <AdminBadge maxScale={TITLE_MAX_SCALE} /> : null}
                  </View>
                  {i < rows.length - 1 ? <Divider inset={space[3]} /> : null}
                </Pressable>
              ))}
            </SettingsGroup>
            {info.archived ? null : (
              <SettingsGroup title="Notifications" maxScale={TITLE_MAX_SCALE}>
                <View style={styles.switchRow}>
                  <SwitchRow
                    testID={muted ? 'group-unmute' : 'group-mute'}
                    label="Mute notifications"
                    note={muted ? 'Notifications for this group are muted.' : null}
                    on={muted}
                    onToggle={() => (muted ? mute('off') : setMuting(true))}
                    last
                  />
                </View>
              </SettingsGroup>
            )}
            <Pressable
              testID="group-leave"
              accessibilityRole="button"
              accessibilityLabel="Leave group"
              onPress={leave}
              style={({ pressed }) => [styles.leave, lift(), pressed && styles.pressed]}
            >
              <Text style={[text('sectionHeading'), { color: colors.danger }]}>Leave group</Text>
            </Pressable>
          </ScrollView>
        )}
        {community && me ? <ProfileCardSheet person={cardFor} communityId={community.id} me={me} onClose={() => setCardFor(null)} /> : null}
        <ChoiceSheet
          title={photoMenu ? 'Group picture' : null}
          choices={[
            { label: info?.iconPath ? 'Choose a new photo' : 'Choose a photo', testID: 'group-photo-choose', icon: 'image', onPress: choosePhoto },
            ...(info?.iconPath ? [{ label: 'Remove picture', testID: 'group-photo-remove', icon: 'bin' as const, destructive: true, onPress: () => { setPhotoMenu(false); setRemovingPhoto(true); } }] : []),
          ]}
          onClose={() => setPhotoMenu(false)}
        />
        <DeleteAsk accent title="Remove the group picture?" button="Remove picture" line={removingPhoto ? 'The group shows its initials instead.' : null} busy={busy} onDelete={removePhoto} onClose={() => setRemovingPhoto(false)} />
        <GroupNameAsk initial={renaming ? (info?.name ?? '') : null} busy={busy} onSave={saveName} onClose={() => setRenaming(false)} />
        {/* Always mounted: the chosen mute runs once the menu has gone (iOS), which an unmounted menu never reports. */}
        <ChoiceSheet
          title={muting ? 'Mute notifications' : null}
          choices={MUTES.map((m) => ({ label: m.label, testID: `mute-${m.choice}`, onPress: () => mute(m.choice) }))}
          onClose={() => setMuting(false)}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  content: { padding: space[4], gap: space[3] },
  member: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingHorizontal: space[3], paddingVertical: space[2] },
  memberText: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  memberName: { flexShrink: 1 },
  switchRow: { paddingHorizontal: space[3] },
  leave: { alignItems: 'center', justifyContent: 'center', minHeight: 48, padding: space[3], borderRadius: 16, backgroundColor: palette.card },
  pressed: { opacity: pressedOpacity },
  note: { textAlign: 'center', padding: space[2] },
});
