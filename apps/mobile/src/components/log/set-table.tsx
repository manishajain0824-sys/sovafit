import { createContext, memo, useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Dimensions,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type KeyboardTypeOptions,
} from 'react-native';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { clockTyping, type ActualPatch, type StepField, type Units } from '@caltracker/shared';
import { ChevronIcon } from '@/components/ui/icons';
import { invalidAnnouncement, readTyped, type CellModel, type RowModel } from '@/lib/log-flow-model';
import { revealDelta } from '@/lib/keyboard-reveal';
import type { ExerciseTone } from '@/lib/badge-style';
import { Badge } from '@/components/ui/badge';
import { numberBoxWidth, unitsInside } from '@/lib/unit-fit';
import { tagColumnWidth } from '@/lib/badge-style';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, plannedText, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { Divider } from '@/components/ui/divider';

const KEYBOARD: Record<StepField, KeyboardTypeOptions> = {
  weight: 'decimal-pad',
  reps: 'number-pad',
  // The number pad (b11 review); the colon goes in by itself as digits are typed (clockTyping).
  duration: 'number-pad',
  distance: 'decimal-pad',
};

const SPOKEN: Record<StepField, string> = { weight: 'weight', reps: 'reps', duration: 'time', distance: 'distance' };

/**
 * Numbers grow with the phone's text size up to this much; beyond it they would no longer fit their box. The cap was
 * 1.4 at the app's sizes: shared out over the logging pages' bigger text, the largest size in points stays the same.
 */
const MAX_FONT_SCALE = logMaxFontScale(1.4);
/** Below this box width (pt) the logging number steps down from 24 to 20 pt. */
const NARROW_BOX = 84;

/**
 * The number boxes of the open workout, in page order, so the bar above the number pad can move between them (‹ ›).
 * One per logging screen (FieldNavContext). Each box registers itself with its page, its place on the page and its set.
 */
type Measure = (done: (top: number, height: number) => void) => void;
type Field = { page: number; order: number; setId: string; focus: () => void; measure: Measure };
/** A page's scroll view: scroll by dy, and where its top is in the window. */
type Scroller = { scrollBy: (dy: number) => void; top: (done: (y: number) => void) => void };

export class FieldNav {
  private fields = new Map<string, Field>();
  /** A box asked for before it exists (a drop set just added): focused as soon as it registers. */
  private pending: string | null = null;
  private scrollers = new Map<number, Scroller>();
  private current: string | null = null;
  /** The set of the focused box (the outline follows it), kept for a moment after a blur (see blurred). */
  private currentSet: string | null = null;
  private blurTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  /** Where the keyboard's top is in the window while it is up (the bar sits just above it), else null. */
  private keyboardTop: number | null = null;
  private keyboardListeners = new Set<() => void>();

  register(key: string, page: number, order: number, setId: string, focus: () => void, measure: Measure, alias?: string): () => void {
    this.fields.set(key, { page, order, setId, focus, measure });
    if (alias !== undefined && alias === this.pending) {
      this.pending = null;
      // After the menu sheet has gone, or iOS won't raise the keyboard.
      setTimeout(focus, FOCUS_AFTER_MS);
    }
    return () => {
      if (this.fields.get(key)?.focus === focus) this.fields.delete(key);
    };
  }
  /** Puts the cursor in a set's box once it is on screen ("<setId>:<field>"), e.g. a new drop set's reps. */
  focusWhenReady(alias: string): void {
    this.pending = alias;
  }
  /** A page's scroll view, so a box hidden behind the bar can be scrolled into view. */
  registerScroller(page: number, scroller: Scroller): () => void {
    this.scrollers.set(page, scroller);
    return () => {
      if (this.scrollers.get(page) === scroller) this.scrollers.delete(page);
    };
  }
  keyboardAt(top: number | null): void {
    if (this.keyboardTop === top) return;
    this.keyboardTop = top;
    this.keyboardListeners.forEach((l) => l());
    this.reveal();
  }
  keyboard = () => this.keyboardTop;
  subscribeKeyboard = (l: () => void) => {
    this.keyboardListeners.add(l);
    return () => this.keyboardListeners.delete(l);
  };

