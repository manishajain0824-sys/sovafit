import { selectionProps } from '../../theme/selection';
import type { UnitsLike } from '@caltracker/shared';
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  PanResponder,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  findNodeHandle,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
} from 'react-native';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { clockTyping, formatClock, parseClock, type ActualPatch, type StepField } from '@caltracker/shared';
import { TimeWheelSheet } from '@/components/log-v2/time-wheel-sheet';
import { ChevronIcon, TrashIcon } from '@/components/ui/icons';
import { boxPlaceholder, cellPlaceholder, invalidAnnouncement, readTyped, type CellModel, type DropButton, type RowModel } from '@/lib/log-flow-model';
import { setSwipeOpens } from '@/lib/row-swipe';
import { revealDelta } from '@/lib/keyboard-reveal';
import { fieldNeighbour, keyboardBarShown } from '@/lib/keyboard-bar';
import { setKeyboardProps } from '@/lib/set-keyboard';
import { timeWheelShouldOpen } from '@/lib/time-wheel-open';
import { pressIsTap, type Point } from '@/lib/tap-or-swipe';
import { Badge } from '@/components/ui/badge';
import { ExerciseDot, exerciseColour } from '@/components/ui/exercise-dot';
import { useReduceMotion } from '@/components/ui/button';
import { rowBoxes, rowNumberSize, tightHeading, tightHeadingSize, TIGHT_BOX_PAD } from '@/lib/superset-table';
import { numberBoxWidth, unitsInside } from '@/lib/unit-fit';
import { noteTakesRoom } from '@/lib/heading-size';
import { tagColumnWidth } from '@/lib/badge-style';
import { lastColumnWidth, useLogLayout } from '@/lib/log-layout';
import { fontFamilyFor } from '@/theme/fonts';
import { inputFill, palette, plannedText, pressedOpacity, smallPrimary } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { Divider } from '@/components/ui/divider';

/** iPad: the docked numbers keyboard, not the small floating pad (setKeyboardProps). */
const IS_PAD = Platform.OS === 'ios' && Platform.isPad;

const SPOKEN: Record<StepField, string> = { weight: 'weight', reps: 'reps', duration: 'time', distance: 'distance', incline: 'incline', level: 'level' };

/**
 * Numbers grow with the phone's text size up to this much; beyond it they would no longer fit their box. The cap was
 * 1.4 at the app's sizes: shared out over the logging pages' bigger text, the largest size in points stays the same.
 */
const MAX_FONT_SCALE = logMaxFontScale(1.4);
/** Below this box width (pt) the logging number steps down from 24 to 20 pt. */
const NARROW_BOX = 84;
/** A narrow box (a superset row or an iPhone SE): the number one step smaller (24 → 20) so "132.5" still fits whole. */
const NARROW_STEP = 4;
/**
 * The number size for every box on a row (rowNumberSize): the layout's size (a step smaller in a narrow box), smaller
 * for the whole row only when one of its numbers would not fit at the phone's text size. Undefined until the first box
 * has been measured: the box then uses the layout's size as before.
 */
