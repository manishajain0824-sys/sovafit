// A superset's sets as one table (coach advisor's board, 30 Nov): a column group per exercise under its colour dot and
// short name, one line per round with a single ✓ for the whole round. The lines come from lib/superset-table.ts; each
// box is the logger's own number box (set-table Cell), so typing, ‹ › on the keypad bar and the outline work as on
// every other page. The tag at the start of a line opens its menu (Add drop set / Delete set per exercise); a long
// press on the line no longer does (a press held in a box opened it, coach report 2026-12-08).
import type { UnitsLike } from '@caltracker/shared';
import { useContext, useEffect, useRef, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import { Dimensions, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { ExerciseDot } from '@/components/ui/exercise-dot';
import type { ExerciseModel, RowModel } from '@/lib/log-flow-model';
import { useLogLayout } from '@/lib/log-layout';
import {
  TABLE_GAP,
  TABLE_GROUP_GAP,
  TABLE_LINE_BORDER,
  TABLE_PAD,
  TABLE_TAG,
  TABLE_TAG_SLOP,
  TABLE_TICK,
  TABLE_TICK_MARGIN,
  columnLabels,
  labelFits,
  tableNumberSize,
  type TableLine,
} from '@/lib/superset-table';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { painterCardStyle } from '@/components/ui/painter-style';
import { Cell, FieldNavContext, type TableHandlers } from './set-table';

const MAX_FONT_SCALE = logMaxFontScale(1.4);
const noSubscribe = () => () => undefined;

/** One exercise's set on a line, with what the screen needs to tick it or open its menu. */
export type LineEntry = { ex: ExerciseModel; row: RowModel };

export type SupersetTableHandlers = {
  table: (ex: ExerciseModel) => TableHandlers;
  /** The line's ✓: ticks every open set on it with what its boxes show, or unticks them all when it is done. */
  onTickLine: (entries: LineEntry[], done: boolean) => void;
  /** The tag: the line's menu (no long press: a press held in a box opened it, coach report 2026-12-08). */
  onLineMenu: (title: string, entries: LineEntry[]) => void;
};

/** Keypad ‹ › order: each line takes this many slots, each exercise 3 (at most 3 exercises of at most 2 boxes). */
const NAV_SLOTS_PER_LINE = 10;
const NAV_SLOTS_PER_EXERCISE = 3;
/** Under this far from the window's bottom a line is behind the pinned Next button. */
const FOOTER_ROOM = 150;

export function SupersetSetsTable({
  page,
  exercises,
  headings,
  widths,
  lines,
  units,
  readOnly,
  recentSetId,
  handlers,
}: {
  page: number;
  exercises: ExerciseModel[];
  /** Each exercise's column headings ("LB", "REPS"). */
  headings: string[][];
  /** Each exercise's column widths (supersetTablePlan). */
  widths: number[][];
  lines: TableLine[];
  units: UnitsLike;
  readOnly: boolean;
  recentSetId: string | null;
  handlers: SupersetTableHandlers;
}) {
  const { logText: text, radius, space, scheme } = useTheme();
  const hero = painterCardStyle('hero', scheme);
  const layout = useLogLayout();
  const { fontScale } = useWindowDimensions();
  const nav = useContext(FieldNavContext);
  // Phones: the telling word over each column group ("Crossover", "Row"), never "Dumb…"; iPad has room for the name.
  const labels = layout.tablet ? exercises.map((e) => e.name) : columnLabels(exercises.map((e) => e.name));
  // On open, the round being logged scrolls into view above the Next button (an iPhone SE showed only round 1).
  const currentRef = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      currentRef.current?.measureInWindow((_x, y, _w, h) => nav?.revealRect(page, y, h, Dimensions.get('window').height - FOOTER_ROOM));
    }, 400);
    return () => clearTimeout(t);
    // Once, when the page opens.
  }, []);
  const groupWidth = (w: number[]) => w.reduce((a, b) => a + b, 0) + (w.length - 1) * TABLE_GAP;
  const groups = (render: (i: number) => ReactNode) => (
    <View style={[styles.row, { gap: TABLE_GROUP_GAP }]}>{exercises.map((_, i) => <View key={i}>{render(i)}</View>)}</View>
  );
  return (
    <View testID={`superset-table-${page}`} style={[styles.table, { borderRadius: radius.card, padding: TABLE_PAD, gap: space[1] }, { borderWidth: hero.borderWidth, borderColor: hero.borderColor, boxShadow: hero.boxShadow }]}>
      <Text style={[text('sectionHeading'), { paddingHorizontal: space[2], paddingTop: space[2] }]} accessibilityRole="header">
        Sets
      </Text>
      {/* The column headings: hidden from VoiceOver (every box and ✓ says its exercise and what it is). */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ gap: 2, paddingHorizontal: TABLE_LINE_BORDER }}>
        <View style={[styles.row, { gap: TABLE_GAP }]}>
          <View style={{ width: TABLE_TAG }} />
          {groups((i) => (
            <View style={[styles.row, { width: groupWidth(widths[i] ?? []), gap: 4 }]}>
              <ExerciseDot index={exercises[i].exerciseIndex} accessible={false} />
              {/* The word only when it fits whole; else the dot alone (it matches the card above). */}
              {layout.tablet || labelFits(labels[i] ?? '', groupWidth(widths[i] ?? []), fontScale) ? (
                <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.groupName]}>
                  {labels[i]}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
        <View style={[styles.row, { gap: TABLE_GAP }]}>
          <View style={{ width: TABLE_TAG }} />
          {groups((i) => (
            <View style={[styles.row, { gap: TABLE_GAP }]}>
              {(headings[i] ?? []).map((h, ci) => (
                <Text
                  key={`${h}-${ci}`}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={[text('caption'), styles.heading, { width: widths[i]?.[ci] ?? 0 }]}
                >
                  {h}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </View>
      {lines.map((line, li) => (
        <View key={line.key} ref={line.current ? currentRef : undefined} style={{ gap: 2 }}>
          <Line
            line={line}
            order={li}
            page={page}
            exercises={exercises}
            widths={widths}
            units={units}
            readOnly={readOnly}
            recent={line.cells.some((c) => c?.setId === recentSetId)}
            handlers={handlers}
          />
          {line.restLine ? (
            <Text testID={`round-rest-${page}-${line.round}`} style={[text('caption'), styles.soft, { paddingHorizontal: space[2] }]}>
              {line.restLine}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function Line({
  line,
  order,
  page,
  exercises,
  widths,
  units,
  readOnly,
  recent,
  handlers,
}: {
  line: TableLine;
  order: number;
  page: number;
  exercises: ExerciseModel[];
  widths: number[][];
  units: UnitsLike;
  readOnly: boolean;
  recent: boolean;
  handlers: SupersetTableHandlers;
}) {
  const { logText: text, radius } = useTheme();
  const layout = useLogLayout();
  const { fontScale } = useWindowDimensions();
  const nav = useContext(FieldNavContext);
  // The outline follows the box being typed in; with none focused, the line holding the set after the last tick.
  const ids = line.cells.map((c) => c?.setId ?? '').join(',');
  const focus = useSyncExternalStore(nav?.subscribe ?? noSubscribe, () => {
    const f = nav?.focusedSet() ?? null;
    return f === null ? 'none' : ids.split(',').includes(f) ? 'me' : 'other';
  });
  const entries: LineEntry[] = line.cells.flatMap((row, i) => (row && exercises[i] ? [{ ex: exercises[i], row }] : []));
  const names = entries.map((e) => e.ex.name).join(', ');
  const partial = !line.done && line.ticked > 0;
  const progress = partial ? ` (${line.ticked} of ${entries.length} ticked)` : '';
  const id = `${page}-${line.key}`;
  const menu = readOnly ? undefined : () => handlers.onLineMenu(`${line.name} · ${names}`, entries);
  const numberSize = (w: number) => (shown: string) => Math.min(tableNumberSize(shown, w, layout.number), layout.number);
  return (
    <View>
      <View
        testID={`line-${id}`}
        style={[
          styles.row,
          styles.line,
          { gap: TABLE_GAP, borderRadius: radius.input, paddingVertical: 2 },
          line.done && styles.lineDone,
          (focus === 'me' || (focus === 'none' && (recent || (line.current && !readOnly)))) && styles.lineRecent,
        ]}
      >
        <Pressable
          testID={`line-tag-${id}`}
          onPress={menu}
          disabled={!menu}
          accessibilityRole="button"
          accessibilityLabel={menu ? `${line.name}. Options` : line.name}
          accessibilityHint={menu ? 'Skip an exercise this round, add a drop set, delete a set or write a note' : undefined}
          // Past the card's left edge and up to the first box (design review: the round's menu needs a 44 pt target).
          hitSlop={TABLE_TAG_SLOP}
          style={({ pressed }) => [styles.tag, { width: TABLE_TAG, minHeight: layout.box }, pressed && { opacity: pressedOpacity }]}
        >
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), line.kind === 'normal' ? styles.ink : styles.soft]}>
            {line.tag}
          </Text>
          {/* A visible cue that the round number opens its menu: the app's bolder ••• (as on a post's menu). */}
          {menu ? (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.tagMore]}>
              •••
            </Text>
          ) : null}
        </Pressable>
        <View style={[styles.row, { gap: TABLE_GROUP_GAP }]}>
          {exercises.map((ex, i) => {
            const row = line.cells[i] ?? null;
            const w = widths[i] ?? [];
            const tableHandlers = handlers.table(ex);
            return (
              <View key={ex.logExerciseId} style={[styles.row, { gap: TABLE_GAP }]}>
                {row
                  ? row.cells.map((cell, ci) => (
                      <View key={cell.field} style={{ width: w[ci] ?? 0 }}>
                        <Cell
                          cell={cell}
                          row={row}
                          who={`${ex.name}, ${line.name}, `}
                          units={units}
                          testID={`actual-${cell.field}-${page}-${ex.exerciseIndex}-${row.setIndex}`}
                          unitAt="none"
                          faded={line.faded}
                          disabled={false}
                          readOnly={readOnly}
                          nav={{ page, order: order * NAV_SLOTS_PER_LINE + i * NAV_SLOTS_PER_EXERCISE + ci }}
                          onType={(patch) => tableHandlers.onType(row, patch)}
                          fontSize={numberSize(w[ci] ?? 0)}
                        />
                      </View>
                    ))
                  : w.map((cw, ci) => (
                      <Text key={ci} importantForAccessibility="no" accessibilityElementsHidden style={[text('body'), styles.soft, styles.empty, { width: cw }]}>
                        –
                      </Text>
                    ))}
              </View>
            );
          })}
        </View>
        <Pressable
          testID={`line-tick-${id}`}
          ph-label="log_round_done"
          disabled={readOnly}
          onPress={() => handlers.onTickLine(entries, line.done)}
          hitSlop={4}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: line.done, disabled: readOnly }}
          accessibilityLabel={readOnly ? `${line.name}, ${names}${progress}` : `${line.done ? 'Untick' : 'Tick'} ${line.name}: ${names}${progress}`}
          style={({ pressed }) => [
            styles.tick,
            { width: TABLE_TICK, height: TABLE_TICK, borderRadius: TABLE_TICK / 2, marginRight: TABLE_TICK_MARGIN },
            line.done ? styles.tickDone : partial ? styles.tickPartial : styles.tickOpen,
            readOnly && !line.done && styles.tickReadOnly,
            pressed && { opacity: pressedOpacity },
          ]}
        >
          {partial ? (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.partialText]}>{`${line.ticked}/${entries.length}`}</Text>
          ) : null}
          {line.done ? (
            <Text maxFontSizeMultiplier={Math.min(MAX_FONT_SCALE, fontScale)} style={[text('sectionHeading'), styles.tickMark]}>
              ✓
            </Text>
          ) : null}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  table: { backgroundColor: palette.card },
  row: { flexDirection: 'row', alignItems: 'center' },
  line: { borderWidth: TABLE_LINE_BORDER, borderColor: 'transparent' },
  tagMore: { color: palette.text2, lineHeight: 12, marginTop: -2 },
  // A ticked round: the sage row of a ticked set; the ✓ says it too (colour is never the only sign).
  lineDone: { backgroundColor: palette.successBg },
  lineRecent: { borderColor: palette.text },
  groupName: { flexShrink: 1, color: palette.text, fontFamily: fontFamilyFor('sans', 800) },
  heading: { color: palette.text2, textAlign: 'center', letterSpacing: 0.6 },
  tag: { alignItems: 'center', justifyContent: 'center' },
  ink: { color: palette.text },
  soft: { color: palette.text2 },
  empty: { textAlign: 'center' },
  tick: { alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  tickOpen: { backgroundColor: 'transparent', borderColor: palette.line },
  tickDone: { backgroundColor: palette.success, borderColor: palette.success },
  // Part of the round ticked (one set on its own): a sage ring with "1/2" inside; ✓ ticks the rest.
  tickPartial: { backgroundColor: palette.successBg, borderColor: palette.success },
  partialText: { color: palette.text, fontFamily: fontFamilyFor('sans', 800), fontSize: 12 },
  tickReadOnly: { borderStyle: 'dashed', borderColor: palette.text2 },
  tickMark: { fontSize: 20, color: palette.onSuccess },
});