  focused(key: string): void {
    if (this.blurTimer) clearTimeout(this.blurTimer);
    this.blurTimer = null;
    if (this.current === key) return;
    this.current = key;
    this.currentSet = this.fields.get(key)?.setId ?? null;
    this.listeners.forEach((l) => l());
    this.reveal();
  }
  /**
   * Leaving a box: forgotten a moment later, unless another box takes the focus meanwhile (moving from one box to the
   * next blurs the first just before focusing the second), so the outline and the bar don't flicker.
   */
  blurred(key: string): void {
    if (this.current !== key) return;
    if (this.blurTimer) clearTimeout(this.blurTimer);
    this.blurTimer = setTimeout(() => {
      this.blurTimer = null;
      if (this.current !== key) return;
      this.current = null;
      this.currentSet = null;
      this.listeners.forEach((l) => l());
    }, BLUR_SETTLE_MS);
  }
  /**
   * Keeps the focused row and the row after it clear of the bar: one scroll, only when needed (revealDelta). The
   * scroll view itself doesn't move for the keyboard (no automaticallyAdjustKeyboardInsets): this is the only scroll.
   */
  private reveal(): void {
    const key = this.current;
    const kb = this.keyboardTop;
    const field = key ? this.fields.get(key) : undefined;
    const scroller = field ? this.scrollers.get(field.page) : undefined;
    if (!field || !scroller || kb === null) return;
    const next = this.nextRow(field);
    // After the page has laid out its room for the keyboard (PageScroll's inset).
    requestAnimationFrame(() => {
      field.measure((y, h) => {
        const go = (bottom: number) =>
          scroller.top((viewTop) => {
            if (this.current !== key || this.keyboardTop === null) return;
            const dy = revealDelta({ focusTop: y, bottom, viewTop, limit: this.keyboardTop - KEYBOARD_BAR_HEIGHT - REVEAL_GAP });
            if (dy !== 0) scroller.scrollBy(dy);
          });
        if (next) next.measure((ny, nh) => go(Math.max(y + h, ny + nh)));
        // The page's last row: keep "+ Add set" / "+ Add round" under it in view too.
        else go(y + h + LAST_ROW_ROOM);
      });
    });
  }
  /** The first box of the next set on the same page (the row after the focused one), if any. */
  private nextRow(here: Field): Field | null {
    let best: Field | null = null;
    for (const f of this.fields.values()) {
      if (f.page !== here.page || f.order <= here.order || f.setId === here.setId) continue;
      if (!best || f.order < best.order) best = f;
    }
    return best;
  }
  /** The box after (+1) or before (-1) the focused one on the same page, or null at either end. */
  neighbour(delta: -1 | 1): (() => void) | null {
    const here = this.current ? this.fields.get(this.current) : undefined;
    if (!here) return null;
    const same = [...this.fields.values()].filter((f) => f.page === here.page).sort((a, b) => a.order - b.order);
    const i = same.findIndex((f) => f.order === here.order);
    return same[i + delta]?.focus ?? null;
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  snapshot = () => this.current;
  /** The set whose box has the cursor, or null. */
  focusedSet = () => this.currentSet;
}

export const FieldNavContext = createContext<FieldNav | null>(null);

/** A new box gets the cursor this long after it appears (the menu sheet closes first). */
const FOCUS_AFTER_MS = 350;
/** How long a blurred box waits for the next box's focus before the outline and the bar let go. */
const BLUR_SETTLE_MS = 80;

/** Height of the bar above the number pad. */
export const KEYBOARD_BAR_HEIGHT = 56;
/** Under the page's last row: room for "+ Add set" / "+ Add round" above the bar. */
const LAST_ROW_ROOM = 48;
/** Space kept between the next row and the bar: its padding, the outline and a margin. */
const REVEAL_GAP = 16;

/**
 * The one ‹ › Done bar above the number pad (approved LG2 board: arrows left, Done right). iOS's own Done row is never
 * shown: React Native adds that row (a toolbar) only to a number pad whose box has a return key type, so the boxes
 * set none (spiked on the iOS 26 simulator, 2026-11-21: two bars before, one now; the toolbar's glass also left a grey
 * shade over half the screen while the keypad closed).
 *
 * Rendered once per logging screen and drawn by the app itself just above the keyboard, NOT as an
 * InputAccessoryView: in the new architecture an InputAccessoryView attaches only to the first matching box on screen
 * when it mounts (RCTInputAccessoryComponentView didMoveToWindow), so the shared bar never showed on the other boxes,
 * and redrawing one drops the box's focus. ‹ › move focus between the page's boxes through their refs; Done closes
 * the keyboard.
 */
export const KeyboardBar = memo(function KeyboardBar({ nav }: { nav: FieldNav }) {
  const { logText: text, space, radius } = useTheme();
  const win = useWindowDimensions();
  const screen = Dimensions.get('screen');
  // The keyboard's frame is in screen points: only a full-screen app (not iPad Split View or Stage Manager) can place
  // the bar against it. Otherwise there is no bar; the keyboard's own hide key still closes it.
  const fullScreen = Math.round(win.width) === Math.round(screen.width) && Math.round(win.height) === Math.round(screen.height);
  const keyboardTop = useSyncExternalStore(nav.subscribeKeyboard, nav.keyboard);
  // Where the logging screen's bottom edge is in the window (the bar is drawn inside it).
  const layer = useRef<ComponentRef<typeof View>>(null);
  const [layerBottom, setLayerBottom] = useState<number | null>(null);
  const current = useSyncExternalStore(nav.subscribe, nav.snapshot);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const show = Keyboard.addListener('keyboardWillChangeFrame', (e) => nav.keyboardAt(e.endCoordinates.screenY));
    const hide = Keyboard.addListener('keyboardWillHide', () => nav.keyboardAt(null));
    return () => {
      show.remove();
      hide.remove();
      nav.keyboardAt(null);
    };
  }, [nav]);
  const measure = () => layer.current?.measureInWindow((_x, y, _w, h) => setLayerBottom(y + h));
  const show =
    Platform.OS === 'ios' && fullScreen && keyboardTop !== null && layerBottom !== null && keyboardTop < layerBottom && current !== null;
  const prev = show ? nav.neighbour(-1) : null;
  const next = show ? nav.neighbour(1) : null;
  return (
    <View ref={layer} onLayout={measure} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {show && layerBottom !== null && keyboardTop !== null ? (
        <View testID="keyboard-bar" style={[styles.bar, { bottom: layerBottom - keyboardTop, paddingHorizontal: space[2.5] }]}>
          <Divider edge="top" />
          <Pressable
            testID="keyboard-prev"
            onPress={() => prev?.()}
            disabled={!prev}
            accessibilityRole="button"
            accessibilityLabel="Previous box"
            accessibilityState={{ disabled: !prev }}
            style={({ pressed }) => [styles.barArrow, !prev && styles.barOff, pressed && styles.pressed]}
          >
            <ChevronIcon direction="left" size={22} />
          </Pressable>
          <Pressable
            testID="keyboard-next"
            onPress={() => next?.()}
            disabled={!next}
            accessibilityRole="button"
            accessibilityLabel="Next box"
            accessibilityState={{ disabled: !next }}
            style={({ pressed }) => [styles.barArrow, !next && styles.barOff, pressed && styles.pressed]}
          >
            <ChevronIcon direction="right" size={22} />
          </Pressable>
          <View style={styles.flex} />
          <Pressable
            testID="keyboard-done"
            onPress={() => Keyboard.dismiss()}
            accessibilityRole="button"
            accessibilityLabel="Done typing"
            style={({ pressed }) => [styles.barDone, { borderRadius: radius.pill, paddingHorizontal: space[4.5] }, pressed && styles.pressed]}
          >
            <Text style={[text('sectionHeading'), styles.onPrimary]}>Done</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});

/** Said after a box or ✓ while the coach logs the workout (read only). */
const READ_ONLY_HINT = 'Read only. Your coach is logging this session.';

const DELETE_ACTION = { name: 'delete', label: 'Delete set' };
const DROP_ACTION = { name: 'addDrop', label: 'Add drop set' };

export type TableHandlers = {
  /** A number typed in a box, already checked and turned into the stored patch. Saved on every readable keystroke. */
  onType: (row: RowModel, patch: ActualPatch) => void;
  /** ✓: ticks an open set with what the boxes show; unticks a ticked one. */
  onTick: (row: RowModel) => void;
  /** VoiceOver's "Delete set" action: removes the set straight away. */
  onDelete: (row: RowModel) => void;
  /** VoiceOver's "Add drop set" action (and the set menu's): a drop after this set, the cursor in its reps. */
  onAddDrop: (row: RowModel) => void;
  /** The row's ··· or a long press: the set menu (Add drop set, Delete set). Only for a set that has either. */
  onRowMenu: (row: RowModel) => void;
  /** The W / D / F tag: what it means. */
  onTag: (row: RowModel) => void;
};

/**
 * One number box. Keeps what is being typed and saves every number that can be stored. Something that can't (12.5
 * reps, 1:75, too heavy, or a blank on a ticked set) shows as invalid with a short reason, and the saved number
 * comes back when the box is left.
 */
/** What the short word hints in an empty box mean, for screen readers. */
const WORD_HINTS: Record<string, string> = {
  max: 'As many reps as you can, to failure.',
  '+ unit': 'Weight added to your body, optional.',
};

/** A pre-fill that is a number the box can hold ("60", "1:30"), not a word hint like "max". */
const NUMERIC = /^[\d.,:]+$/;

function Cell({
  cell,
  row,
  who,
  units,
  testID,
  unitAt,
  faded,
  onWidth,
  disabled,
  readOnly,
  nav,
  onType,
}: {
  cell: CellModel;
  row: RowModel;
  who: string;
  units: Units;
  testID: string;
  /** Where the unit goes: 'none' (the column heading says it), 'inside' the box, or 'below' it. The row decides. */
  unitAt: 'none' | 'inside' | 'below';
  /** A round still to come: its suggested number is fainter. */
  faded: boolean;
  /** Tells the row how wide the box is (the first box only), for where the unit goes. */
  onWidth?: (width: number) => void;
  disabled: boolean;
  readOnly: boolean;
  /** Its page and place on the page, for ‹ › on the keyboard bar. */
  nav: { page: number; order: number } | null;
  onType: (patch: ActualPatch) => void;
}) {
  const { logText: text, space, radius } = useTheme();
  const [boxWidth, setBoxWidth] = useState(0);
  const [draft, setDraft] = useState(cell.value);
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const box = useRef<ComponentRef<typeof View>>(null);
  /** The stored value when the box was focused: what an unreadable draft goes back to (nothing half-typed is kept). */
  const atFocus = useRef(cell.value);
  const restoreFocusValue = () => {
    if (cell.value === atFocus.current) return;
    const back = readTyped(cell.field, atFocus.current, units, row.done);
    if (back.kind === 'ok') onType(back.patch);
  };
  const fields = useContext(FieldNavContext);
  const editable = !disabled && !readOnly;
  useEffect(() => {
    if (!focused) setDraft(cell.value);
  }, [cell.value, focused]);
  useEffect(() => {
    if (!fields || !nav || !editable) return;
    return fields.register(
      testID,
      nav.page,
      nav.order,
      row.setId,
      () => input.current?.focus(),
      // The whole box with its unit or reason under it (large text), so all of it clears the bar.
      (done) => (box.current ?? input.current)?.measureInWindow((_x, y, _w, h) => done(y, h)),
      `${row.setId}:${cell.field}`,
    );
  }, [fields, nav?.page, nav?.order, editable, testID, row.setId, cell.field]);
  /** The greyed suggestion, when it is a number the box can take as its own (not "max"). */
  const suggestion = draft === '' && !row.done && NUMERIC.test(cell.placeholder) ? cell.placeholder : null;
  const label = `${who}${SPOKEN[cell.field]}${cell.field === 'reps' ? '' : ` in ${cell.unit}`}`;
  // Read only, a set still to come shows the plan in grey (approved LG5 board), never "–" when there is one.
  const shown = draft || (row.done ? '' : cell.placeholder) || '–';
  // The weight's unit is in the column header ("LB EACH" / "LB", build 13), so its boxes show bare numbers; VoiceOver
  // still hears the unit (label above).
  const showUnit = cell.field !== 'weight';
  const inside = unitAt === 'inside' && showUnit;
  const below = unitAt === 'below' && showUnit;
  const boxStyle = [
    styles.input,
    { borderRadius: radius.input, paddingHorizontal: space[1] },
    row.done && styles.inputDone,
    readOnly && styles.inputReadOnly,
    focused && styles.inputFocused,
    invalid !== null && styles.inputInvalid,
  ];
  const field = (
    <TextInput
      ref={input}
      testID={testID}
      value={draft}
      editable={editable}
      accessibilityState={{ disabled: disabled || readOnly }}
      keyboardType={KEYBOARD[cell.field]}
      // No return key type on a number pad: React Native would add its own Done row above the keypad (see KeyboardBar).
      // The box's Pressable takes every touch and focuses this box: the box under the finger when it went down, even
      // if the list moved before it lifted (approved LG2 board: a tap focuses exactly the tapped box).
      pointerEvents="none"
      selectTextOnFocus
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      accessibilityLabel={label}
      accessibilityHint={invalid ?? (readOnly ? READ_ONLY_HINT : (WORD_HINTS[cell.placeholder.replace(/kg|lb/, 'unit')] ?? undefined))}
      placeholder={row.done ? '' : cell.placeholder || '–'}
      placeholderTextColor={faded ? palette.borderStrong : plannedText}
      onFocus={() => {
        setFocused(true);
        atFocus.current = cell.value;
        fields?.focused(testID);
        // Tapped or reached with ‹ ›: the suggestion becomes the box's number, selected once it is in, so typing
        // replaces it. Only on focus (a press that turns into a swipe changes nothing); leaving without typing keeps
        // it unsaved (onBlur puts the stored value back).
        if (suggestion !== null) {
          setDraft(suggestion);
          requestAnimationFrame(() => input.current?.setSelection(0, suggestion.length));
        }
      }}
      onBlur={() => {
        setFocused(false);
        fields?.blurred(testID);
        // An unreadable draft ("1:7", "190" as m:ss) goes back to the value it had at focus.
        if (invalid !== null) {
          restoreFocusValue();
          setDraft(atFocus.current);
        } else {
          setDraft(cell.value);
        }
        setInvalid(null);
      }}
      onChangeText={(typed) => {
        const t = cell.field === 'duration' ? clockTyping(typed) : typed;
        setDraft(t);
        const read = readTyped(cell.field, t, units, row.done);
        if (read.kind === 'invalid') {
          // accessibilityLiveRegion below is Android only: on iOS, VoiceOver is told the reason here, once.
          const say = invalidAnnouncement(invalid, read.message);
          if (say) AccessibilityInfo.announceForAccessibility(say);
          setInvalid(read.message);
          // While it can't be read, the set keeps its value from focus (an earlier keystroke may have saved part).
          restoreFocusValue();
          return;
        }
        setInvalid(null);
        onType(read.patch);
      }}
      style={[text('sectionHeading'), styles.number, boxWidth > 0 && boxWidth < NARROW_BOX && styles.numberNarrow, styles.inputInner, { textAlign: inside ? 'right' : 'center' }]}
    />
  );
  return (
    <View
      ref={box}
      style={[styles.cell, { gap: space[1] / 2 }]}
      onLayout={(e) => {
        setBoxWidth(e.nativeEvent.layout.width);
        onWidth?.(e.nativeEvent.layout.width);
      }}
    >
      {/* One tree whatever the unit does, so the number box is never remounted mid-typing (the keyboard stays up). The
          whole box takes the tap (the unit beside the number too); VoiceOver reads the number box itself. */}
      <Pressable
        testID={`box-${testID}`}
        accessible={false}
        disabled={!editable}
        onPress={() => input.current?.focus()}
        style={[boxStyle, styles.boxRow]}
      >
        <View style={inside ? { width: numberBoxWidth({ value: shown, unit: cell.unit, weight: cell.field === 'weight' }, boxWidth) } : styles.fill}>
          {field}
        </View>
        {inside ? (
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            numberOfLines={1}
            importantForAccessibility="no"
            accessibilityElementsHidden
            style={[text('caption'), styles.unitInside]}
          >
            {cell.unit}
          </Text>
        ) : null}
      </Pressable>
      {invalid !== null ? (
        <Text testID={`invalid-${testID}`} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.invalidText]}>
          {invalid}
        </Text>
      ) : below ? (
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.centre, row.done && styles.ink]}>
          {cell.unit}
        </Text>
      ) : null}
    </View>
  );
}