export function useRowNumberSize(
  cells: readonly Pick<CellModel, 'value' | 'placeholder' | 'field'>[],
  boxWidth: number,
  boxes: { perRow: number; tight: boolean } | null = null,
): number | undefined {
  const layout = useLogLayout();
  const { fontScale } = useWindowDimensions();
  if (boxWidth <= 0) return undefined;
  const base = boxWidth < NARROW_BOX ? layout.number - NARROW_STEP : layout.number;
  // Classic rows (rowBoxes): each row's boxes in turn, the time box wider, all with the tighter padding.
  // Every row of a table has the same boxes, so the first row's shares apply to each row in turn.
  const shares = boxes ? rowBoxes(cells.slice(0, boxes.perRow).map((x) => x.field)).flex : null;
  const flex = shares && boxes ? cells.map((_, i) => shares[i % boxes.perRow] ?? 1) : undefined;
  return rowNumberSize(
    cells.map((c) => c.value || c.placeholder),
    boxWidth,
    base,
    Math.min(fontScale, MAX_FONT_SCALE),
    { ...(flex ? { flex } : {}), ...(boxes?.tight ? { pad: TIGHT_BOX_PAD } : {}) },
  );
}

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
  /** VoiceOver focus for each set row (its ✓), and a row asked for before it is back on screen (Undo of a delete). */
  private rows = new Map<string, () => void>();
  private pendingRow: string | null = null;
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
  /** A set row's VoiceOver focus (its ✓). */
  registerRow(setId: string, focus: () => void): () => void {
    this.rows.set(setId, focus);
    if (this.pendingRow === setId) {
      this.pendingRow = null;
      setTimeout(focus, FOCUS_AFTER_MS);
    }
    return () => {
      if (this.rows.get(setId) === focus) this.rows.delete(setId);
    };
  }
  /** Moves VoiceOver to a set's row once it is on screen (a set put back by Undo). */
  a11yFocusWhenReady(setId: string): void {
    this.pendingRow = setId;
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
   * Forgets the focused box now (logger v2: a move to another step hides the step that holds it, so its blur no longer
   * reaches here and the outline would otherwise stay).
   */
  forget(): void {
    if (this.blurTimer) clearTimeout(this.blurTimer);
    this.blurTimer = null;
    if (this.current === null && this.currentSet === null) return;
    this.current = null;
    this.currentSet = null;
    this.listeners.forEach((l) => l());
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
  /**
   * Scrolls a page so a rect (window y and height) ends above `bottom` (the pinned Next button), when it doesn't
   * already: the superset table's current round on open.
   */
  revealRect(page: number, y: number, h: number, bottom: number): void {
    const scroller = this.scrollers.get(page);
    if (scroller && y + h > bottom) scroller.scrollBy(y + h - bottom);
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
    return fieldNeighbour(this.fields.values(), here, delta)?.focus ?? null;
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

/**
 * Swipe left on a set row → "Delete set" (approved logger-changes board). A swipe that starts on a row moves the row;
 * anywhere else it still changes the page: the screen holds the page swipe while a finger is down on a row
 * (lockPager), and keeps one row open at a time (opened closes the one before).
 */
export type RowSwipeHost = {
  lockPager: (locked: boolean) => void;
  opened: (close: { current: () => void }) => void;
  /** A rightward swipe on a closed row: the page swipe it would have been (back a page). */
  pageBack: () => void;
  /**
   * Optional (logger v2): a finger went down on a row, `openHere` when it is the row whose Delete is open. Lets the
   * page close an open Delete when the touch lands anywhere else.
   */
  touched?: (openHere: boolean) => void;
};
export const RowSwipeContext = createContext<RowSwipeHost | null>(null);

/** A rightward swipe on a closed row this long (or this quick) goes back a page. */
const PAGE_BACK_DISTANCE = 60;
/** How far an open row slides: the width of its red "Delete set". */
const SWIPE_WIDTH = 112;
/** A sideways move past this (and clearly more sideways than up or down) is a row swipe, not a tap or a scroll. */
const SWIPE_START = 8;

/** A new box gets the cursor this long after it appears (the menu sheet closes first). */
const FOCUS_AFTER_MS = 350;
/** How long a blurred box waits for the next box's focus before the outline and the bar let go. */
const BLUR_SETTLE_MS = 80;

/** The see-through strip at the top of iOS 26's keypad, under the bar (filled so the page doesn't show through). */
const KEYPAD_GLASS = 64;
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
  const keyboardTop = useSyncExternalStore(nav.subscribeKeyboard, nav.keyboard);
  // Where the logging screen's bottom edge is in the window (the bar is drawn inside it).
  const layer = useRef<ComponentRef<typeof View>>(null);
  const [layerBottom, setLayerBottom] = useState<number | null>(null);
  const current = useSyncExternalStore(nav.subscribe, nav.snapshot);

  useEffect(() => {
    // Android has no keyboardWill* events: its Did* events still give the keypad's top, so the page makes room and
    // scrolls the focused row clear (the Android emulator check, 1 Dec 2026: a new drop-set row sat under the keypad),
    // and the same bar sits on it (Android = iPhone; Android plan A6). Android's own ✓ key still closes the keypad too.
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillChangeFrame' : 'keyboardDidShow', (e) => nav.keyboardAt(e.endCoordinates.screenY));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => nav.keyboardAt(null));
    return () => {
      show.remove();
      hide.remove();
      nav.keyboardAt(null);
    };
  }, [nav]);
  const measure = () => layer.current?.measureInWindow((_x, y, _w, h) => setLayerBottom(y + h));
  // The keyboard's frame is in screen points: only a full-screen app (not iPad Split View, Stage Manager or Android
  // split screen) can place the bar against it. Otherwise there is no bar; the keyboard's own hide key still closes it.
  const show = keyboardBarShown({ os: Platform.OS, window: win, screen, keyboardTop, layerBottom, focused: current !== null });
  const prev = show ? nav.neighbour(-1) : null;
  const next = show ? nav.neighbour(1) : null;
  return (
    <View ref={layer} onLayout={measure} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {show && layerBottom !== null && keyboardTop !== null ? (
        <View testID="keyboard-bar" style={[styles.bar, { bottom: layerBottom - keyboardTop, paddingHorizontal: space[2.5] }]}>
          {/* iOS 26's keypad has a see-through strip above its keys: fill it, so no row shows between the bar and the
              keys (design review, dark mode). Android's keypad is opaque from its top edge. */}
          {Platform.OS === 'ios' ? <View pointerEvents="none" style={styles.barUnder} /> : null}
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
  /** The row's ··· (no long press: a press held in a box opened it, coach report 2026-12-08): the set menu (Add drop set, Delete set). Only for a set that has either. */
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
  BW: 'Bodyweight. Type a number to add weight, optional.',
};

/** A pre-fill that is a number the box can hold ("60", "1:30"), not a word hint like "max". */
const NUMERIC = /^[\d.,:]+$/;

export function Cell({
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
  fontSize,
  numberSize,
  flex = 1,
  tight = false,
}: {
  cell: CellModel;
  row: RowModel;
  who: string;
  units: UnitsLike;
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
  /** The superset table: the number's size, worked out from its column's width (tableNumberSize), and a slimmer box. */
  fontSize?: (shown: string) => number;
  /** The row's one number size (useRowNumberSize); undefined: the layout's size. */
  numberSize?: number | undefined;
  /** Its share of the row (rowBoxes: a cardio row's time box is 1.5); 1 when not given. */
  flex?: number | undefined;
  /** 2 pt padding instead of 4 (a classic row of three or more boxes). */
  tight?: boolean | undefined;
}) {
  const { logText: text, space, radius, caret } = useTheme();
  const layout = useLogLayout();
  const { fontScale } = useWindowDimensions();
  const [boxWidth, setBoxWidth] = useState(0);
  const [draft, setDraft] = useState(cell.value);
  const [focused, setFocused] = useState(false);
  // A time box opens the 3-wheel picker (Luis #54) instead of the number pad.
  const [wheelOpen, setWheelOpenState] = useState(false);
  /** When the wheel sheet last closed: the focus iOS hands back to the box then must not reopen it. */
  const wheelClosedAt = useRef<number | null>(null);
  const setWheelOpen = (open: boolean) => {
    if (!open) wheelClosedAt.current = Date.now();
    setWheelOpenState(open);
  };
  const [invalid, setInvalid] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const box = useRef<ComponentRef<typeof View>>(null);
  /** Where the finger went down on the box: a press that ends a sideways swipe away is not a tap (Android). */
  const pressStart = useRef<Point | null>(null);
  /** The stored value when the box was focused: what an unreadable draft goes back to (nothing half-typed is kept). */
  const atFocus = useRef(cell.value);
  const restoreFocusValue = () => {
    if (cell.value === atFocus.current) return;
    const back = readTyped(cell.field, atFocus.current, units, row.done);
    if (back.kind === 'ok') onType(back.patch);
  };
  const commitWheel = (clock: string) => {
    const read = readTyped('duration', clock, units, row.done);
    if (read.kind === 'ok') onType(read.patch);
    setWheelOpen(false);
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
  // "level" is its own unit ("level in level" would read twice); "%" is read as a word.
  const spokenUnit = cell.field === 'reps' || cell.field === 'level' ? '' : cell.field === 'incline' ? ' in percent' : ` in ${cell.unit}`;
  const label = `${who}${cell.assist ? 'assist' : SPOKEN[cell.field]}${spokenUnit}${cell.note ? `, ${cell.note}` : ''}`;
  // Read only, a set still to come shows the plan in grey (approved LG5 board), never "–" when there is one.
  const shown = draft || cellPlaceholder(cell, row.done) || '–';
  // A straight page's weight unit is in its column header ("LB EACH" / "LB", build 13; unitAt 'none'). A superset row
  // has no header, so its weight box carries "lb" / "kg" like the reps box carries "reps" (owner, 30 Nov), except
  // while the box has no number at all ("–"). VoiceOver hears the unit either way (label above).
  const showUnit = cell.field !== 'weight' || shown !== '–';
  const inside = unitAt === 'inside' && showUnit;
  // Logger v2's added weight: "+" before a number (never before the faint "BW").
  const withPrefix = cell.prefix !== undefined && NUMERIC.test(shown);
  const below = unitAt === 'below' && showUnit;
  const boxStyle = [
    styles.input,
    { minHeight: layout.box, borderRadius: radius.input, paddingHorizontal: fontSize || tight ? 2 : space[1] },
    row.done && styles.inputDone,
    readOnly && styles.inputReadOnly,
    focused && styles.inputFocused,
    invalid !== null && styles.inputInvalid,
  ];
  const field = (
    <TextInput
      selectionColor={caret}
      {...selectionProps}
      ref={input}
      testID={testID}
      value={draft}
      editable={editable}
      accessibilityState={{ disabled: disabled || readOnly }}
      // iPhone: the number pad and no return key type (React Native would add its own Done row above the keypad; see
      // KeyboardBar). iPad: the docked numbers keyboard, whose return key closes it.
      {...setKeyboardProps(cell.field, IS_PAD)}
      // The box's Pressable takes every touch and focuses this box: the box under the finger when it went down, even
      // if the list moved before it lifted (approved LG2 board: a tap focuses exactly the tapped box).
      pointerEvents="none"
      selectTextOnFocus
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      accessibilityLabel={label}
      accessibilityHint={invalid ?? (readOnly ? READ_ONLY_HINT : (WORD_HINTS[cell.placeholder.replace(/kg|lb/, 'unit')] ?? undefined))}
      placeholder={boxPlaceholder(cell, row.done)}
      placeholderTextColor={faded ? palette.borderStrong : plannedText}
      onFocus={() => {
        if (cell.field === 'duration') {
          input.current?.blur();
          if (timeWheelShouldOpen({ now: Date.now(), open: wheelOpen, closedAt: wheelClosedAt.current })) setWheelOpen(true);
          return;
        }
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
      style={[
        text('sectionHeading'),
        styles.number,
        {
          fontSize: fontSize
            ? fontSize(draft || cell.placeholder)
            : (numberSize ?? (boxWidth > 0 && boxWidth < NARROW_BOX ? layout.number - NARROW_STEP : layout.number)),
        },
        styles.inputInner,
        { minHeight: layout.box - 2 * borderWidth.secondaryButton, textAlign: inside ? 'right' : 'center' },
      ]}
    />
  );
  return (
    <View
      ref={box}
      style={[styles.cell, flex !== 1 && { flex }, { gap: space[1] / 2 }]}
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
        onPressIn={(e) => {
          pressStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        }}
        onPress={(e) => {
          // Android: a sideways swipe that started on the box (row Delete, step change) doesn't focus it.
          if (!pressIsTap(Platform.OS, pressStart.current, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })) return;
          input.current?.focus();
        }}
        style={[boxStyle, styles.boxRow]}
      >
        {withPrefix ? (
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} importantForAccessibility="no" accessibilityElementsHidden style={[text('sectionHeading'), styles.number, { fontSize: layout.number }, draft === '' && { color: plannedText }]}>
            {cell.prefix}
          </Text>
        ) : null}
        {/* With a "+" before it the number hugs its text, so "+25" stays together in the middle of the box. */}
        <View style={inside ? { width: numberBoxWidth({ value: shown, unit: cell.unit, weight: cell.field === 'weight' }, boxWidth, layout.number) } : withPrefix ? undefined : styles.fill}>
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
      {wheelOpen ? (
        <TimeWheelSheet
          visible
          title="Set time"
          seconds={[cell.value, cell.placeholder].map((t) => parseClock(t)).find((n): n is number => typeof n === 'number' && Number.isFinite(n)) ?? null}
          confirmLabel="Set time"
          onClose={() => setWheelOpen(false)}
          onClear={row.done ? undefined : () => commitWheel('')}
          onConfirm={(sec) => commitWheel(formatClock(sec))}
        />
      ) : null}
      {cell.note ? (
        // "lifted" under a number ticked as a lifted weight (approved 25 Dec 2026): over the row's spare room, so the row keeps its height; at large text on its own line, as the number fills that room. VoiceOver has it in the box's label.
        <Text testID={`note-${testID}`} importantForAccessibility="no" accessibilityElementsHidden pointerEvents="none" maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('caption'), noteTakesRoom(fontScale) ? styles.cellNoteBelow : styles.cellNote]}>
          {cell.note}
        </Text>
      ) : null}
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
  /**
   * A superset row: its exercise's place (0 = the first). Its number on its colour stands in place of the set number
   * (a warm-up keeps W and a drop ↓ Drop), with a stripe of that colour down the row's left edge (logger-changes board).
   */
  exerciseIndex?: number;
  /** What the row slides over: the page (straight) or the round card (superset), so the red stays hidden at rest. */
  surface?: 'page' | 'card';
  /** A round still to come: fainter suggestions. */
  faded?: boolean;
  /** The row's own ···: the set menu (Add drop set, Delete set). */
  showMore?: boolean;
  /** "A2 Curl, ": the exercise, for screen readers, on a superset where rows of several exercises sit together. */
  exerciseLabel: string | null;
  units: UnitsLike;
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
  /** The table's one number size for every row (useRowNumberSize over all its rows); undefined: the row works it out. */
  numberSize?: number | undefined;
  /** Tells the table how wide a box is, for numberSize. */
  onBoxWidth?: ((width: number) => void) | undefined;
};

/**
 * One set: tag, number boxes, ✓, ···. Long-press the row (its tag or the space around the boxes) or its ··· for the
 * set menu; swipe it left for a red "Delete set", clipped inside the row's rounded box (logger-changes board). The last
 * set can't go: its swipe springs back.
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
  exerciseIndex,
  surface = 'page',
  faded = false,
  showMore = false,
  page,
  order = 0,
  handlers,
  numberSize: tableNumberSize,
  onBoxWidth,
}: RowProps) {
  const { logText: text, space, radius } = useTheme();
  const layout = useLogLayout();
  // The outline follows the box being typed in (LG2 board); with no box focused, the set after the last tick (or the
  // coach's last tick, read only).
  const nav = useContext(FieldNavContext);
  const focus = useSyncExternalStore(nav?.subscribe ?? noSubscribe, () => {
    const f = nav?.focusedSet() ?? null;
    return f === null ? 'none' : f === row.setId ? 'me' : 'other';
  });
  const superset = exerciseIndex !== undefined;
  // On a superset row a warm-up keeps its W and a drop its ↓ Drop; any other set shows the exercise's number dot.
  const tagged = superset ? row.tagKind === 'warmup' || row.tagKind === 'drop' : row.tagKind !== 'normal';
  const tagText = row.tag;
  const id = `${idKey}-${row.setIndex}`;
  const deletable = !disabled && !readOnly && row.deletable;
  // Delete set is always in the menu (off on the last set, saying why).
  const hasMenu = !disabled && !readOnly;
  const swipe = useRowSwipe(hasMenu, deletable, () => handlers.onDelete(row));
  const tickRef = useRef<ComponentRef<typeof Pressable>>(null);
  useEffect(() => {
    if (!nav) return;
    return nav.registerRow(row.setId, () => {
      const tag = tickRef.current ? findNodeHandle(tickRef.current) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    });
  }, [nav, row.setId]);
  // Units inside the boxes at normal text sizes (approved SS boards), under them once the row no longer fits.
  const { fontScale } = useWindowDimensions();
  const [boxWidth, setBoxWidth] = useState(0);
  const insidePrev = useRef<boolean | null>(null);
  let unitAt: 'none' | 'inside' | 'below' = 'none';
  if (unitBelow) {
    const cells = row.cells.map((c) => ({ value: c.value || c.placeholder, unit: c.unit, weight: c.field === 'weight' }));
    const inside = unitsInside(insidePrev.current, boxWidth, cells, fontScale, layout.number);
    if (boxWidth > 0) insidePrev.current = inside;
    unitAt = inside ? 'inside' : 'below';
  }
  const boxes = rowBoxes(row.cells.map((c) => c.field));
  const ownNumberSize = useRowNumberSize(row.cells, boxWidth, { perRow: row.cells.length, tight: boxes.tight });
  const numberSize = tableNumberSize ?? ownNumberSize;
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
    <View
      testID={`swipe-${id}`}
      style={[styles.swipeBox, { borderRadius: radius.input }]}
      {...swipe.handlers}
    >
      {swipe.revealed ? (
        <View style={[styles.behind, { borderRadius: radius.input }]}>
          <Pressable
            testID={`swipe-delete-${id}`}
            onPress={swipe.confirm}
            disabled={!deletable}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${setWords}`}
            style={({ pressed }) => [styles.swipeDelete, { gap: space[1] }, pressed && styles.pressed]}
          >
            <TrashIcon size={18} color={palette.onError} />
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} adjustsFontSizeToFit style={[text('caption'), styles.swipeDeleteText]}>
              Delete set
            </Text>
          </Pressable>
        </View>
      ) : null}
      <Animated.View style={[{ transform: [{ translateX: swipe.x }], borderRadius: radius.input }, swipe.revealed && (surface === 'card' ? styles.onCard : styles.onPage)]}>
    {/* Not one element for VoiceOver (accessible false): the boxes and ✓ stay separate. */}
    <Pressable accessible={false} onPress={swipe.open ? swipe.close : undefined}>
      <View
        testID={`set-${id}`}
        accessibilityActions={actions.length > 0 ? actions : undefined}
        onAccessibilityAction={onAction}
        style={[
          styles.row,
          styles.rowFrame,
          {
            gap: superset ? ROW_GAP_TIGHT : space[2],
            paddingVertical: space[1],
            paddingHorizontal: superset ? space[1] : space[2],
            borderRadius: radius.input,
          },
          row.done && styles.rowDone,
          (focus === 'me' || (focus === 'none' && (recent || (row.current && !readOnly)))) && styles.rowRecent,
        ]}
      >
        {superset ? <View pointerEvents="none" style={[styles.stripe, { backgroundColor: exerciseColour(exerciseIndex) }]} /> : null}
        <View style={[styles.tag, { width: tagColumnWidth(fontScale) }]}>
          {tagged ? (
            <Badge
              testID={`tag-${id}`}
              label={tagText}
              tone="drop"
              shape="pill"
              onPress={() => handlers.onTag(row)}
              onLongPress={hasMenu ? () => handlers.onRowMenu(row) : undefined}
              accessibilityLabel={`${row.name}. What does ${row.tagKind === 'failure' ? 'to failure' : row.tag} mean?`}
            />
          ) : superset ? (
            <ExerciseDot testID={`tag-${id}`} index={exerciseIndex} accessible={false} />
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
            style={[text('caption'), styles.lastCol, { width: lastColumnWidth(layout, fontScale, MAX_FONT_SCALE) }]}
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
            onWidth={
              ci === 0
                ? (w) => {
                    // The width of a 1-wide box (the first may be the wider time box).
                    const unit = w / (boxes.flex[0] ?? 1);
                    setBoxWidth(unit);
                    onBoxWidth?.(unit);
                  }
                : undefined
            }
            numberSize={numberSize}
            flex={boxes.flex[ci]}
            tight={boxes.tight}
            disabled={disabled}
            readOnly={readOnly}
            nav={page === undefined ? null : { page, order: order * 10 + ci }}
            onType={(patch) => handlers.onType(row, patch)}
          />
        ))}
        <Pressable
          ref={tickRef}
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
            { width: layout.box, height: layout.box, borderRadius: layout.box / 2 },
            row.done ? styles.tickDone : styles.tickOpen,
            pressed && styles.pressed,
            // Read only keeps full colour (the coach's ticks must stay easy to read); an open one is dashed instead.
            readOnly ? !row.done && styles.tickReadOnly : disabled && styles.disabled,
          ]}
        >
          {/* An open tick is a blank circle (approved LT boards). */}
          {row.done ? (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.tickMark, layout.tablet && styles.tickMarkTablet, styles.tickMarkDone]}>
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
      </Animated.View>
    </View>
  );
}

