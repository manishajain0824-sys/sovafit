// Logger v2 (see lib/logger-v2-flag.ts for who sees it): the raised, rounded "Sets" card from Luis's direction (owner-approved mock-up,
// 30 Nov 2026). SET · LB · REPS headings at one size, no Last time column, round ticks, the done row in sage, the set
// being worked on outlined. A half swipe left on a row shows a red Delete that needs a tap (the current logger's
// swipe, built-in PanResponder + Animated); the row's "•••" stays as the visible way to the same actions.
import { memo, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View, findNodeHandle, useWindowDimensions, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import type { UnitsLike } from '@caltracker/shared';
import { TrashIcon } from '@/components/ui/icons';
import { painterCardStyle } from '@/components/ui/painter-style';
import { Cell, FieldNavContext, SpeedCaption, useRowNumberSize, useRowSwipe, type TableHandlers } from '@/components/log/set-table';
import type { RowModel } from '@/lib/log-flow-model';
import { headingSize } from '@/lib/heading-size';
import type { SetsCardModel, SetsPill } from '@/lib/logger-v2-rows';
import { pillsBelow } from '@/lib/pills-fit';
import { useLogLayout } from '@/lib/log-layout';
import { isCompact } from '@/lib/logger-v2-layout';
import { fontFamilyFor } from '@/theme/fonts';
import { withPressed } from '@/theme/pressed';
import { currentEdge, palette, pillFill, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.4);
/** The SET column: wide enough for "W", "↓" or "12". */
const SET_COLUMN = 32;
/** The red Delete behind a half-swiped row (the same width the current logger's swipe opens to). */
const DELETE_WIDTH = 112;
const MORE_WIDTH = 32;

type RowProps = {
  row: RowModel;
  /** Test ids are `<what>-<idKey>-<setIndex>`, as on the current logger, so the Maestro flows read the same. */
  idKey: string;
  units: UnitsLike;
  readOnly: boolean;
  /** The set the coach ticked last (read only): outlined. */
  recent: boolean;
  page: number;
  order: number;
  handlers: TableHandlers;
  /** The card's one number size for every row (useRowNumberSize over all its rows). */
  numberSize: number | undefined;
  /** Tells the card how wide a box is, for numberSize. */
  onBoxWidth: (width: number) => void;
};

function SetRowView({ row, idKey, units, readOnly, recent, page, order, handlers, numberSize, onBoxWidth }: RowProps) {
  const { logText: text, space, radius, darkRefresh } = useTheme();
  const layout = useLogLayout();
  const { width, height } = useWindowDimensions();
  const compact = isCompact(width, height);
  const id = `${idKey}-${row.setIndex}`;
  const editable = !readOnly;
  const deletable = editable && row.deletable;
  const canDrop = editable && row.canDrop;
  const swipe = useRowSwipe(editable, deletable, () => handlers.onDelete(row));
  const tickRef = useRef<ComponentRef<typeof Pressable>>(null);
  const nav = useContext(FieldNavContext);
  useEffect(() => {
    if (!nav) return;
    return nav.registerRow(row.setId, () => {
      const tag = tickRef.current ? findNodeHandle(tickRef.current) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    });
  }, [nav, row.setId]);
  const setWords = row.name.charAt(0).toLowerCase() + row.name.slice(1);
  const who = `${row.name}, `;
  const actions = [...(canDrop ? [{ name: 'addDrop', label: 'Add drop set' }] : []), ...(deletable ? [{ name: 'delete', label: 'Delete set' }] : [])];
  const onAction = (e: AccessibilityActionEvent) => {
    if (deletable && e.nativeEvent.actionName === 'delete') handlers.onDelete(row);
    if (canDrop && e.nativeEvent.actionName === 'addDrop') handlers.onAddDrop(row);
  };
  const outlined = row.done ? false : recent || (row.current && !readOnly);
  return (
    <View testID={`swipe-${id}`} style={[styles.swipeBox, { borderRadius: radius.input }]} {...swipe.handlers}>
      {swipe.revealed ? (
        <View style={[styles.behind, { borderRadius: radius.input }]}>
          <Pressable
            testID={`swipe-delete-${id}`}
            onPress={swipe.confirm}
            disabled={!deletable}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${setWords}`}
            style={({ pressed }) => [styles.deleteButton, { gap: space[1] }, pressed && styles.pressed]}
          >
            <TrashIcon size={18} color={palette.onError} />
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('caption'), styles.deleteText]}>
              Delete
            </Text>
          </Pressable>
        </View>
      ) : null}
      <Animated.View style={[{ transform: [{ translateX: swipe.x }], borderRadius: radius.input }, swipe.revealed && styles.onCard]}>
        {/* No long press on the row: a press held in a weight or reps box opened the set menu (coach report 2026-12-08). The menu is the ••• only. */}
        <Pressable accessible={false} onPress={swipe.open ? swipe.close : undefined}>
          <View
            testID={`set-${id}`}
            accessibilityActions={actions.length > 0 ? actions : undefined}
            onAccessibilityAction={onAction}
            style={[
              styles.row,
              { gap: compact ? 6 : space[2], paddingVertical: compact ? 2 : 3, paddingHorizontal: space[1], borderRadius: radius.input },
              row.done ? styles.rowDone : styles.rowOpen,
              outlined && styles.rowNow,
              outlined && darkRefresh && styles.rowNowHairline,
            ]}
          >
            <Pressable
              testID={`tag-${id}`}
              disabled={row.tagKind === 'normal'}
              onPress={() => handlers.onTag(row)}
              accessibilityRole={row.tagKind === 'normal' ? 'text' : 'button'}
              accessibilityLabel={row.tagKind === 'normal' ? row.name : `${row.name}. What does ${row.tagKind === 'failure' ? 'to failure' : row.tag} mean?`}
              style={styles.setCol}
            >
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.setText]}>
                {row.tag}
              </Text>
            </Pressable>
            {row.cells.map((cell, ci) => (
              <Cell
                key={cell.field}
                cell={cell}
                row={row}
                who={who}
                units={units}
                testID={`actual-${cell.field}-${id}`}
                unitAt="none"
                faded={false}
                onWidth={ci === 0 ? onBoxWidth : undefined}
                numberSize={numberSize}
                disabled={false}
                readOnly={readOnly}
                nav={{ page, order: order * 10 + ci }}
                onType={(patch) => handlers.onType(row, patch)}
              />
            ))}
            <Pressable
              ref={tickRef}
              testID={`tick-${id}`}
              ph-label="log_set_done"
              disabled={readOnly}
              onPress={() => handlers.onTick(row)}
              hitSlop={4}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: row.done, disabled: readOnly }}
              accessibilityLabel={`${row.done ? 'Untick' : 'Tick'} ${setWords}`}
              style={({ pressed }) => [
                styles.tick,
                { width: layout.box, height: layout.box, borderRadius: layout.box / 2 },
                row.done ? styles.tickDone : styles.tickOpen,
                pressed && styles.pressed,
              ]}
            >
              {row.done ? (
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.tickMark]}>
                  ✓
                </Text>
              ) : null}
            </Pressable>
            {editable ? (
              <Pressable
                testID={`set-more-${id}`}
                onPress={() => handlers.onRowMenu(row)}
                accessibilityRole="button"
                accessibilityLabel={`More for ${setWords}`}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
                style={({ pressed }) => [styles.more, pressed && styles.pressed]}
              >
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.moreText]}>
                  •••
                </Text>
              </Pressable>
            ) : (
              <View style={styles.more} />
            )}
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const sameRow = (a: RowModel, b: RowModel) =>
  a.setId === b.setId &&
  a.setIndex === b.setIndex &&
  a.done === b.done &&
  a.tag === b.tag &&
  a.name === b.name &&
  a.deletable === b.deletable &&
  a.current === b.current &&
  a.canDrop === b.canDrop &&
  a.cells.length === b.cells.length &&
  a.cells.every((c, i) => c.value === b.cells[i].value && c.placeholder === b.cells[i].placeholder && c.heading === b.cells[i].heading);

/** Redraws a row only when what it shows changed. */
export const SetRow = memo(
  SetRowView,
  (a, b) =>
    a.handlers === b.handlers &&
    a.idKey === b.idKey &&
    a.units === b.units &&
    a.readOnly === b.readOnly &&
    a.recent === b.recent &&
    a.page === b.page &&
    a.order === b.order &&
    a.numberSize === b.numberSize &&
    a.onBoxWidth === b.onBoxWidth &&
    sameRow(a.row, b.row),
);

/** "↓ Drop set" / "+ Add set": outlined pills, side by side (Add set alone when no drop can be added). The dark refresh:
 * the standard secondary pill (charcoal, 1 px #4A423B edge). */
function CardButton({ testID, title, icon, onPress }: { testID: string; title: string; icon: string; onPress: () => void }) {
  const { logText: text, radius, restyled, darkRefresh, lift } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.cardButton, restyled && styles.whitePill, darkRefresh && lift('button'), { borderRadius: radius.pill, gap: 6 }, pressed && styles.pressed]}
    >
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} importantForAccessibility="no" style={[text('body'), styles.cardButtonText]}>
        {icon}
      </Text>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.cardButtonText]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function SetsCard({
  model,
  idKey,
  units,
  page,
  readOnly,
  recentSetId,
  handlers,
  onMarkAll,
  onPill,
  drop,
  onAddSet,
  subline,
}: {
  model: SetsCardModel;
  idKey: string;
  units: UnitsLike;
  page: number;
  readOnly: boolean;
  recentSetId: string | null;
  handlers: TableHandlers;
  /** "Mark all" in the card's header; null hides it (all ticked, or read only). */
  onMarkAll: (() => void) | null;
  /** A header pill ("Weight per hand" / "Each side"): what it means. */
  onPill: (pill: SetsPill) => void;
  /** "↓ Drop set": shown only when one can be added (never greyed out); null hides it. */
  drop: (() => void) | null;
  /** "+ Add set"; null hides it (read only). */
  onAddSet: (() => void) | null;
  /** A line right under the header (Auto progression's "Suggested 140 lb · ↑ +5 lb"); null or omitted shows none. */
  subline?: ReactNode;
}) {
  const { logText: text, space, radius, scheme } = useTheme();
  const hero = painterCardStyle('hero', scheme);
  const layout = useLogLayout();
  const { width, height, fontScale } = useWindowDimensions();
  // An assisted exercise's headings (SET, LB ASSIST, REPS) share ONE size (owner, 30 Nov); the others shrink alone as before.
  const [headingBox, setHeadingBox] = useState(0);
  const captionSize = text('caption').fontSize ?? 12;
  const sharedHeadingSize = model.assisted ? headingSize(model.headings, { set: SET_COLUMN, box: headingBox }, captionSize, Math.min(fontScale, MAX_FONT_SCALE)) : null;
  // iPhone SE: tighter padding and gaps, so 3 sets and the buttons fit without scrolling (logger-v2-layout.ts). Other
  // screens are a touch tighter too since the coach's feedback (8 Dec: "slightly more compact", same layout).
  const compact = isCompact(width, height);
  const gap = compact ? space[1] : 6;
  // One number size for every row of the card, so rows never differ (a long number on one set shrinks them all).
  const [cellWidth, setCellWidth] = useState(0);
  const numberSize = useRowNumberSize(
    model.rows.flatMap((r) => r.cells),
    cellWidth,
  );
  // The pills sit beside "Sets" when they fit with "Mark all"; otherwise they move together to the line below.
  const [m, setM] = useState({ header: 0, title: 0, pills: 0, markAll: 0 });
  const grow = (k: keyof typeof m) => (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setM((o) => (o[k] === w ? o : { ...o, [k]: w }));
  };
  const pillsDown = pillsBelow({ ...m, gap: space[2] });
  const pillRow =
    model.pills.length > 0 ? (
      <View onLayout={grow('pills')} style={[styles.pillGroup, { gap: space[2] }]}>
        {model.pills.map((pill) => (
          <Pressable key={pill} testID={`sets-pill-${idKey}-${pill === 'Each side' ? 'side' : 'hand'}`} onPress={() => onPill(pill)} accessibilityRole="button" accessibilityHint="What it means" style={withPressed([styles.pill, { borderRadius: radius.pill }])}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.pillText]}>
              {pill}
            </Text>
          </Pressable>
        ))}
      </View>
    ) : null;
  return (
    <View testID={`sets-card-${idKey}`} style={[styles.card, { borderWidth: hero.borderWidth, borderColor: hero.borderColor, boxShadow: hero.boxShadow }, { borderRadius: radius.card + 6, padding: compact ? space[2.5] : space[3] - 2, gap }]}>
      {/* The header and its optional subline sit together (no card gap between them), so the line reads as part of it. */}
      <View>
        <View onLayout={grow('header')} style={[styles.header, compact && styles.headerCompact, { gap: space[2] }]}>
          <Text onLayout={grow('title')} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.title]}>
            {model.title}
          </Text>
          {!pillsDown ? pillRow : null}
          <View style={styles.flex} />
          {onMarkAll ? (
            <Pressable onLayout={grow('markAll')} testID={`mark-all-${idKey}`} onPress={onMarkAll} accessibilityRole="button" hitSlop={8} style={({ pressed }) => pressed && styles.pressed}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.markAll]}>
                Mark all
              </Text>
            </Pressable>
          ) : null}
        </View>
        {pillsDown ? <View style={[styles.pillsBelow, { gap: space[2] }]}>{pillRow}</View> : null}
        {subline}
      </View>
      {/* The headings: one size and weight for every column (owner, 30 Nov: LB EACH and REPS EACH didn't match). */}
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.row, { gap: space[2], paddingHorizontal: space[1] }]}>
        {model.headings.map((h, i) => (
          <Text
            key={`${h}-${i}`}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            numberOfLines={1}
            onLayout={i === 1 && sharedHeadingSize !== null ? (e) => setHeadingBox(Math.round(e.nativeEvent.layout.width)) : undefined}
            // "DIST (KM)" and "INCLINE %" on a four-box cardio row shrink a little rather than cut off. An assisted
            // exercise's headings don't shrink alone: headingSize picks one size for the row.
            adjustsFontSizeToFit={sharedHeadingSize === null}
            minimumFontScale={0.7}
            style={[text('caption'), styles.heading, sharedHeadingSize !== null && { fontSize: sharedHeadingSize }, i === 0 ? styles.setCol : styles.flex]}
          >
            {h}
          </Text>
        ))}
        <View style={{ width: layout.box }} />
        <View style={styles.more} />
      </View>
      <View style={{ gap: compact ? 2 : space[1] }}>
        {model.rows.map((row, i) => (
          <View key={row.setId}>
            <SetRow
              row={row}
              idKey={idKey}
              units={units}
              readOnly={readOnly}
              recent={recentSetId === row.setId}
              page={page}
              order={i}
              handlers={handlers}
              numberSize={numberSize}
              onBoxWidth={setCellWidth}
            />
            <SpeedCaption row={row} idKey={idKey} />
          </View>
        ))}
      </View>
      {(drop && !model.cardio) || onAddSet ? (
        <View style={[styles.buttons, { gap: space[2], marginTop: compact ? 2 : space[1] }]}>
          {/* Cardio has intervals, never drop sets. */}
          {drop && !model.cardio ? <CardButton testID={`drop-${idKey}`} title="Drop set" icon="↓" onPress={drop} /> : null}
          {onAddSet ? <CardButton testID={`add-set-${idKey}`} title={model.addTitle} icon="+" onPress={onAddSet} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Raised off the page by its card colour (the theme's cards have no border or shadow; the owner liked the table's
  // raised card, 30 Nov).
  card: { backgroundColor: palette.card },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: tapTarget.min - 8 },
  headerCompact: { minHeight: 28 },
  title: { color: palette.text },
  pillGroup: { flexDirection: 'row', flexShrink: 0 },
  pillsBelow: { flexDirection: 'row', paddingBottom: 4 },
  pill: { backgroundColor: palette.successBg, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  markAll: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 700) },
  heading: { color: palette.text2, letterSpacing: 0.8, textAlign: 'center', fontFamily: fontFamilyFor('sans', 700) },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowOpen: { borderWidth: 2, borderColor: 'transparent' },
  // A ticked set (TH6): sage. Colour is never the only sign: the filled ✓ says it too.
  rowDone: { borderWidth: 2, borderColor: 'transparent', backgroundColor: palette.successBg },
  // The set being worked on: a clear text-colour frame.
  rowNow: { borderColor: currentEdge },
  // The dark refresh: a 1 px copper hairline; the margin keeps the row's contents where the 2 px frame had them.
  rowNowHairline: { borderWidth: 1, margin: 1 },
  setCol: { width: SET_COLUMN, alignItems: 'center', justifyContent: 'center', textAlign: 'center' },
  setText: { color: palette.text, textAlign: 'center', fontFamily: fontFamilyFor('sans', 800) },
  tick: { alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  tickOpen: { backgroundColor: 'transparent', borderColor: palette.line },
  tickDone: { backgroundColor: palette.success, borderColor: palette.success },
  tickMark: { color: palette.onSuccess, fontSize: 22 },
  more: { width: MORE_WIDTH, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  moreText: { color: palette.text2, fontSize: 14, letterSpacing: 1 },
  swipeBox: { overflow: 'hidden' },
  behind: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: palette.error, alignItems: 'flex-end', justifyContent: 'center' },
  deleteButton: { width: DELETE_WIDTH, height: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  deleteText: { color: palette.onError, fontFamily: fontFamilyFor('sans', 800) },
  onCard: { backgroundColor: palette.card },
  buttons: { flexDirection: 'row' },
  cardButton: {
    flex: 1,
    minHeight: tapTarget.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
  },
  // Light-theme refresh: a white pill; dark: the chip charcoal.
  whitePill: { backgroundColor: pillFill },
  cardButtonText: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  flex: { flex: 1 },
  pressed: { opacity: pressedOpacity },
});