/** A superset row's gaps: a little tighter, so "10 reps each" fits inside its box on a phone. */
const ROW_GAP_TIGHT = 4;
/** Extra room between ✓ and ··· (LG2 board): 12 pt with the row's gap, more than ✓'s hitSlop, so a tap never lands on the wrong one. */
const MORE_GAP = 8;
const noSubscribe = () => () => undefined;


type RowProps = {
  row: RowModel;
  /** "<page>-<exercise>": test ids are `<what>-<idKey>-<setIndex>`. */
  idKey: string;
  /** Superset rows have no column headings, so each box says its unit (inside it, or under it at large text). */
  unitBelow: boolean;
  /** A superset row: "B1" (or the ↓ Drop chip) in place of the set number. */
  rowLabel?: string;
  /** A superset row: its exercise's colour, for the B1 tag and the stripe down the row's left edge (LG1 board). */
  tone?: ExerciseTone;
  /** A round still to come: fainter suggestions. */
  faded?: boolean;
  /** The row's own ··· (superset rows): the set menu. */
  showMore?: boolean;
  /** "A2 Curl, ": the exercise, for screen readers, on a superset where rows of several exercises sit together. */
  exerciseLabel: string | null;
  units: Units;
  disabled?: boolean;
  /** The coach logs this workout: the row shows the coach's numbers and can't be changed. */
  readOnly?: boolean;
  /** The set the coach ticked last (read only): outlined so the client sees where the coach is. */
  recent?: boolean;
  /** The Last time column (straight and pick-one pages). */
  showLast?: boolean;
  /** Its page and place on the page (for ‹ › on the keyboard bar). */
  page?: number;
  order?: number;
  handlers: TableHandlers;
};

