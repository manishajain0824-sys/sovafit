// Search in one chat (drawing 2026-12-30, 2-search): the field in the header, then the matching messages, newest
// first, the words found underlined. A tap opens the chat at that message.
import { selectionProps } from '../../theme/selection';
import { useMemo, useRef, type ComponentRef, type ReactNode } from 'react';
import { useOnReturn } from '@/lib/use-on-return';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { highlightParts, resultCountLabel, resultDateLabel, searchSnippet } from '@caltracker/shared';
import { CoachAvatar } from '@/components/coach-avatar';
import { font } from '@/components/food/food-type';
import { SearchIcon } from '@/components/food/icons';
import { CloseIcon } from '@/components/ui/icons';
import { Card } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import type { ChatRef, SearchRow } from '@/lib/chat-search-api';
import { useChatSearch } from '@/lib/use-chat-search';
import { palette, pressedOpacity, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { AccentRing, EmptyCard } from './chat-info';
import { ChatBackdrop } from './chat-look';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export function ChatSearchView({ chat, me, nameOf, fallback, onOpen }: { chat: ChatRef | null; me: string; nameOf: (senderId: string) => string; fallback: string; onOpen: (messageId: string) => void }) {
  const { colors, text } = useTheme();
  const search = useChatSearch(chat);
  useOnReturn(search.again);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const timeZone = useMemo(zone, []);
  const now = new Date().toISOString();
  const who = (r: SearchRow) => (r.sender_id === me ? 'You' : nameOf(r.sender_id));

  let body: ReactNode = null;
  if (search.status === 'idle') body = <EmptyCard icon="search" title="Search this chat" line="Type a word from a message." testID="search-start" />;
  else if (search.status === 'failed') body = <EmptyCard icon="search" title="Couldn’t search" line="Check your connection and try again." testID="search-failed" />;
  else if (search.status === 'loading' && search.rows.length === 0) body = <ActivityIndicator color={palette.ink} accessibilityLabel="Searching" />;
  else if (search.rows.length === 0) body = <EmptyCard icon="search" title="No messages found" line="Try another word." testID="search-none" />;

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
      <ChatBackdrop />
      <View style={styles.column}>
        <View style={styles.header}>
          <BackButton testID="search-back" accessibilityLabel="Back" fallback={fallback} />
          <View style={[styles.field, { borderColor: colors.selectedEdge, backgroundColor: colors.card }]}>
            <SearchIcon size={16} />
            <TextInput
              maxFontSizeMultiplier={TITLE_MAX_SCALE}
              ref={input}
              testID="search-input"
              value={search.query}
              onChangeText={search.setQuery}
              placeholder="Search messages"
              placeholderTextColor={colors.text2}
              cursorColor={colors.selectedEdge}
              selectionColor={colors.selectedEdge}
              {...selectionProps}
              accessibilityLabel="Search messages"
              autoFocus
              autoCorrect={false}
              returnKeyType="search"
              style={[font(500, 16), styles.input, { color: colors.text }]}
            />
            {search.query ? (
              <Pressable
                testID="search-clear"
                accessibilityRole="button"
                accessibilityLabel="Clear"
                hitSlop={12}
                onPress={() => {
                  search.setQuery('');
                  input.current?.focus();
                }}
              >
                <CloseIcon size={12} color={colors.text} />
              </Pressable>
            ) : null}
          </View>
        </View>
        {body ? (
          <View style={styles.middle}>{body}</View>
        ) : (
          <ScrollView
            testID="search-results"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.list}
            scrollEventThrottle={200}
            onScroll={({ nativeEvent: e }) => {
              // Near the end: the next page.
              if (e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 400) void search.loadMore();
            }}
          >
            <Text style={[font(800, 12), styles.count, { color: colors.text2 }]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE} testID="search-count">{resultCountLabel(search.rows.length, search.more).toUpperCase()}</Text>
            <Card variant="l1" style={styles.card}>
              {search.rows.map((r, index) => (
                <Pressable
                  key={r.id}
                  testID="search-result"
                  accessibilityRole="button"
                  accessibilityLabel={`${who(r)}, ${resultDateLabel(r.created_at, now, timeZone)}: ${r.body}`}
                  accessibilityHint="Opens the chat at this message"
                  onPress={() => onOpen(r.id)}
                  style={({ pressed }) => [styles.row, index > 0 && { borderTopColor: colors.divider, borderTopWidth: StyleSheet.hairlineWidth }, pressed && styles.pressed]}
                >
                  <AccentRing width={1} darkOnly top>
                    <CoachAvatar name={who(r)} url={null} size={32} />
                  </AccentRing>
                  <View style={styles.rowText}>
                    <View style={styles.rowTop}>
                      <Text style={[font(800, 16), styles.flex, { color: colors.text }]} numberOfLines={1} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{who(r)}</Text>
                      <Text style={text('caption')} maxFontSizeMultiplier={TITLE_MAX_SCALE}>{resultDateLabel(r.created_at, now, timeZone)}</Text>
                    </View>
                    <Text style={[font(500, 16), { color: colors.text }]} numberOfLines={3} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
                      {highlightParts(searchSnippet(r.body, search.term ?? ''), search.term ?? '').map((p, i) =>
                        p.hit ? (
                          <Text key={i} style={[font(800, 16), styles.hit, { textDecorationColor: colors.brand, backgroundColor: colors.selectedTint }]}>{p.text}</Text>
                        ) : (
                          p.text
                        ),
                      )}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </Card>
            {search.more ? <ActivityIndicator style={styles.more} color={palette.ink} accessibilityLabel="Loading more" /> : null}
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[2.5], paddingHorizontal: space[4], paddingVertical: space[2] },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44, borderWidth: 1.5, borderRadius: 999, paddingHorizontal: space[3.5] },
  input: { flex: 1, paddingVertical: space[2] },
  // High on the screen, as drawn: the keyboard covers the lower half while typing.
  middle: { flex: 1, padding: space[4], paddingTop: 96 },
  list: { padding: space[4], paddingTop: space[2] },
  count: { letterSpacing: 1, marginBottom: space[2], marginLeft: space[1] },
  card: { padding: 0, overflow: 'hidden' },
  more: { marginTop: space[4] },
  row: { flexDirection: 'row', gap: space[3], padding: space[3.5] },
  rowText: { flex: 1, gap: space[2] },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  flex: { flex: 1 },
  hit: { textDecorationLine: 'underline' },
  pressed: { opacity: pressedOpacity },
});