/**
 * The row's swipe (built-in PanResponder + Animated, no new native module): left reveals "Delete set"; past half way
 * (or a quick flick) it stays open, else it slides back. A row that can't be deleted gives a little, then springs back.
 */
export function useRowSwipe(enabled: boolean, deletable: boolean, onDelete: () => void) {
  const host = useContext(RowSwipeContext);
  const reduceMotion = useReduceMotion();
  const x = useRef(new Animated.Value(0)).current;
  const [revealed, setRevealed] = useState(false);
  const [open, setOpen] = useState(false);
  const state = useRef({ open: false, deletable, enabled, onDelete, swiping: false, holding: false, startX: 0, startY: 0, wasOpen: false });
  state.current.deletable = deletable;
  state.current.enabled = enabled;
  state.current.onDelete = onDelete;
  const settle = (to: number, done?: () => void) => {
    const anim = reduceMotion
      ? Animated.timing(x, { toValue: to, duration: 0, useNativeDriver: true })
      : Animated.spring(x, { toValue: to, useNativeDriver: true, bounciness: 0, speed: 20 });
    anim.start(() => done?.());
  };
  const close = () => {
    state.current.open = false;
    setOpen(false);
    settle(0, () => {
      if (!state.current.open) setRevealed(false);
    });
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  /** Holds or lets go of the page swipe; remembered, so a row that goes mid-gesture never leaves the pager held. */
  const hold = (on: boolean) => {
    state.current.holding = on;
    host?.lockPager(on);
  };
  useEffect(
    () => () => {
      if (state.current.holding) host?.lockPager(false);
    },
    [host],
  );
  const letGoRef = useRef<(dx: number, vx: number) => void>(() => undefined);
  letGoRef.current = (dx, vx) => {
    hold(false);
    if (state.current.deletable && setSwipeOpens((state.current.open ? -SWIPE_WIDTH : 0) + dx, vx, SWIPE_WIDTH)) {
      state.current.open = true;
      setOpen(true);
      host?.opened(closeRef);
      settle(-SWIPE_WIDTH);
    } else {
      close();
    }
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        // Leftward reveals Delete set (rightward only closes an open row; on a closed row it is a page swipe back, seen
        // by the raw touch handlers below).
        onMoveShouldSetPanResponderCapture: (_e, g) =>
          state.current.enabled && Math.abs(g.dx) > SWIPE_START && Math.abs(g.dx) > Math.abs(g.dy) * 1.5 && (g.dx < 0 || state.current.open),
        onPanResponderGrant: () => {
          state.current.swiping = true;
          hold(true);
          setRevealed(true);
          x.stopAnimation();
        },
        onPanResponderMove: (_e, g) => {
          const base = state.current.open ? -SWIPE_WIDTH : 0;
          // The last set: a little give (a third of the finger), never far enough to delete.
          const v = state.current.deletable ? Math.max(-SWIPE_WIDTH * 1.4, Math.min(0, base + g.dx)) : Math.max(-SWIPE_WIDTH / 3, Math.min(0, g.dx / 3));
          x.setValue(v);
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_e, g) => letGoRef.current(g.dx, g.vx),
        // The system took the finger: the row settles by where it is, it doesn't snap shut.
        onPanResponderTerminate: (_e, g) => letGoRef.current(g.dx, 0),
      }),
    [host, x],
  );
  return {
    x,
    revealed,
    open,
    close,
    confirm: () => {
      state.current.open = false;
      setOpen(false);
      x.setValue(0);
      setRevealed(false);
      state.current.onDelete();
    },
    handlers: {
      ...pan.panHandlers,
      // A finger down on a row holds the page swipe, so a sideways swipe there moves the row, not the page.
      onTouchStart: enabled
        ? (e: GestureResponderEvent) => {
            state.current.startX = e.nativeEvent.pageX;
            state.current.startY = e.nativeEvent.pageY;
            state.current.swiping = false;
            state.current.wasOpen = state.current.open;
            host?.touched?.(state.current.open);
            hold(true);
          }
        : undefined,
      onTouchEnd: enabled
        ? (e: GestureResponderEvent) => {
            hold(false);
            // A clear rightward swipe on a closed row, not taken as a row swipe: the page swipe back it would have been.
            const dx = e.nativeEvent.pageX - state.current.startX;
            const dy = e.nativeEvent.pageY - state.current.startY;
            if (!state.current.swiping && !state.current.wasOpen && dx > PAGE_BACK_DISTANCE && dx > Math.abs(dy) * 1.5) host?.pageBack();
            // A host that tracks touches (logger v2): a tap on an open row (its boxes included) closes its Delete,
            // unless the tap was Delete itself (that deletes, and the row is no longer open by then).
            if (host?.touched && state.current.wasOpen && !state.current.swiping && Math.abs(dx) < 10 && Math.abs(dy) < 10) {
              setTimeout(() => {
                if (state.current.open) closeRef.current();
              }, 0);
            }
          }
        : undefined,
      onTouchCancel: enabled ? () => hold(false) : undefined,
    },
  };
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
    a.exerciseIndex === b.exerciseIndex &&
    a.surface === b.surface &&
    a.faded === b.faded &&
    a.showMore === b.showMore &&
    a.showLast === b.showLast &&
    a.page === b.page &&
    a.order === b.order &&
    a.numberSize === b.numberSize &&
    a.onBoxWidth === b.onBoxWidth &&
    sameCells(a.row.cells, b.row.cells),
);