/**
 * One set: tag, number boxes, ✓. Long-press the row (its tag or the space around the boxes) for "Delete set". There
 * is no swipe on a row: a sideways swipe always changes the page.
 */
function SetRowLineView({
  row,
  idKey,
  unitBelow,
  exerciseLabel,
  units,
  disabled = false,
  readOnly = false,
  recent = false,
  showLast = false,
  rowLabel,
  tone,
  faded = false,
  showMore = false,
  page,
  order = 0,
  handlers,
}: RowProps) {
  const { logText: text, space, radius } = useTheme();
  // The outline follows the box being typed in (LG2 board); with no box focused, the set after the last tick (or the
  // coach's last tick, read only).
  const nav = useContext(FieldNavContext);
  const focus = useSyncExternalStore(nav?.subscribe ?? noSubscribe, () => {
    const f = nav?.focusedSet() ?? null;
    return f === null ? 'none' : f === row.setId ? 'me' : 'other';
  });
  // On a superset row a warm-up keeps its W and a drop its ↓ Drop; any other set shows the exercise's label (B1).
  const tagged = rowLabel !== undefined ? row.tagKind === 'warmup' || row.tagKind === 'drop' : row.tagKind !== 'normal';
  const tagText = rowLabel !== undefined && !tagged ? rowLabel : row.tag;
  const id = `${idKey}-${row.setIndex}`;
  const deletable = !disabled && !readOnly && row.deletable;
  const hasMenu = !disabled && !readOnly && (row.deletable || row.canDrop);
  // Units inside the boxes at normal text sizes (approved SS boards), under them once the row no longer fits.
  const { fontScale } = useWindowDimensions();
  const [boxWidth, setBoxWidth] = useState(0);
  const insidePrev = useRef<boolean | null>(null);
  let unitAt: 'none' | 'inside' | 'below' = 'none';
  if (unitBelow) {
    const cells = row.cells.map((c) => ({ value: c.value || c.placeholder, unit: c.unit, weight: c.field === 'weight' }));
    const inside = unitsInside(insidePrev.current, boxWidth, cells, fontScale);
    if (boxWidth > 0) insidePrev.current = inside;
    unitAt = inside ? 'inside' : 'below';
  }
  const locked = disabled || readOnly;
  const setWords = row.name.charAt(0).toLowerCase() + row.name.slice(1);
  const who = `${exerciseLabel ? `${exerciseLabel}, ` : ''}${row.name}, `;
  const canDrop = !disabled && !readOnly && row.canDrop;
  // VoiceOver's actions on a row: Add drop set and Delete set, as in its menu.
  const actions = [...(canDrop ? [DROP_ACTION] : []), ...(deletable ? [DELETE_ACTION] : [])];
  const onAction = (e: AccessibilityActionEvent) => {
    if (deletable && e.nativeEvent.actionName === 'delete') handlers.onDelete(row);
    if (canDrop && e.nativeEvent.actionName === 'addDrop') handlers.onAddDrop(row);
  };
  return (
    // Not one element for VoiceOver (accessible false): the boxes and ✓ stay separate.
    <Pressable accessible={false} onLongPress={hasMenu ? () => handlers.onRowMenu(row) : undefined}>
      <View
        testID={`set-${id}`}
        accessibilityActions={actions.length > 0 ? actions : undefined}
        onAccessibilityAction={onAction}
        style={[
          styles.row,
          styles.rowFrame,
          {
            gap: rowLabel !== undefined ? ROW_GAP_TIGHT : space[2],
            paddingVertical: space[1],
            paddingHorizontal: rowLabel !== undefined ? space[1] : space[2],
            borderRadius: radius.input,
          },
          row.done && styles.rowDone,
          (focus === 'me' || (focus === 'none' && (recent || (row.current && !readOnly)))) && styles.rowRecent,
        ]}
      >
        {tone ? <View pointerEvents="none" style={[styles.stripe, { backgroundColor: tone.accent }]} /> : null}
        <View style={[styles.tag, { width: tagColumnWidth(fontScale) }]}>
          {tagged || rowLabel !== undefined ? (
            <Badge
              testID={`tag-${id}`}
              label={tagText}
              tone={tagged ? 'drop' : (tone ?? 'surface')}
              shape={tagged ? 'pill' : 'tag'}
              onPress={tagged ? () => handlers.onTag(row) : undefined}
              onLongPress={hasMenu ? () => handlers.onRowMenu(row) : undefined}
              accessibilityLabel={tagged ? `${row.name}. What does ${row.tag} mean?` : row.name}
            />
          ) : (
            <Text
              testID={`tag-${id}`}
              accessibilityLabel={row.name}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={[text('sectionHeading'), styles.ink, styles.centre]}
            >
              {tagText}
            </Text>
          )}
        </View>
        {showLast ? (
          <Text
            testID={`last-${id}`}
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityLabel={row.last ? `Last time ${row.last}` : 'No last time'}
            style={[text('caption'), styles.lastCol]}
          >
            {row.last ?? '–'}
          </Text>
        ) : null}
        {row.cells.map((cell, ci) => (
          <Cell
            key={cell.field}
            cell={cell}
            row={row}
            who={who}
            units={units}
            testID={`actual-${cell.field}-${id}`}
            unitAt={unitAt}
            faded={faded}
            onWidth={ci === 0 && unitBelow ? setBoxWidth : undefined}
            disabled={disabled}
            readOnly={readOnly}
            nav={page === undefined ? null : { page, order: order * 10 + ci }}
            onType={(patch) => handlers.onType(row, patch)}
          />
        ))}
        <Pressable
          testID={`tick-${id}`}
          ph-label="log_set_done"
          disabled={locked}
          onPress={() => handlers.onTick(row)}
          hitSlop={4}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: row.done, disabled: locked }}
          accessibilityLabel={
            readOnly
              ? `${exerciseLabel ? `${exerciseLabel}, ` : ''}${setWords}${recent ? ', just ticked by your coach' : ''}`
              : `${row.done ? 'Untick' : 'Tick'} ${exerciseLabel ? `${exerciseLabel}, ` : ''}${setWords}`
          }
          accessibilityHint={readOnly ? READ_ONLY_HINT : undefined}
          style={({ pressed }) => [
            styles.tick,
            row.done ? styles.tickDone : styles.tickOpen,
            pressed && styles.pressed,
            // Read only keeps full colour (the coach's ticks must stay easy to read); an open one is dashed instead.
            readOnly ? !row.done && styles.tickReadOnly : disabled && styles.disabled,
          ]}
        >
          {/* An open tick is a blank circle (approved LT boards). */}
          {row.done ? (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.tickMark, styles.tickMarkDone]}>
              ✓
            </Text>
          ) : null}
        </Pressable>
        {showMore ? (
          hasMenu ? (
            <Pressable
              testID={`set-more-${id}`}
              onPress={() => handlers.onRowMenu(row)}
              accessibilityRole="button"
              accessibilityLabel={`More for ${exerciseLabel ? `${exerciseLabel}, ` : ''}${setWords}`}
              style={({ pressed }) => [styles.more, { marginLeft: MORE_GAP }, pressed && styles.pressed]}
            >
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.ink]}>
                ···
              </Text>
            </Pressable>
          ) : (
            <View style={[styles.moreSpace, { marginLeft: MORE_GAP }]} />
          )
        ) : null}
      </View>
    </Pressable>
  );
}

