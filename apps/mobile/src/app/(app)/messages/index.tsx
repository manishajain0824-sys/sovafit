import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { badgeLabel } from '@caltracker/shared';
import { GroupIcon } from '@/components/messages/group-icon';
import { Button } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { useGroups } from '@/lib/use-groups';
import { palette, pressedOpacity, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** The group chats I am in. The coach adds people; there is nothing to create here. */
export default function GroupList() {
  const { text, lift } = useTheme();
  const router = useRouter();
  const state = useGroups();
  const refresh = state?.refresh;
  useFocusEffect(
    useCallback(() => {
      void refresh?.();
    }, [refresh]),
  );
  const groups = state?.groups ?? null;

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <View style={styles.column}>
        <View style={styles.header}>
          <BackButton testID="groups-back" accessibilityLabel="Back" fallback="/today" />
          <Text accessibilityRole="header" style={text('sectionHeading')}>Group chats</Text>
        </View>
        {groups === null ? (
          <View style={styles.center}>
            {state?.failed ? (
              <>
                <Text style={text('body')}>Couldn’t load your group chats.</Text>
                <Button title="Try again" variant="secondary" onPress={() => void refresh?.()} />
              </>
            ) : (
              <ActivityIndicator color={palette.ink} accessibilityLabel="Loading group chats" />
            )}
          </View>
        ) : (
          <FlatList
            testID="group-list"
            data={groups}
            keyExtractor={(g) => g.id}
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={false} onRefresh={() => void refresh?.()} />}
            ListEmptyComponent={<Text style={[text('body'), styles.empty]}>No group chats yet. Your coach can add you to one.</Text>}
            renderItem={({ item: g }) => {
              const unread = badgeLabel(g.unread);
              return (
                <Pressable
                  testID="group-row"
                  accessibilityRole="button"
                  accessibilityLabel={[g.name, unread ? `${g.unread} unread` : '', g.archived ? 'Archived' : '', g.preview].filter(Boolean).join(', ')}
                  onPress={() => router.push(`/messages/group/${g.id}`)}
                  style={({ pressed }) => [styles.row, lift(), pressed && { opacity: pressedOpacity }]}
                >
                  <GroupIcon name={g.name} iconPath={g.iconPath} />
                  <View style={styles.rowText}>
                    <Text style={text('sectionHeading')} numberOfLines={1}>{g.name}</Text>
                    <Text style={[text('body'), styles.preview]} numberOfLines={1}>
                      {g.archived ? 'Archived' : g.preview || 'No messages yet'}
                    </Text>
                  </View>
                  {unread ? (
                    <View style={styles.badge}>
                      <Text style={[text('caption'), styles.badgeText]}>{unread}</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            }}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[2.5], paddingHorizontal: space[4], paddingVertical: space[2] },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[3], padding: space[6] },
  list: { paddingHorizontal: space[4], paddingVertical: space[3], gap: space[3] },
  empty: { textAlign: 'center', padding: space[6] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[4], borderRadius: 20, backgroundColor: palette.card, minHeight: 48 },
  rowText: { flex: 1, gap: space[1] },
  preview: { color: palette.text2 },
  badge: { minWidth: 24, minHeight: 24, paddingVertical: 2, borderRadius: 12, paddingHorizontal: space[2], alignItems: 'center', justifyContent: 'center', backgroundColor: palette.ink },
  badgeText: { color: palette.bg },
});