/** Above this text size on a phone narrower than this, the Last time column goes (the number boxes need the room). */
const LAST_COLUMN_MAX_FONT_SCALE = 1.3;
const LAST_COLUMN_NARROW = 430;

/**
 * With each row's ··· (logger-changes board) a phone narrower than this has no room for the LAST TIME column too: the
 * number boxes would drop under ~35 pt. There, last time shows as one line under the exercise's name instead.
 */
const LAST_COLUMN_WITH_MORE = 430;

export function useShowLastColumn(withMore: boolean): boolean {
  const { width, fontScale } = useWindowDimensions();
  if (withMore && width < LAST_COLUMN_WITH_MORE) return false;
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
  drop,
  onDrop,
  showMore = true,
  addTitle = '+ Add set',
  tagHeading = 'SET',
}: {
  rows: RowModel[];
  idKey: string;
  units: UnitsLike;
  /** The page it is on (for ‹ › on the keyboard bar). */
  page: number;
  disabled?: boolean;
  readOnly?: boolean;
  recentSetId?: string | null;
  handlers: TableHandlers;
  onAddSet: (() => void) | null;
  /** "↓ Drop set" beside "+ Add set": where the drop goes, or why it can't (logger-changes board). */
  drop: DropButton;
  onDrop: (afterSetId: string) => void;
  /** Each row's ··· (off read only). */
  showMore?: boolean;
  /** "+ Add set", or "+ Add interval" for cardio (rowWords). */
  addTitle?: string;
  /** The first column's heading: "SET", or "#" for cardio. */
  tagHeading?: string;
}) {
  const { logText: text, space, radius } = useTheme();
  const layout = useLogLayout();
  const box = layout.box;
  const { fontScale } = useWindowDimensions();
  const headings = rows[0]?.cells.map((c) => c.heading) ?? [];
  // One number size for every row of the exercise, so rows never differ (a long weight on one set shrinks them all).
  const [cellWidth, setCellWidth] = useState(0);
  const perRow = rows[0]?.cells.length ?? 0;
  const headingBoxes = rowBoxes(rows[0]?.cells.map((c) => c.field) ?? []);
  const numberSize = useRowNumberSize(
    rows.flatMap((r) => r.cells),
    cellWidth,
    { perRow, tight: headingBoxes.tight },
  );
  // A row of three or more boxes: two short heading lines ("DIST" over "MI"), all one size (tightHeadingSize).
  const captionSize = text('caption').fontSize ?? 12;
  const shownHeadings = headingBoxes.tight ? headings.map(tightHeading) : headings;
  const headingSize = headingBoxes.tight
    ? tightHeadingSize(
        shownHeadings,
        headingBoxes.flex.map((f) => cellWidth * f),
        captionSize,
        Math.min(fontScale, MAX_FONT_SCALE),
      )
    : null;
  // No LAST TIME column without a last time (approved LT1 board).
  const showLast = useShowLastColumn(showMore) && rows.some((r) => r.last !== null);
  return (
    <View style={[styles.table, { borderRadius: radius.card, padding: space[2], gap: space[1] }]}>
      <View style={[styles.row, styles.rowFrame, { gap: space[2], paddingHorizontal: space[2] }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.tag, { width: tagColumnWidth(fontScale) }, styles.headingText]}>
          {tagHeading}
        </Text>
        {showLast ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.lastCol, { width: lastColumnWidth(layout, fontScale, MAX_FONT_SCALE) }, styles.headingText]}>
            LAST TIME
          </Text>
        ) : null}
        {headings.map((h, hi) => (
          // One line ("LB EACH" shrinks a little rather than wrap, as on the LG3 board). As wide as its boxes
          // (rowBoxes); a row of three or more boxes has two short lines at one size for all (headingSize).
          <Text
            key={h}
            numberOfLines={headingSize === null ? 1 : 2}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityLabel={h}
            style={[
              text('caption'),
              styles.cell,
              (headingBoxes.flex[hi] ?? 1) !== 1 && { flex: headingBoxes.flex[hi] },
              styles.centre,
              styles.headingText,
              headingSize !== null && { fontSize: headingSize },
            ]}
          >
            {shownHeadings[hi]}
          </Text>
        ))}
        <View style={[styles.tickSpace, { width: box }]} />
        {showMore ? <View style={[styles.moreSpace, { marginLeft: MORE_GAP }]} /> : null}
      </View>
      {rows.map((row, i) => (
        <View key={row.setId}>
          <SetRowLine
            row={row}
            idKey={idKey}
            unitBelow={false}
            exerciseLabel={null}
            units={units}
            disabled={disabled}
            readOnly={readOnly}
            recent={row.setId === recentSetId}
            showLast={showLast}
            showMore={showMore}
            page={page}
            order={i}
            handlers={handlers}
            numberSize={numberSize}
            onBoxWidth={setCellWidth}
          />
          <SpeedCaption row={row} idKey={idKey} />
        </View>
      ))}
      {onAddSet ? (
        <SetActions idKey={idKey} addTestID={`add-set-${idKey}`} addTitle={addTitle} onAdd={onAddSet} drop={drop} onDrop={onDrop} />
      ) : null}
    </View>
  );
}