const sameCells = (a: CellModel[], b: CellModel[]) =>
  a.length === b.length && a.every((c, i) => c.value === b[i].value && c.placeholder === b[i].placeholder && c.unit === b[i].unit);

/** Redraws a row only when what it shows changed (every edit builds new row objects for the whole page). */
export const SetRowLine = memo(
  SetRowLineView,
  (a, b) =>
    a.handlers === b.handlers &&
    a.idKey === b.idKey &&
    a.units === b.units &&
    a.disabled === b.disabled &&
    a.readOnly === b.readOnly &&
    a.recent === b.recent &&
    a.unitBelow === b.unitBelow &&
    a.exerciseLabel === b.exerciseLabel &&
    a.row.setId === b.row.setId &&
    a.row.setIndex === b.row.setIndex &&
    a.row.done === b.row.done &&
    a.row.tag === b.row.tag &&
    a.row.name === b.row.name &&
    a.row.deletable === b.row.deletable &&
    a.row.last === b.row.last &&
    a.row.current === b.row.current &&
    a.row.canDrop === b.row.canDrop &&
    a.rowLabel === b.rowLabel &&
    a.tone === b.tone &&
    a.faded === b.faded &&
    a.showMore === b.showMore &&
    a.showLast === b.showLast &&
    a.page === b.page &&
    a.order === b.order &&
    sameCells(a.row.cells, b.row.cells),
);

