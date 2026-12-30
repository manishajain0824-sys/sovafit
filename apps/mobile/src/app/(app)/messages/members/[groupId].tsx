import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isMuted, muteUntil, type MuteChoice } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { useSignedUrls } from '@/components/community/parts';
import { CoachBadge } from '@/components/community/post-item';
import { ProfileCardSheet, type CardPerson } from '@/components/community/profile-card-sheet';
import { ChoiceSheet } from '@/components/community/sheets';
import { GroupIcon } from '@/components/messages/group-icon';
import { SwitchRow } from '@/components/metrics/parts';
import { SettingsGroup } from '@/components/settings/settings-list';
import { Button } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { BackButton } from '@/components/ui/nav-buttons';
import { avatarThumb } from '@/lib/community-media';
import { memberCountLabel, memberRows, type MemberRow } from '@/lib/group-logic';
import { leaveGroup, loadGroup, setGroupMute, type GroupInfo } from '@/lib/groups-api';
import { useCommunity } from '@/lib/use-community';
import { useGroups } from '@/lib/use-groups';
import { palette, pressedOpacity, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const MUTES: { choice: MuteChoice; label: string }[] = [
  { choice: '1h', label: 'Mute for 1 hour' },
  { choice: '8h', label: 'Mute for 8 hours' },
  { choice: 'forever', label: 'Mute until I turn it on' },
];

/** Who is in the group, its notifications, and leaving it. */
export default function GroupMembers() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { text, lift, colors } = useTheme();
  const router = useRouter();
  const groups = useGroups();
  const me = groups?.me ?? null;
  const [info, setInfo] = useState<GroupInfo | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'gone' | 'failed'>('loading');
  const [muting, setMuting] = useState(false);
  const { community, blocked } = useCommunity();
  const [cardFor, setCardFor] = useState<CardPerson | null>(null);
  const rows = useMemo(() => memberRows(info?.members ?? [], me ?? '', blocked, community !== null), [info, me, blocked, community]);
  // The same photo links Community makes (the small thumbnail), for the list and the card.
  const avatarPaths = useMemo(() => rows.flatMap((r) => (r.avatarPath ? [avatarThumb(r.avatarPath)] : [])), [rows]);
  const avatars = useSignedUrls('avatars', avatarPaths);
  const avatarOf = (r: MemberRow) => (r.avatarPath ? (avatars[avatarThumb(r.avatarPath)] ?? null) : null);

  const load = useCallback(() => {
    if (!me) return;
    loadGroup(groupId, me)
      .then((g) => {
        setInfo(g);
        setState(g ? 'ready' : 'gone');
      })
      .catch(() => setState((s) => (s === 'loading' ? 'failed' : s)));
  }, [groupId, me]);
  useFocusEffect(load);

  const failed = (e: unknown) => Alert.alert(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
  const muted = info ? isMuted(info.mutedUntil, new Date()) : false;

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
      <View style={styles.column}>
        <View style={styles.header}>
          <BackButton testID="members-back" accessibilityLabel="Back" fallback="/messages" />
          <Text accessibilityRole="header" style={[text('sectionHeading'), styles.title]} maxFontSizeMultiplier={TITLE_MAX_SCALE} numberOfLines={1}>Group info</Text>
        </View>
        {state === 'loading' ? (
          <ActivityIndicator color={palette.ink} accessibilityLabel="Loading members" />
        ) : !info ? (
          <View style={styles.content}>
            <Text style={[text('body'), styles.note]}>{state === 'gone' ? 'You’re no longer in this group.' : 'Couldn’t load the members. Please try again.'}</Text>
            {state === 'failed' ? <Button title="Try again" variant="secondary" onPress={load} /> : null}
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.hero}>
              <GroupIcon name={info.name} iconPath={info.iconPath} size={72} />
              <Text style={[text('screenTitle'), styles.centerText]} maxFontSizeMultiplier={TITLE_MAX_SCALE} testID="group-name">{info.name}</Text>
              <Text style={text('caption')} testID="group-member-count">{memberCountLabel(rows.length)}</Text>
            </View>
            <SettingsGroup title="Members">
              {rows.map((r, i) => (
                <Pressable
                  key={r.userId}
                  testID="group-member"
                  disabled={!r.opensCard}
                  accessibilityRole={r.opensCard ? 'button' : 'text'}
                  accessibilityLabel={r.isCoach ? `${r.label}, Coach` : r.label}
                  accessibilityHint={r.opensCard ? 'Opens the profile' : undefined}
                  onPress={() => setCardFor({ id: r.userId, name: r.name, avatarUrl: avatarOf(r) })}
                  style={({ pressed }) => [styles.member, pressed && styles.pressed]}
                >
                  <CoachAvatar name={r.name} url={avatarOf(r)} size={36} self={r.self} />
                  <View style={styles.memberText}>
                    <Text style={[text('body'), styles.memberName]}>{r.label}</Text>
                    {r.isCoach ? <CoachBadge /> : null}
                  </View>
                  {i < rows.length - 1 ? <Divider inset={space[3]} /> : null}
                </Pressable>
              ))}
            </SettingsGroup>
            {info.archived ? null : (
              <SettingsGroup title="Notifications">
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
  header: { flexDirection: 'row', alignItems: 'center', gap: space[2.5], paddingHorizontal: space[4], paddingVertical: space[2] },
  title: { flex: 1 },
  content: { padding: space[4], gap: space[3] },
  hero: { alignItems: 'center', gap: space[1] },
  centerText: { textAlign: 'center' },
  member: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, paddingHorizontal: space[3], paddingVertical: space[2] },
  memberText: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  memberName: { flexShrink: 1 },
  switchRow: { paddingHorizontal: space[3] },
  leave: { alignItems: 'center', justifyContent: 'center', minHeight: 48, padding: space[3], borderRadius: 16, backgroundColor: palette.card },
  pressed: { opacity: pressedOpacity },
  note: { textAlign: 'center', padding: space[2] },
});