/**
 * "↓ Drop set" beside "+ Add set" (or "+ Add round"), same text-button style, and the line under them: where the drop
 * goes, or why it can't. Off = the same button at 50%, still focusable; tapping it says the reason (UI rules §4.2).
 */
export function SetActions({
  idKey,
  addTestID,
  addTitle,
  onAdd,
  drop,
  onDrop,
}: {
  idKey: string;
  addTestID: string;
  addTitle: string;
  onAdd: () => void;
  drop: DropButton;
  onDrop: (afterSetId: string) => void;
}) {
  const { logText: text } = useTheme();
  // Cardio: no drop sets, so only "+ Add interval".
  if (drop.kind === 'none') {
    return (
      <View style={styles.actions}>
        <AddSetButton testID={addTestID} onPress={onAdd} title={addTitle} />
      </View>
    );
  }
  const off = drop.kind === 'off';
  const line = drop.kind === 'ready' ? drop.hint : drop.reason;
  return (
    <View>
      <View style={styles.actions}>
        <Pressable
          testID={`drop-set-${idKey}`}
          ph-label="log_drop_set"
          onPress={() => (drop.kind === 'ready' ? onDrop(drop.afterSetId) : AccessibilityInfo.announceForAccessibility(drop.reason))}
          accessibilityRole="button"
          accessibilityLabel="Drop set"
          accessibilityState={{ disabled: off }}
          style={({ pressed }) => [styles.addSet, off && styles.actionOff, pressed && !off && styles.pressed]}
        >
          <Text style={text('sectionHeading')}>↓ Drop set</Text>
        </Pressable>
        <AddSetButton testID={addTestID} onPress={onAdd} title={addTitle} />
      </View>
      {/* Read right after the button: where the drop goes, or why it can't (tapping it off says so too). */}
      <Text testID={`drop-hint-${idKey}`} style={[text('caption'), styles.actionHint]}>
        {line}
      </Text>
    </View>
  );
}