/** Above this text size on a phone narrower than this, the Last time column goes (the number boxes need the room). */
const LAST_COLUMN_MAX_FONT_SCALE = 1.3;
const LAST_COLUMN_NARROW = 430;

function useShowLastColumn(): boolean {
  const { width, fontScale } = useWindowDimensions();
  return !(fontScale > LAST_COLUMN_MAX_FONT_SCALE && width < LAST_COLUMN_NARROW);
}

/** A straight exercise's sets: SET | LAST TIME | LB | REPS | ✓ (columns follow the tracking type), then + Add set. */
export function SetTable({
  rows,
  idKey,
  units,
  page,
  disabled,
  readOnly = false,
  recentSetId = null,
  handlers,
  onAddSet,
}: {
  rows: RowModel[];
  idKey: string;
  units: Units;
  /** The page it is on (for ‹ › on the keyboard bar). */
  page: number;
  disabled?: boolean;
  readOnly?: boolean;
  recentSetId?: string | null;
  handlers: TableHandlers;
  onAddSet: (() => void) | null;
}) {
  const { logText: text, space, radius } = useTheme();
  const { fontScale } = useWindowDimensions();
  const headings = rows[0]?.cells.map((c) => c.heading) ?? [];
  // No LAST TIME column without a last time (approved LT1 board).
  const showLast = useShowLastColumn() && rows.some((r) => r.last !== null);
  return (
    <View style={[styles.table, { borderRadius: radius.card, padding: space[2], gap: space[1] }]}>
      <View style={[styles.row, styles.rowFrame, { gap: space[2], paddingHorizontal: space[2] }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.tag, { width: tagColumnWidth(fontScale) }, styles.headingText]}>
          SET
        </Text>
        {showLast ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.lastCol, styles.headingText]}>
            LAST TIME
          </Text>
        ) : null}
        {headings.map((h) => (
          // One line ("LB EACH" shrinks a little rather than wrap, as on the LG3 board).
          <Text key={h} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.cell, styles.centre, styles.headingText]}>
            {h}
          </Text>
        ))}
        <View style={styles.tickSpace} />
      </View>
      {rows.map((row, i) => (
        <SetRowLine
          key={row.setId}
          row={row}
          idKey={idKey}
          unitBelow={false}
          exerciseLabel={null}
          units={units}
          disabled={disabled}
          readOnly={readOnly}
          recent={row.setId === recentSetId}
          showLast={showLast}
          page={page}
          order={i}
          handlers={handlers}
        />
      ))}
      {onAddSet ? <AddSetButton testID={`add-set-${idKey}`} onPress={onAddSet} /> : null}
    </View>
  );
}

