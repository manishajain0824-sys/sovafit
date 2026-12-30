import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CoachAvatar } from '@/components/coach-avatar';
import { FoodInput } from '@/components/food/food-input';
import { font } from '@/components/food/food-type';
import { SearchIcon } from '@/components/food/icons';
import { GroupIcon } from '@/components/messages/group-icon';
import { Button } from '@/components/ui';
import { ChatListShapes } from '@/components/ui/loading-shapes';
import { BackButton } from '@/components/ui/nav-buttons';
import {
  buildChatRows,
  chatRowLabel,
  coachChatInput,
  emptyCopy,
  filterCounts,
  filterRows,
  searchRows,
  type ChatFilter,
  type ChatRow,
} from '@/lib/chats-list-logic';
import { isLargeText } from '@/lib/chat-format';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useGroups } from '@/lib/use-groups';
import { useMessages } from '@/lib/use-messages';
import { usePushOnce } from '@/lib/use-push-once';
import { useRefreshing } from '@/lib/use-refreshing';
import { colors, groupSpace, radius } from '@caltracker/design-tokens';
import { chatRowStyle, filterPillStyle } from '@/components/ui/painter-coach';
import { ladderText } from '@/components/ui/painter-style';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const FILTERS: { key: ChatFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'groups', label: 'Groups' },
];
const AVATAR = 48;
const GROUP_RADIUS = radius.button;

/**
 * Chats: the coach conversation and every group chat in one list (WhatsApp-style), newest activity first, with
 * All / Unread / Groups filters. Everything comes from what use-messages and use-groups already hold: opening the list
 * costs the one batched group refresh it always did, and no request per row.
 */