/**
 * Cardio: the session's average speed and pace under its row ("6.4 km/h · 9:22 /km"), worked out from its time and
 * distance (typed, or the pre-fill). Read only and small; nothing until both are filled.
 */
export function SpeedCaption({ row, idKey }: { row: Pick<RowModel, 'speed' | 'setIndex'>; idKey: string }) {
  const { logText: text } = useTheme();
  if (!row.speed) return null;
  return (
    <Text
      testID={`speed-${idKey}-${row.setIndex}`}
      accessibilityLabel={`Average ${row.speed.spoken}`}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={[text('caption'), styles.speed]}
    >
      {row.speed.text}
    </Text>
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
  // Its width is lastColumnWidth (66 pt on a phone; on iPad it grows with the text).
  lastCol: { color: palette.text2 },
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
  cellNoteBelow: { textAlign: 'center', color: palette.text2, fontSize: 12 },
  cellNote: { position: 'absolute', left: 0, right: 0, bottom: 0, textAlign: 'center', color: palette.text2, fontSize: 12 },
  input: {
    // TH6: 54 pt boxes (the logging size) with 24 pt bold numbers.
    minHeight: tapTarget.logging,
    backgroundColor: inputFill,
    borderWidth: borderWidth.secondaryButton,
    borderColor: palette.line,
    color: palette.text,
    textAlign: 'center',
  },
  // A ticked set: borderless grey cells (approved LT boards), still editable.
  inputDone: { borderColor: 'transparent', backgroundColor: 'transparent' },
  // The box being typed in: the copper ring (the logger's "now editing" state, UI rules §3).
  // Painter G1: the focused cell is the primary ring (no green for accents, rule 16).
  inputFocused: { borderColor: palette.primary, borderWidth: 3 },
  // Read only: no box to type in, just the number on the row (dashed, so it doesn't look tappable).
  inputReadOnly: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: palette.text2 },
  inputInvalid: { borderColor: palette.error },
  invalidText: { color: palette.error, textAlign: 'center' },
  centre: { textAlign: 'center' },
  ink: { color: palette.text },
  boxRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  // The number itself: the box around it draws the border (boxStyle on its Pressable). Its size is the layout's
  // (24 pt on a phone, bigger on iPad), NARROW_STEP smaller in a narrow box.
  number: { fontFamily: fontFamilyFor('sans', 800) },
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
  tickMarkTablet: { fontSize: 26 },
  tickMarkDone: { color: palette.onSuccess },
  pressed: { opacity: pressedOpacity },
  disabled: { opacity: 0.4 },
  addSet: { minHeight: tapTarget.min, minWidth: tapTarget.min, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  // "↓ Drop set" and "+ Add set" side by side, the line saying where the drop goes under them.
  actions: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center' },
  // Disabled = the same button at 50% (UI rules §4.2): still focusable, says why.
  actionOff: { opacity: 0.5 },
  actionHint: { color: palette.text2, textAlign: 'center' },
  // The cardio speed caption: muted, right under the row's numbers.
  speed: { color: palette.text2, textAlign: 'center', marginTop: 2 },
  // The row's swipe: the red "Delete set" sits behind it, clipped inside the row's own rounded box.
  swipeBox: { overflow: 'hidden' },
  behind: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: palette.error, alignItems: 'flex-end', justifyContent: 'center' },
  swipeDelete: { width: SWIPE_WIDTH, height: '100%', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  swipeDeleteText: { color: palette.onError, fontFamily: fontFamilyFor('sans', 800) },
  onPage: { backgroundColor: palette.bg },
  onCard: { backgroundColor: palette.card },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: KEYBOARD_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.card,
  },
  barUnder: { position: 'absolute', left: 0, right: 0, top: KEYBOARD_BAR_HEIGHT, height: KEYPAD_GLASS, backgroundColor: palette.card },
  barArrow: { width: tapTarget.min, height: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  barOff: { opacity: 0.3 },
  barDone: { minHeight: tapTarget.min, justifyContent: 'center', backgroundColor: smallPrimary },
});