export function AddSetButton({ testID, onPress, title = '+ Add set' }: { testID: string; onPress: () => void; title?: string }) {
  const { logText: text } = useTheme();
  return (
    <Pressable
      testID={testID}
      ph-label="log_add_set"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title.replace(/^\+ /, '')}
      style={({ pressed }) => [styles.addSet, pressed && styles.pressed]}
    >
      <Text style={text('sectionHeading')}>{title}</Text>
    </Pressable>
  );
}


const styles = StyleSheet.create({
  table: {},
  row: { flexDirection: 'row', alignItems: 'center' },
  rowFrame: { borderWidth: 2, borderColor: 'transparent' },
  // A ticked set (TH6): a sage row with a filled sage ✓. Colour is never the only sign: the ✓ says it too.
  rowDone: { backgroundColor: palette.successBg },
  lastCol: { width: 66, color: palette.text2 },
  flex: { flex: 1 },
  onInk: { color: palette.onSuccess },
  onPrimary: { color: palette.onPrimary },
  // Every row keeps the outline's width (clear), so outlining the current set never narrows its boxes.
  // The set being worked on: a clear text-colour frame, so it's obvious at a glance (review, build 12).
  rowRecent: { borderColor: palette.text },
  // The tag column: a fixed box, its badge or number centred in it (LG6 board), on every kind of row.
  // Its width is tagColumnWidth: fits "↓ Drop" (the widest badge) at the phone's text size, on every kind of row.
  tag: { minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center', textAlign: 'center' },
  stripe: { position: 'absolute', left: -2, top: 6, bottom: 6, width: 4, borderRadius: 2 },
  headingText: { minHeight: 0, letterSpacing: 0.6 },
  cell: { flex: 1 },
  input: {
    // TH6: 54 pt boxes (the logging size) with 24 pt bold numbers.
    minHeight: tapTarget.logging,
    backgroundColor: palette.card,
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
    color: palette.text,
    textAlign: 'center',
  },
  // A ticked set: borderless grey cells (approved LT boards), still editable.
  inputDone: { borderColor: 'transparent', backgroundColor: 'transparent' },
  // The box being typed in: the copper ring (the logger's "now editing" state, UI rules §3).
  inputFocused: { borderColor: palette.brand, borderWidth: 3 },
  // Read only: no box to type in, just the number on the row (dashed, so it doesn't look tappable).
  inputReadOnly: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: palette.text2 },
  inputInvalid: { borderColor: palette.error },
  invalidText: { color: palette.error, textAlign: 'center' },
  centre: { textAlign: 'center' },
  ink: { color: palette.text },
  boxRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  // The number itself: the box around it draws the border (boxStyle on its Pressable).
  number: { fontFamily: fontFamilyFor('sans', 800), fontSize: 24 },
  // A narrow box (a superset row or an iPhone SE): one step smaller so "132.5" still fits whole.
  numberNarrow: { fontSize: 20 },
  inputInner: { minHeight: tapTarget.logging - 2 * borderWidth.secondaryButton, borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 0, paddingVertical: 0 },
  fill: { flex: 1 },
  unitInside: { color: palette.text2, fontSize: 12 },
  more: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  moreSpace: { width: tapTarget.min },
  tick: {
    width: tapTarget.logging,
    height: tapTarget.logging,
    borderRadius: tapTarget.logging / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  tickSpace: { width: tapTarget.logging },
  tickOpen: { backgroundColor: 'transparent', borderColor: palette.line },
  tickDone: { backgroundColor: palette.success, borderColor: palette.success },
  tickReadOnly: { borderStyle: 'dashed', borderColor: palette.text2 },
  tickMark: { fontSize: 22 },
  tickMarkDone: { color: palette.onSuccess },
  pressed: { opacity: pressedOpacity },
  disabled: { opacity: 0.4 },
  addSet: { minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: KEYBOARD_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.card,
  },
  barArrow: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  barOff: { opacity: 0.3 },
  barDone: { minHeight: tapTarget.min, justifyContent: 'center', backgroundColor: palette.primary },
});
