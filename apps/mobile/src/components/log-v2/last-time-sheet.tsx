// Logger v2 (behind LOGGER_V2_ENABLED): the redesigned Last time sheet (owner-approved mock-up, screens g). A small
// title with the date and workout; the sets in the Sets card style (drops as ↓, BW / "BW +25"), the best set marked,
// the total and the top set's trend; both notes from that day; a sideways swipe through the last few sessions, with
// dots; and "Use these numbers". The sheet is only as tall as its content.
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Units } from '@caltracker/shared';
import { CloseButton } from '@/components/ui/nav-buttons';
import type { SheetPage } from '@/lib/past-sessions';
import { fontFamilyFor } from '@/theme/fonts';
import { contentMaxWidth, palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.4);
const SET_COLUMN = 32;
const BEST_COLUMN = 64;

function SessionCard({ page, exerciseName, bodyweight, units, width }: { page: SheetPage; exerciseName: string; bodyweight: boolean; units: Units; width: number }) {
  const { logText: text, space, radius } = useTheme();
  // A "top set" among one set says nothing.
  const showBest = page.summary.rows.filter((r) => r.tag !== 'W').length > 1;
  const loadHeading = bodyweight ? `+${units.toUpperCase()}` : units.toUpperCase();
  return (
    <View style={{ width, gap: space[3] }}>
      <View style={[styles.card, { borderRadius: radius.card, padding: space[3], gap: space[1] }]}>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={2} style={[text('body'), styles.cardTitle]}>
          {exerciseName}
        </Text>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.row, { marginTop: space[1] }]}>
          <Text style={[text('caption'), styles.heading, styles.setCol]}>SET</Text>
          <Text style={[text('caption'), styles.heading, styles.flex]}>{loadHeading}</Text>
          <Text style={[text('caption'), styles.heading, styles.flex]}>REPS</Text>
          <View style={styles.bestCol} />
        </View>
        {page.summary.rows.map((r, i) => (
          <View
            key={i}
            accessible
            accessibilityLabel={`${r.tag === '↓' ? 'Drop set' : r.tag === 'W' ? 'Warm-up' : `Set ${r.tag}`}: ${r.load === '–' ? '' : `${r.load} ${bodyweight ? '' : units}, `}${r.reps} reps${showBest && r.best ? ', top set' : ''}`}
            style={[styles.row, styles.setRow, { borderRadius: radius.input }, showBest && r.best && styles.best]}
          >
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.cell, styles.setCol]}>
              {r.tag}
            </Text>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('sectionHeading'), styles.cell, styles.flex]}>
              {r.load}
            </Text>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.cell, styles.flex]}>
              {r.reps}
            </Text>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('caption'), styles.bestText, styles.bestCol]}>
              {showBest && r.best ? 'TOP SET' : ''}
            </Text>
          </View>
        ))}
        {page.summary.total || page.trend ? (
          <View style={[styles.summary, { paddingTop: space[2], paddingHorizontal: space[1] }]}>
            {page.summary.total ? (
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]}>
                {page.summary.total.label} <Text style={styles.strong}>{page.summary.total.text}</Text>
              </Text>
            ) : (
              <View />
            )}
            {page.trend ? (
              <Text testID="last-time-trend" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), page.trend.dir === 'up' ? styles.up : styles.soft]}>
                {page.trend.text}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
      {page.notes.map((n, i) => (
        <View key={i} style={[styles.note, { borderRadius: 14, paddingVertical: space[2], paddingHorizontal: space[3] }]}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.noteWho]}>
            {n.who}
          </Text>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.noteText]}>
            {n.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function LastTimeSheet({
  visible,
  exerciseName,
  bodyweight,
  units,
  pages,
  loading,
  canUse,
  note,
  onUse,
  onClose,
}: {
  visible: boolean;
  exerciseName: string;
  bodyweight: boolean;
  units: Units;
  /** Newest first. Empty: "First time". */
  pages: SheetPage[];
  /** Older sessions are still loading (the newest shows meanwhile). */
  loading: boolean;
  /** "Use these numbers" shows (not read only, and something is still open to fill). */
  canUse: boolean;
  /** A quiet line under the button ("Nothing to fill: …"); null for none. */
  note: string | null;
  /** Fills today's open sets from the session on screen (index into pages). */
  onUse: (index: number) => void;
  onClose: () => void;
}) {
  const { logText: text, space, radius } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const width = Math.min(windowWidth, contentMaxWidth) - 2 * space[4];
  const at = Math.min(index, Math.max(0, pages.length - 1));
  const page = pages[at];
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width)));
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onShow={() => setIndex(0)}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <SafeAreaView edges={['bottom']} style={[styles.sheet, { borderTopLeftRadius: radius.card + 2, borderTopRightRadius: radius.card + 2 }]}>
        <View testID="last-time-sheet" style={[styles.column, { paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: space[3], gap: space[3] }]}>
          <View style={styles.handle} />
          <View style={[styles.head, { gap: space[2] }]}>
            <View style={styles.flex}>
              <Text testID="last-time-title" accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.title]}>
                {page ? page.title : 'Last time'}
              </Text>
              <Text testID="last-time-when" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]}>
                {page ? page.when : exerciseName}
              </Text>
            </View>
            <CloseButton testID="last-time-close" onPress={onClose} />
          </View>
          {pages.length === 0 ? (
            <Text style={[text('body'), styles.soft]}>{loading ? 'Loading…' : 'First time. Your numbers will show here next time.'}</Text>
          ) : (
            <>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={onEnd}
                style={{ width }}
                accessibilityHint={pages.length > 1 ? 'Swipe sideways for older sessions' : undefined}
              >
                {pages.map((p, i) => (
                  <SessionCard key={i} page={p} exerciseName={exerciseName} bodyweight={bodyweight} units={units} width={width} />
                ))}
              </ScrollView>
              {pages.length > 1 ? (
                <View testID="last-time-dots" accessibilityLabel={`Session ${at + 1} of ${pages.length}`} style={[styles.dots, { gap: 6 }]}>
                  {pages.map((_, i) => (
                    <View key={i} style={[styles.dot, i === at && styles.dotOn]} />
                  ))}
                </View>
              ) : null}
              {canUse ? (
                <Pressable
                  testID="last-time-use"
                  onPress={() => onUse(at)}
                  accessibilityRole="button"
                  accessibilityHint="Fills today's sets not yet ticked with these numbers, in order. Undo puts them back."
                  style={({ pressed }) => [styles.use, { borderRadius: radius.pill }, pressed && { opacity: pressedOpacity }]}
                >
                  <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('button'), styles.onPrimary]}>
                    Use these numbers
                  </Text>
                </Pressable>
              ) : null}
              {note ? (
                <Text testID="last-time-note" accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft, styles.centre]}>
                  {note}
                </Text>
              ) : null}
            </>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: palette.scrim },
  // A hairline edge: in Dark the sheet is the same colour as the dimmed page and its top edge vanished (Fable review).
  sheet: { backgroundColor: palette.bg, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.divider },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
  handle: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: palette.divider },
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  title: { color: palette.text },
  soft: { color: palette.text2 },
  centre: { textAlign: 'center' },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  up: { color: palette.successText, fontFamily: fontFamilyFor('sans', 700) },
  flex: { flex: 1 },
  card: { backgroundColor: palette.card },
  cardTitle: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  row: { flexDirection: 'row', alignItems: 'center' },
  setRow: { minHeight: 40, paddingHorizontal: 4 },
  heading: { color: palette.text2, letterSpacing: 0.8, textAlign: 'center', fontFamily: fontFamilyFor('sans', 700) },
  setCol: { width: SET_COLUMN, textAlign: 'center' },
  bestCol: { width: BEST_COLUMN, textAlign: 'right' },
  cell: { color: palette.text, textAlign: 'center', fontFamily: fontFamilyFor('sans', 800) },
  best: { backgroundColor: palette.mine },
  bestText: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 800), letterSpacing: 0.4 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  note: { backgroundColor: palette.card },
  noteWho: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  noteText: { color: palette.text },
  dots: { flexDirection: 'row', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.divider },
  dotOn: { width: 18, backgroundColor: palette.text },
  use: { minHeight: 50, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
  onPrimary: { color: palette.onPrimary },
});