export default function ChatsList() {
  const { text, scheme } = useTheme();
  const c = colors[scheme];
  const push = usePushOnce();
  const state = useGroups();
  const chat = useMessages();
  const coachProfile = useCoachProfile();
  const refresh = state?.refresh;
  // Pull to refresh spins until the reload ends (audit D4).
  const pull = useRefreshing(refresh);
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [query, setQuery] = useState('');
  const { fontScale } = useWindowDimensions();
  useFocusEffect(
    useCallback(() => {
      void refresh?.();
    }, [refresh]),
  );
  const groups = state?.groups ?? null;
  const items = chat?.items;
  const unreadCoach = chat?.unread ?? 0;
  const chatMe = chat?.me ?? null;
  const profileName = coachProfile?.name;
  const profileAvatar = coachProfile?.avatarUrl ?? null;
  const timeZone = useMemo(zone, []);

  const rows = useMemo(
    () =>
      buildChatRows({
        coach: chat ? coachChatInput(items ?? [], profileName === undefined ? null : { name: profileName, avatarUrl: profileAvatar }, unreadCoach, chatMe) : null,
        groups: groups ?? [],
        now: new Date().toISOString(),
        timeZone,
      }),
    [chat, items, profileName, profileAvatar, unreadCoach, chatMe, groups, timeZone],
  );
  const counts = filterCounts(rows);
  const shown = searchRows(filterRows(rows, filter), query);
  const loading = groups === null && !state?.failed;

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <View style={styles.column}>
        <View style={styles.header}>
          <BackButton testID="groups-back" accessibilityLabel="Back" fallback="/today" />
        </View>
        <Text accessibilityRole="header" style={[ladderText('pageTitle', scheme), styles.title]}>Chats</Text>
        {/* The house search field (as on Recipes): narrows by name what the phone already holds. */}
        <View style={styles.search}>
          <SearchIcon />
          <FoodInput
            value={query}
            onChangeText={setQuery}
            // The longer words are cut off at the largest text; a screen reader still gets them.
            placeholder={isLargeText(fontScale) ? 'Search' : 'Search chats'}
            accessibilityLabel="Search chats"
            testID="chats-search"
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            wrapStyle={styles.searchWrap}
            style={[font(500, 16), styles.input]}
          />
        </View>
        <View style={styles.filters} accessibilityRole="tablist">
          {FILTERS.map((f) => {
            const on = filter === f.key;
            const count = f.key === 'unread' ? counts.unread : f.key === 'groups' ? counts.groups : 0;
            return (
              <Pressable
                key={f.key}
                testID={`chats-filter-${f.key}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={count > 0 ? `${f.label}, ${count}` : f.label}
                onPress={() => setFilter(f.key)}
                hitSlop={{ top: 6, bottom: 6 }}
                style={({ pressed }) => [
                  styles.pill,
                  filterPillStyle(on, scheme).face,
                  pressed && { opacity: pressedOpacity },
                ]}
              >
                <Text style={[styles.pillText, filterPillStyle(on, scheme).label]}>{f.label}</Text>
                {count > 0 ? <Text style={[styles.pillText, { color: c.accentText }]}>{count}</Text> : null}
              </Pressable>
            );
          })}
        </View>
        {loading ? (
          <ChatListShapes />
        ) : (
          <FlatList
            testID="chat-list"
            data={shown}
            keyExtractor={(r) => `${r.kind}:${r.id}`}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={palette.ink} />}
            ListHeaderComponent={
              <>
                {state?.failed && groups === null ? (
                  <View style={styles.failed}>
                    <Text style={text('body')}>Couldn’t load your group chats.</Text>
                    <Button title="Try again" variant="secondary" onPress={() => void refresh?.()} />
                  </View>
                ) : null}
              </>
            }
            ListEmptyComponent={<Text testID="chat-list-empty" style={[text('body'), styles.empty]}>{emptyCopy(filter, query)}</Text>}
            renderItem={({ item }) => <Row row={item} onOpen={() => push(item.href)} />}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

function Row({ row, onOpen }: { row: ChatRow; onOpen: () => void }) {
  const { scheme } = useTheme();
  const c = colors[scheme];
  const unread = row.unread > 0;
  // At the largest text a name beside the time is cut to "S...": the name gets two lines and the time goes under it.
  const large = isLargeText(useWindowDimensions().fontScale);
  return (
    <Pressable
      testID={row.kind === 'coach' ? 'chat-row-coach' : 'group-row'}
      accessibilityRole="button"
      accessibilityLabel={chatRowLabel(row)}
      onPress={onOpen}
      style={({ pressed }) => [styles.row, chatRowStyle(scheme), pressed && { opacity: pressedOpacity }]}
    >
      {row.kind === 'coach' ? (
        <CoachAvatar name={row.name} url={row.avatarUrl} size={AVATAR} />
      ) : (
        <GroupIcon name={row.name} iconPath={row.iconPath} size={AVATAR} radius={GROUP_RADIUS} />
      )}
      <View style={styles.textCol}>
        <View style={[styles.line, large && styles.lineStacked]}>
          <Text style={[ladderText('cardTitle', scheme), !large && styles.name, { color: c.text }]} numberOfLines={large ? 2 : 1}>{row.name}</Text>
          <Text style={[ladderText('meta', scheme), { color: unread ? c.accentText : c.text2 }, unread && styles.timeUnread]} numberOfLines={1}>{row.timeLabel}</Text>
        </View>
        <View style={styles.line}>
          <Text style={[ladderText('secondary', scheme), styles.preview, { color: c.text2 }]} numberOfLines={1}>{row.preview}</Text>
          {unread ? (
            <View style={[styles.badge, { backgroundColor: c.primary }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={[styles.badgeText, { color: c.onPrimary }]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{row.unreadLabel}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space[4], paddingVertical: space[2] },
  title: { paddingHorizontal: space[4], paddingBottom: space[3] },
  search: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48, marginHorizontal: space[4], marginBottom: space[3], paddingHorizontal: space[3], borderRadius: 14, borderWidth: 1.5, borderColor: palette.line },
  searchWrap: { flex: 1 },
  input: { minHeight: 44, color: palette.text },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], paddingHorizontal: space[4], paddingBottom: space[3] },
  pill: { flexDirection: 'row', alignItems: 'center', gap: space[1], minHeight: 36, paddingHorizontal: space[3.5], borderRadius: radius.pill },
  pillText: { fontSize: 14, fontFamily: fontFamilyFor('sans', 800) },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  failed: { alignItems: 'center', gap: space[3], padding: space[6] },
  list: { gap: groupSpace.betweenCards, paddingBottom: space[6] },
  empty: { textAlign: 'center', padding: space[6], color: palette.text2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], marginHorizontal: space[4], paddingHorizontal: space[3], minHeight: 72 },
  textCol: { flex: 1, minWidth: 0, justifyContent: 'center', gap: space[1], paddingVertical: space[2.5] },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  name: { flex: 1 },
  lineStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 0 },
  timeUnread: { fontFamily: fontFamilyFor('sans', 800) },
  preview: { flex: 1 },
  badge: { minWidth: 20, minHeight: 20, paddingHorizontal: 6, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontFamily: fontFamilyFor('sans', 800) },
});
