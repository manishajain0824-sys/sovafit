// Logger v2: the History sheet (approved mock-up v16; Luis's reference, 1 Dec 2026), from the History | Notes bar. A
// small title ("Last session", "2 sessions ago") with the date and workout; a chart (weight bars on the left scale,
// reps as a line on the right, the top set highlighted); the sets in the Sets card style (drops as ↓, BW / "BW +25"),
// the top set marked, the total and the top set's trend; both notes from that day; a sideways swipe through the last
// few sessions, with dots; and "Use these numbers". The sheet is only as tall as its content, and scrolls
// up and down (header, dots and button pinned) when the content is taller than the screen under the status bar.
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { kgToInput, weightUnitOf, type UnitsLike } from '@caltracker/shared';
import Svg, { Circle, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { CloseButton } from '@/components/ui/nav-buttons';
import type { SheetPage } from '@/lib/past-sessions';
import { headingSize } from '../../lib/heading-size';
import { historyChart } from '@/lib/logger-v2-chart';
import { fontFamilyFor } from '@/theme/fonts';
import { contentMaxWidth, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { bottomSheetStyle, formNoteBox } from '../ui/painter-logger';
import { painterCardStyle } from '../ui/painter-style';

const MAX_FONT_SCALE = logMaxFontScale(1.4);
const SET_COLUMN = 32;
const BEST_COLUMN = 64;

/** Room kept above the sheet for the status bar / Dynamic Island, so a tall sheet stops under it, not behind it. */
export function backdropClearance(topInset: number): number {
  return Math.max(0, topInset);
}

/** The tallest the sheet may be: the window under the status bar / Dynamic Island. Taller content scrolls inside it. */
export function sheetMaxHeight(windowHeight: number, topInset: number): number {
  return Math.max(0, windowHeight - backdropClearance(topInset));
}

/** One session's chart: weight bars (left scale), reps line (right scale), the top set's bar in the accent. */
function HistoryChart({ page, bodyweight, units, width }: { page: SheetPage; bodyweight: boolean; units: UnitsLike; width: number }) {
  const assisted = page.summary.assisted === true;
  const top = page.summary.rows.findIndex((r) => r.best);
  const c = historyChart(page.sets, (kg) => kgToInput(kg, weightUnitOf(units)), bodyweight, top >= 0 ? top : null);
  if (!c) return null;
  const h = (width * c.height) / c.width;
  const font = { fontSize: 10, fontFamily: fontFamilyFor('sans', 700) };
  return (
    <View testID="history-chart" accessible accessibilityRole="image" accessibilityLabel={assisted ? 'Help per set as bars, reps as a line' : 'Weight per set as bars, reps as a line'}>
      <View style={[styles.legend, { gap: 12 }]} importantForAccessibility="no-hide-descendants">
        {c.hasWeight ? (
          <View style={styles.legendItem}>
            <View style={[styles.swatch, styles.swatchBar]} />
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.legendText}>{assisted ? `${weightUnitOf(units)} assist` : bodyweight ? `Added weight (${weightUnitOf(units)})` : `Weight (${weightUnitOf(units)})`}</Text>
          </View>
        ) : null}
        <View style={styles.legendItem}>
          <View style={[styles.swatch, styles.swatchLine]} />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={styles.legendText}>Reps</Text>
        </View>
      </View>
      <Svg width={width} height={h} viewBox={`0 0 ${c.width} ${c.height}`}>
        {c.weightTicks.map((t, i) => (
          <Line key={`g${i}`} x1={c.left} x2={c.right} y1={t.y} y2={t.y} stroke={palette.divider} strokeWidth={1} />
        ))}
        {c.weightTicks.map((t, i) => (
          <SvgText key={`w${i}`} x={c.left - 6} y={t.y + 4} textAnchor="end" fill={palette.text2} {...font}>
            {t.label}
          </SvgText>
        ))}
        {c.repsTicks.map((t, i) => (
          <SvgText key={`r${i}`} x={c.right + 6} y={t.y + 4} fill={palette.text2} {...font}>
            {t.label}
          </SvgText>
        ))}
        {c.bars.map((b, i) => (
          <Rect key={`b${i}`} x={b.x - c.barWidth / 2} y={b.y} width={c.barWidth} height={b.height} rx={5} fill={b.top ? palette.primary : palette.fill} />
        ))}
        {c.bars.map((b, i) => (
          <SvgText key={`l${i}`} x={b.x} y={b.height > 24 ? c.base - 8 : b.y - 5} textAnchor="middle" fill={b.top && b.height > 24 ? palette.onPrimary : palette.text} {...font}>
            {b.label}
          </SvgText>
        ))}
        {c.bars.map((b, i) => (
          <SvgText key={`u${i}`} x={b.x} y={c.height - 5} textAnchor="middle" fill={palette.text2} {...font}>
            {b.under}
          </SvgText>
        ))}
        <Polyline points={c.bars.map((b) => `${b.x},${b.repsY}`).join(' ')} fill="none" stroke={palette.text} strokeWidth={2} />
        {c.bars.map((b, i) => (
          <Circle key={`d${i}`} cx={b.x} cy={b.repsY} r={4} fill={palette.text} />
        ))}
        {c.bars.map((b, i) =>
          b.reps === null ? null : (
            <SvgText key={`n${i}`} x={b.x + 7} y={b.repsY - 7} fill={palette.text} {...font}>
              {String(b.reps)}
            </SvgText>
          ),
        )}
      </Svg>
    </View>
  );
}

function SessionCard({ page, exerciseName, bodyweight, units, width }: { page: SheetPage; exerciseName: string; bodyweight: boolean; units: UnitsLike; width: number }) {
  const { logText: text, space, radius, scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  // An assisted exercise (the weight is help): LB ASSIST, and SET, LB ASSIST and REPS share one size (owner, 30 Nov).
  const assisted = page.summary.assisted === true;
  const [headingBox, setHeadingBox] = useState(0);
  const sharedSize = assisted ? headingSize(['SET', 'LB ASSIST', 'REPS'], { set: SET_COLUMN, box: headingBox }, text('caption').fontSize ?? 12, Math.min(fontScale, MAX_FONT_SCALE)) : null;
  const headingStyle = sharedSize !== null ? { fontSize: sharedSize } : null;
  // A "top set" among one set says nothing.
  const showBest = page.summary.rows.filter((r) => r.tag !== 'W').length > 1;
  const loadHeading = assisted ? `${weightUnitOf(units).toUpperCase()} ASSIST` : bodyweight ? `+${weightUnitOf(units).toUpperCase()}` : weightUnitOf(units).toUpperCase();
  return (
    <View style={{ width, gap: space[3] }}>
      <View style={[painterCardStyle('l1', scheme), { borderRadius: radius.card, padding: space[3], gap: space[1] }]}>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={2} style={[text('body'), styles.cardTitle]}>
          {exerciseName}
        </Text>
        {page.amrap && page.sets.length === 0 ? null : (
          <>
            <HistoryChart page={page} bodyweight={bodyweight} units={units} width={width - 2 * space[3]} />
            <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.row, { marginTop: space[1] }]}>
              <Text maxFontSizeMultiplier={assisted ? MAX_FONT_SCALE : undefined} numberOfLines={assisted ? 1 : undefined} style={[text('caption'), styles.heading, headingStyle, styles.setCol]}>SET</Text>
              <Text maxFontSizeMultiplier={assisted ? MAX_FONT_SCALE : undefined} numberOfLines={assisted ? 1 : undefined} onLayout={assisted ? (e) => setHeadingBox(Math.round(e.nativeEvent.layout.width)) : undefined} style={[text('caption'), styles.heading, headingStyle, styles.flex]}>{loadHeading}</Text>
              <Text maxFontSizeMultiplier={assisted ? MAX_FONT_SCALE : undefined} numberOfLines={assisted ? 1 : undefined} style={[text('caption'), styles.heading, headingStyle, styles.flex]}>REPS</Text>
              <View style={styles.bestCol} />
            </View>
            {page.summary.rows.map((r, i) => (
              <View
                key={i}
                accessible
                accessibilityLabel={`${r.tag === '↓' ? 'Drop set' : r.tag === 'W' ? 'Warm-up' : `Set ${r.tag}`}: ${r.load === '–' ? '' : `${r.load} ${bodyweight ? '' : weightUnitOf(units)}${assisted ? ' assist' : ''}, `}${r.reps} reps${showBest && r.best ? ', top set' : ''}`}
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
                  {showBest && r.best ? 'Top set' : ''}
                </Text>
              </View>
            ))}
          </>
        )}
        {page.amrap?.map((a, i) => (
          <View key={i} accessible testID="history-amrap" style={[styles.summary, { paddingTop: space[2], paddingHorizontal: space[1] }]}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]}>
              {a.label}
            </Text>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.strong]}>
              {a.text}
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
              <Text testID="history-trend" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), page.trend.dir === 'up' ? styles.up : styles.soft, assisted && styles.trendWraps]}>
                {page.trend.text}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
      {page.notes.map((n, i) => (
        <View key={i} style={[formNoteBox(scheme).box, { borderRadius: 14, paddingVertical: space[2], paddingHorizontal: space[3] }]}>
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

export function HistorySheet({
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
  units: UnitsLike;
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
  const { logText: text, space, radius, bigLabel, scheme } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const width = Math.min(windowWidth, contentMaxWidth) - 2 * space[4];
  const at = Math.min(index, Math.max(0, pages.length - 1));
  const page = pages[at];
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width)));
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onShow={() => setIndex(0)}
      // Only the grab-bar strip: a drag down on the sessions scrolls them.
      dragToDismiss="handle"
      sheetStyle={[styles.sheet, bottomSheetStyle(scheme), { maxHeight: sheetMaxHeight(windowHeight, insets.top), borderTopLeftRadius: radius.card + 2, borderTopRightRadius: radius.card + 2 }]}
    >
      <View testID="history-sheet" style={[styles.column, { paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: space[3], gap: space[3] }]}>
        <View style={styles.handle} />
        <View style={[styles.head, { gap: space[2] }]}>
          <View style={styles.flex}>
            <Text testID="history-title" accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.title]}>
              {page ? page.title : 'History'}
            </Text>
            <Text testID="history-when" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]}>
              {page ? page.when : exerciseName}
            </Text>
          </View>
          <CloseButton testID="history-close" onPress={onClose} />
        </View>
        {pages.length === 0 ? (
          <Text style={[text('body'), styles.soft]}>{loading ? 'Loading…' : 'First time. Your numbers will show here next time.'}</Text>
        ) : (
          <>
            <ScrollView testID="history-scroll" style={styles.tall} showsVerticalScrollIndicator={false}>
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
            </ScrollView>
            {pages.length > 1 ? (
              <View testID="history-dots" accessibilityLabel={`Session ${at + 1} of ${pages.length}`} style={[styles.dots, { gap: 6 }]}>
                {pages.map((_, i) => (
                  <View key={i} style={[styles.dot, i === at && styles.dotOn]} />
                ))}
              </View>
            ) : null}
            {canUse && page.sets.length > 0 ? (
              <Pressable
                testID="history-use"
                onPress={() => onUse(at)}
                accessibilityRole="button"
                accessibilityHint="Fills today's sets not yet ticked with these numbers, in order. Undo puts them back."
                style={({ pressed }) => [styles.use, { borderRadius: radius.pill }, pressed && { opacity: pressedOpacity }]}
              >
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('button'), styles.onPrimary, bigLabel()]}>
                  Use these numbers
                </Text>
              </Pressable>
            ) : null}
            {note ? (
              <Text testID="history-note" accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft, styles.centre]}>
                {note}
              </Text>
            ) : null}
          </>
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  // A hairline edge: in Dark the sheet is the same colour as the dimmed page and its top edge vanished (Fable review).
  sheet: { backgroundColor: sheetFill, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.divider },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', flexShrink: 1 },
  // Short sheets stay as tall as their content; tall ones shrink this and scroll, with the header, dots and button pinned.
  tall: { flexGrow: 0, flexShrink: 1 },
  handle: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: palette.divider },
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  title: { color: palette.text },
  soft: { color: palette.text2 },
  /** An assisted exercise's longer trend line ("Top set: 10 lb more help than Thu 17 Dec") wraps to two lines rather than being cut. */
  trendWraps: { flexShrink: 1, textAlign: 'right' },
  centre: { textAlign: 'center' },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  up: { color: palette.successText, fontFamily: fontFamilyFor('sans', 700) },
  flex: { flex: 1 },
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
  noteWho: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  noteText: { color: palette.text },
  dots: { flexDirection: 'row', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.divider },
  legend: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { color: palette.text2, fontSize: 11, fontFamily: fontFamilyFor('sans', 700) },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  swatchBar: { backgroundColor: palette.primary },
  swatchLine: { height: 3, backgroundColor: palette.text },
  dotOn: { width: 18, backgroundColor: palette.text },
  use: { minHeight: 50, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
  onPrimary: { color: palette.onPrimary },
});
