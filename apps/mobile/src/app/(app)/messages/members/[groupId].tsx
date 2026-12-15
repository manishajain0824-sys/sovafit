import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isMuted, muteUntil, type MuteChoice } from '@caltracker/shared';
import { ChoiceSheet } from '@/components/community/sheets';
import { Button } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { senderName } from '@/lib/group-logic';
import { leaveGroup, loadGroup, setGroupMute, type GroupInfo } from '@/lib/groups-api';
import { useGroups } from '@/lib/use-groups';
import { palette, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const MUTES: { choice: MuteChoice; label: string }[] = [
  { choice: '1h', label: 'Mute for 1 hour' },
  { choice: '8h', label: 'Mute for 8 hours' },
  { choice: 'forever', label: 'Mute until I turn it on' },
];

/** Who is in the group, its notifications, and leaving it. */
export default function GroupMembers() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { text, lift } = useTheme();
  const router = useRouter();
  const groups = useGroups();
  const me = groups?.me ?? null;
  const [info, setInfo] = useState<GroupInfo | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'gone' | 'failed'>('loading');
  const [muting, setMuting] = useState(false);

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
    Alert.alert('Leave this group?', 'You won’t see its messages any more. Your coach can add you again.', [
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
          <Text accessibilityRole="header" style={[text('sectionHeading'), styles.title]} numberOfLines={1}>{info?.name ?? 'Group'}</Text>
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
            <View style={[styles.card, lift()]}>
              {info.members.map((m) => (
                <Text key={m.userId} style={[text('body'), styles.member]} testID="group-member">
                  {m.userId === me ? 'You' : senderName(info.members, m.userId)}
                  {m.role === 'coach' ? ' · Coach' : ''}
                </Text>
              ))}
            </View>
            {info.archived ? null : muted ? (
              <Button testID="group-unmute" title="Turn notifications back on" variant="secondary" onPress={() => mute('off')} />
            ) : (
              <Button testID="group-mute" title="Mute notifications" variant="secondary" onPress={() => setMuting(true)} />
            )}
            {muted ? <Text style={[text('caption'), styles.note]}>Notifications for this group are muted.</Text> : null}
            <Button testID="group-leave" title="Leave group" variant="secondary" onPress={leave} />
          </ScrollView>
        )}
        {muting ? (
          <ChoiceSheet
            title="Mute notifications"
            choices={MUTES.map((m) => ({ label: m.label, testID: `mute-${m.choice}`, onPress: () => mute(m.choice) }))}
            onClose={() => setMuting(false)}
          />
        ) : null}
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
  card: { borderRadius: 20, backgroundColor: palette.card, paddingHorizontal: space[4], paddingVertical: space[2] },
  member: { paddingVertical: space[2.5] },
  note: { textAlign: 'center', padding: space[2] },
});
