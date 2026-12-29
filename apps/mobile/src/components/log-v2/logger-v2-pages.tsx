// Logger v2 (see lib/logger-v2-flag.ts for who sees it): the logging screen of the approved interactive mock-up
// (version 16, 1 Dec 2026; ~/sovafit-ops/mockups/logger-luis-direction). It replaces only how the pages draw. The log,
// its store and sync, and every edit (the same PageHandlers, sheets and Undo bar the classic logger uses) stay as they
// are.
//
// One fixed path of steps (shared loggerStops): a single exercise is one step; a superset is one step per exercise per
// round, 1 → 2 (→ 3), then the next round. Prev / Next and a swipe either way move one step; every step is reachable
// both ways, whatever is ticked.
//
//   header: ×, the workout's name ▾ (the overview): singles "Upper / Exercise 2 of 7 ▾", supersets "Upper ▾"; both
//     "12 min in" on the right (singles too since the coach's feedback, 8 Dec)
// Next never asks about sets not ticked (the mock-up has no such question, and a swipe never asked either); Finish
// workout shows on the last step even with nothing ticked; with sets still open anywhere it asks first in a confirm box
// (the app's Alert, as the classic logger's leave prompt; lib/logger-v2-finish.ts).
//   single exercise: picture + name (How to), Rest, Last, •••  |  superset: "Superset A · Round 2 of 3" + order dots,
//     then the strip (the current exercise's bigger card, side cards from the same superset only)
//   History | Notes
//   Sets card (a superset outlines the current round's row)
//   footer: single "Next: <exercise>" / "Finish workout"; superset ‹ Prev · Skip superset · Next › (the last superset's
//     Skip finishes the workout)
// After a superset's round set is ticked, it moves on by itself after a short "Moving to … Stay" pause.
// Moving between steps (lib/logger-v2-transition.ts): the steps are drawn side by side as layers (StepBody, each live
// from the log) and slide together like pages; a swipe drags them with the finger, the neighbours beside; a move that
// interrupts a move starts from where everything is. With a screen reader on, the body stays one element and changes
// in place (focus stays on the control the person is using).
import type { UnitsLike } from '@caltracker/shared';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Alert, Animated, Easing, Keyboard, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  loggerNextLabel,
  nextStop,
  prevStop,
  ADD_EXERCISE_LIMIT,
  canAddLogExercise,
  canAddToSuperset,
  canSplitFromSuperset,
  canSupersetWithNew,
  supersetPartners,
  exerciseStop,
  SUPERSET_FULL,
  skipSupersetStop,
  stopKey,
  moveName,
  stopName,
  supersetWithNextName,
  tickedSetStop,
  openSetCount,
  workoutSetProgress,
  type ProgressionHistory,
  type Stop,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { ActionMenu, type MenuItem } from '@/components/log/action-menu';
import type { PageHandlers } from '@/components/log/log-pages';
import { FieldNavContext, RowSwipeContext, type RowSwipeHost, type TableHandlers } from '@/components/log/set-table';
import { CloseButton } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import type { LastResults } from '@/lib/log-api';
import { buildPage, elapsedLabel, type ExerciseModel, type FlowPlace, type FlowSection } from '@/lib/log-flow-model';
import { LogLayoutOverride, useLogLayout } from '@/lib/log-layout';
import { isCompact, loggerV2Layout } from '@/lib/logger-v2-layout';
import { firstUntickedStop, startFinish, supersetSkip } from '@/lib/logger-v2-finish';
import { NO_MOVE, onLogChange, startMoveWait, wayTo, type OfferedMove, type PendingTick } from '@/lib/logger-v2-move';
import { claimsSwipe, swipeStep } from '@/lib/logger-v2-swipe';
import { dragOffset, finish, layerOpacity, layerX, layerXRange, positionAt, settled, startMove, withPeeks, type Scene } from '@/lib/logger-v2-transition';
import { useReduceMotion, useScreenReaderSetting } from '@/components/ui/button';
import { holdStop, stepOnScreen, type HeldStop } from '@/lib/logger-v2-hold';
import { useSetTimer } from '@/lib/use-set-timer';
import { heldStopwatchPress, STOPWATCH_HELD_IDLE, stopwatchOf, type HeldStopwatch } from '@/lib/stopwatch';
import { supersetLetters } from '@/lib/workouts';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { StepBody, placeOfBlock } from './step-body';
import { useSession } from '@/lib/session';
import { amrapPageOpen, amrapSkippedView } from './amrap-logic';
import { AmrapScreen } from './amrap-screen';
import { StepFooter } from './step-footer';
import { StripMotionContext, type StripMotion } from './strip-motion';

const HEADER_MAX_SCALE = logMaxFontScale(1.6);
const MAX_FONT_SCALE = logMaxFontScale(1.3);
/** A jump from the overview (tap an exercise): slide from `from` (the step that was on screen) to `to`; `n` tells jumps apart. */
export type V2Jump = { to: Stop; from: Stop | null; n: number };

/** A page's scroll view that makes room for the keypad (the classic logger's PageScroll, passed in). */
export type PageScrollComponent = ComponentType<{ page: number; children: ReactNode; restoreAfterKeyboard?: boolean } & Pick<ScrollViewProps, 'testID' | 'style' | 'contentContainerStyle'>>;

/** "12 min in", updated every half minute. */
function useElapsed(startedAt: string): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return elapsedLabel(startedAt, now);
}

/**
 * Stops animated values and reads their real values back (from the native side when they run there), then calls
 * `done` once with all of them; after `timeoutMs` without an answer, `fallback` is used instead (never stuck).
 */
/** How often the read-back answered vs. the 120 ms fallback won (development builds log it: a high rate is a hitch). */
export const readBackStats = { answered: 0, fallback: 0 };

function readBack(values: Animated.Value[], done: (v: number[]) => void, fallback: () => number[], timeoutMs = 120): void {
  const out: number[] = [];
  let left = values.length;
  let settledOnce = false;
  const finishWith = (v: number[]) => {
    if (settledOnce) return;
    settledOnce = true;
    clearTimeout(timer);
    done(v);
  };
  const timer = setTimeout(() => {
    if (settledOnce) return;
    readBackStats.fallback += 1;
    if (__DEV__) console.warn(`[logger-v2] read-back fallback won (${readBackStats.fallback} of ${readBackStats.fallback + readBackStats.answered} moves)`);
    finishWith(fallback());
  }, timeoutMs);
  values.forEach((value, i) =>
    value.stopAnimation((x) => {
      out[i] = x;
      left -= 1;
      if (left === 0 && !settledOnce) {
        readBackStats.answered += 1;
        finishWith(out);
      }
    }),
  );
}

export function LoggerV2Pages({
  log,
  sections,
  here,
  units,
  last,
  history,
  details,
  handlers,
  readOnly,
  recentSetId,
  title,
  coachName,
  coachNote,
  exerciseNotes,
  lastLoaded,
  onPlace,
  onSections,
  onClose,
  onMarkAll,
  onFinish,
  onAddExercise,
  addExerciseReason,
  onSupersetWithNext = null,
  onSupersetWithNew = null,
  onSupersetWith = null,
  onAddAfter = null,
  onAddInto = null,
  onSplitFromSuperset = null,
  onRemoveExercise = null,
  showInfo,
  toast,
  toastOpen,
  Scroll,
  jump = null,
  onJumpDone,
  onStep,
}: {
  log: WorkoutLogDoc;
  sections: readonly FlowSection[];
  here: FlowPlace;
  units: UnitsLike;
  last: LastResults;
  history: ProgressionHistory;
  details: Record<string, ExerciseDetail>;
  handlers: PageHandlers;
  readOnly: boolean;
  recentSetId: string | null;
  /** The workout's (and section's) name. */
  title: string;
  coachName: string | null;
  /** The coach's note on the workout: shown on the workout's first page. */
  coachNote: string | null;
  /** The coach's note on each exercise of the plan, by log exercise id. */
  exerciseNotes: Record<string, string>;
  lastLoaded: boolean;
  /** Go to another page (a different exercise block). */
  onPlace: (to: FlowPlace) => void;
  onSections: () => void;
  onClose: () => void;
  onMarkAll: (logExerciseIds: string[], pickOf: string | null) => void;
  /** "Finish workout": the finish sheet. */
  onFinish: () => void;
  /** + Add exercise: after (or, on a superset, into) this block; null hides it (read only). */
  onAddExercise: ((afterBlockId: string) => void) | null;
  addExerciseReason: (blockId: string) => string | null;
  /** "Superset with next" on a single exercise's ••• menu (shared supersetWithNext); null hides it (read only). */
  onSupersetWithNext?: ((blockId: string) => void) | null;
  /** "Superset with a new exercise" on a single exercise's ••• menu: the picker, then shared supersetWithNewExercise. */
  onSupersetWithNew?: ((blockId: string) => void) | null;
  /** "Superset with…" (Luis #53): pick any exercise of the workout's section to pair this one with (shared supersetWith). */
  onSupersetWith?: ((blockId: string, logExerciseId: string) => void) | null;
  /** A superset's ••• "Add exercise after this superset": the picker for its own page after the whole group. */
  onAddAfter?: ((blockId: string) => void) | null;
  /** A superset's ••• "Add exercise to Superset A": the picker, then it joins the superset. */
  onAddInto?: ((blockId: string) => void) | null;
  /** "Remove from superset" on a superset exercise's ••• menu (shared splitFromSuperset); null hides it. */
  onSplitFromSuperset?: ((blockId: string, logExerciseId: string) => void) | null;
  /**
   * "Remove exercise", last on the ••• menu (red): the screen's usual confirm, then removeLogExercise (the same path as
   * the Swap sheet's). Null hides it (read only).
   */
  onRemoveExercise?: ((logExerciseId: string) => void) | null;
  showInfo: (info: { title: string; lines: string[]; testID: string }) => void;
  toast: ReactNode;
  toastOpen: boolean;
  Scroll: PageScrollComponent;
  /** The overview's jump: the screen opens on `from` and slides to `to` (one move, however far). */
  jump?: V2Jump | null;
  /** The jump has been used (the parent clears it). */
  onJumpDone?: () => void;
  /** The step on screen, each time it changes (the overview marks it "Now"). */
  onStep?: (at: Stop) => void;
}) {
  const { logText, text, space, radius } = useTheme();
  // The new logger's sizes: compact on iPhone SE, one centred column of at most 560 pt on iPad (logger-v2-layout.ts).
  const base = useLogLayout();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const layout = useMemo(() => loggerV2Layout(base, windowWidth, windowHeight), [base, windowWidth, windowHeight]);
  const compact = isCompact(windowWidth, windowHeight);
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const elapsed = useElapsed(log.startedAt);
  const [footerHeight, setFooterHeight] = useState(0);
  const [toastHeight, setToastHeight] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  // AMRAPs skipped (Skip this AMRAP) while this workout screen is open: their window stays shut. Not stored; opening the workout again shows them as before.
  const [skippedAmraps, setSkippedAmraps] = useState<string[]>([]);
  const [pairOpen, setPairOpen] = useState(false);
  // The stopwatch between History and Notes: one for the screen, so it runs on while moving between steps.
  // It belongs to this workout: time and laps are in memory only, gone with the screen (leave, finish, discard, sign
  // out), and not carried along if this screen is reused for another workout.
  const [heldStopwatch, setHeldStopwatch] = useState<HeldStopwatch>(STOPWATCH_HELD_IDLE);
  const stopwatchOwner = log.id;
  const stopwatch = useMemo(() => stopwatchOf(heldStopwatch, stopwatchOwner), [heldStopwatch, stopwatchOwner]);
  const { timer: setTimer, startTimer: onTimerStart, stopTimer: onTimerStop } = useSetTimer();
  const onStopwatch = useCallback((action: 'toggle' | 'lap' | 'reset') => setHeldStopwatch((h) => heldStopwatchPress(h, stopwatchOwner, action, Date.now())), [stopwatchOwner]);

  const blockOrder = useMemo(() => sections.flatMap((s) => s.pages.map((p) => p.blockIndex)), [sections]);
  const blockOrderRef = useRef(blockOrder);
  blockOrderRef.current = blockOrder;
  const page = sections[here.section]?.pages[here.page];
  const blockIndex = page?.blockIndex ?? blockOrder[0] ?? 0;
  // The step on screen: a page's opening step is worked out once when the page is entered (start, resume, the
  // overview, a deep link) and held; from then on only go() changes it (logger-v2-hold.ts).
  const [held, setHeld] = useState<HeldStop | null>(() => (jump?.from && jump.from.blockIndex === blockIndex ? holdStop(log, jump.from) : null));
  const shown = stepOnScreen(held, log, blockOrder, blockIndex);
  if (shown.hold && (held === null || held.blockId !== shown.hold.blockId || stopKey(held.stop) !== stopKey(shown.hold.stop))) setHeld(shown.hold);
  const at = shown.at;
  const liveRef = useRef({ log, blockIndex, sections });
  liveRef.current = { log, blockIndex, sections };
  const onPlaceRef = useRef(onPlace);
  onPlaceRef.current = onPlace;
  const atRef = useRef(at);
  atRef.current = at;
  // Moving between steps (lib/logger-v2-transition.ts). A move is a Scene of layers plus its own animated values,
  // all created BEFORE the new layers are drawn and starting where every layer is now (values set after the commit
  // reach the native side a frame late: a flash). With a screen reader on there are no layers (one element, in place).
  const reduceMotion = useReduceMotion();
  const screenReader = useScreenReaderSetting() ?? false;
  const [bodyWidth, setBodyWidth] = useState(windowWidth);
  type Motion = { scene: Scene<Stop>; t: Animated.Value; f: Animated.Value; drag: Animated.Value; run: boolean };
  const makeMotion = (scene: Scene<Stop>, run: boolean, drag = 0): Motion => ({ scene, t: new Animated.Value(scene.t0), f: new Animated.Value(0), drag: new Animated.Value(drag), run });
  const [motion, setMotion] = useState<Motion>(() => makeMotion(settled<Stop>({ blockIndex: -1, exerciseIndex: 0, round: 1 }), false));
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const dragged = useRef(0);
  // While a finger drags a settled step: the neighbour on the side it is heading to (-1 previous, 1 next), else 0.
  const [peeking, setPeeking] = useState<-1 | 0 | 1>(0);
  const peekingRef = useRef<-1 | 0 | 1>(0);
  peekingRef.current = peeking;
  const fieldNav = useContext(FieldNavContext);
  /** A move whose start position is being read back from the native side (one frame); taps meanwhile are ignored. */
  const moving = useRef(false);
  // The set row whose Delete is open (one at a time), and whether the current touch started on it.
  const openRow = useRef<{ current: () => void } | null>(null);
  const touchOnOpenRow = useRef(false);
  const queuedMove = useRef<{ to: Stop; way: -1 | 1 } | null>(null);
  /** A finger is on the step (a drag): when a move ends under it, the finger's offset and its neighbour carry over. */
  const fingerDown = useRef(false);
  const styleCache = useRef<{ motion: unknown; width: number; sig: string; reduce: boolean | undefined; map: Map<string, object>; strips: Map<string, StripMotion> } | null>(null);
  const sameStep = (a: Stop, b: Stop) => stopKey(a) === stopKey(b);

  // "Moving to … Stay": the step a tick is about to move on to.
  const [advance, setAdvance] = useState<OfferedMove | null>(null);
  const pendingTick = useRef<PendingTick | null>(null);
  /** Nothing waiting any more: Stay, another move, or Finish. */
  const cancelMove = () => {
    pendingTick.current = NO_MOVE.pending;
    setAdvance(NO_MOVE.move);
  };
  // The set last ticked while on each step (stopKey → set id), in memory only: a superset step's "↓ Drop set" goes under
  // it when it is a later set than the step's round set (loggerDropButton). Empty after a restart: the round set.
  const tickedOn = useRef(new Map<string, string>());
  const tickedHere = useCallback((key: string) => tickedOn.current.get(key) ?? null, []);

  /**
   * Moves one step. `queue`: a move asked for while another's start is being read back runs right after it (the coach
   * follow); otherwise (a tap) it is ignored, as the screen hasn't reached the step the tap was about.
   */
  const go = (to: Stop | null, way: -1 | 1, queue = false) => {
    if (!to) return;
    if (moving.current) {
      if (queue) queuedMove.current = { to, way };
      return;
    }
    const nowAt = atRef.current;
    if (nowAt && stopKey(nowAt) === stopKey(to)) return;
    cancelMove();
    Keyboard.dismiss();
    // The step holding a focused box is about to be hidden: its blur won't reach the keyboard bar, so forget it now;
    // an open row's Delete closes.
    fieldNav?.forget();
    openRow.current?.current();
    openRow.current = null;
    // Lands with the log, page and sections as they are when the move starts (a sync or the coach may have changed
    // them during the read-back), then runs a move queued meanwhile.
    const land = (scene: Scene<Stop> | null) => {
      if (scene) setMotion(makeMotion(scene, true));
      dragged.current = 0;
      setPeeking(0);
      setHeld(holdStop(liveRef.current.log, to));
      if (to.blockIndex !== liveRef.current.blockIndex) {
        const place = placeOfBlock(liveRef.current.sections, to.blockIndex);
        if (place) onPlaceRef.current(place);
      }
      const queued = queuedMove.current;
      queuedMove.current = null;
      if (queued) requestAnimationFrame(() => goRef.current(queued.to, queued.way, true));
    };
    const now = atRef.current;
    if (screenReaderRef.current || !now) return land(null);
    // Every layer starts the move exactly where it is: the move's offset, its fade and the finger (or a spring-back)
    // are stopped and read back from the native side, so a move on top of a move (or of a spring-back) never snaps.
    const cur = motionRef.current;
    const base = cur.scene.layers.length === 1 && cur.scene.t0 === 0 ? settled(now) : cur.scene;
    const side = peekingRef.current;
    const shown = side !== 0 ? withPeeks(base, side < 0 ? stepsRef.current.prev : null, side > 0 ? stepsRef.current.next : null) : base;
    moving.current = true;
    readBack(
      [cur.t, cur.f, cur.drag],
      ([t, p, drag]) => {
        moving.current = false;
        land(startMove(shown, { t: t ?? 0, p: p ?? 1 }, drag ?? 0, to, way, widthRef.current, reduceRef.current, Date.now(), sameStep));
      },
      () => {
        const est = positionAt(cur.scene, Date.now());
        return [est.t, est.p, dragged.current];
      },
    );
  };
  const goRef = useRef(go);
  goRef.current = go;
  // "Superset with next": once the log has the merged superset (same block id), stay on the same exercise, moved (the
  // normal step move) to the round it is up to.
  const supersetMade = useRef<string | null>(null);
  useEffect(() => {
    const id = supersetMade.current;
    const b = log.blocks[blockIndex];
    if (!id || b?.id !== id || b.kind !== 'superset') return;
    supersetMade.current = null;
    goRef.current(exerciseStop(log, blockIndex, 0), 1);
  }, [log, blockIndex]);
  // Stable, so StepBody's memo holds across renders.
  const onMove = useCallback((to: Stop | null, way: -1 | 1) => goRef.current(to, way), []);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  // A sideways swipe on the step's body moves exactly one step (lib/logger-v2-swipe.ts), never a block. The handler
  // wraps the page's vertical ScrollView and claims early in the capture phase, so the ScrollView can't keep a slightly
  // diagonal swipe; it never claims while a finger is on a set row (rowHeld), and keeps the swipe once it has it.
  const stepsRef = useRef<{ prev: Stop | null; next: Stop | null }>({ prev: null, next: null });
  const rowHeld = useRef(false);
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;
  const screenReaderRef = useRef(screenReader);
  screenReaderRef.current = screenReader;
  const widthRef = useRef(bodyWidth);
  widthRef.current = bodyWidth;
  // A swipe that doesn't move a step: everything slides back, then the neighbours go.
  const springBack = () => {
    dragged.current = 0;
    Animated.spring(motionRef.current.drag, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 20 }).start(({ finished }) => {
      if (finished && dragged.current === 0) setPeeking(0);
    });
  };
  const springRef = useRef(springBack);
  springRef.current = springBack;
  const bodySwipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) => claimsSwipe(g.dx, g.dy, rowHeld.current),
        onPanResponderTerminationRequest: () => false,
        // The steps follow the finger (only a little at an end), the neighbours drawn beside the step.
        // Only the neighbour the finger is heading to is drawn (and swapped if it turns round).
        onPanResponderGrant: (_e, g) => {
          fingerDown.current = true;
          if (reduceRef.current || screenReaderRef.current) return;
          const m = motionRef.current;
          if (m.scene.layers.length === 1) setPeeking(g.dx < 0 ? 1 : -1);
        },
        onPanResponderMove: (_e, g) => {
          if (reduceRef.current || screenReaderRef.current) return;
          const { prev, next } = stepsRef.current;
          dragged.current = dragOffset(g.dx, prev !== null, next !== null);
          motionRef.current.drag.setValue(dragged.current);
          const side = g.dx < 0 ? 1 : -1;
          if (peekingRef.current !== 0 && peekingRef.current !== side) setPeeking(side);
        },
        onPanResponderRelease: (_e, g) => {
          fingerDown.current = false;
          const way = swipeStep(g.dx, g.dy, g.vx);
          const { prev, next } = stepsRef.current;
          if (way > 0 && next) return goRef.current(next, 1);
          if (way < 0 && prev) return goRef.current(prev, -1);
          springRef.current();
        },
        onPanResponderTerminate: () => {
          fingerDown.current = false;
          springRef.current();
        },
      }),
    [],
  );

  // The overview's jump: once the step it opened on is drawn, one move to the exercise tapped (Next's way if it is
  // further along the path, Prev's if before), however far.
  const jumpN = jump?.n ?? null;
  const onJumpDoneRef = useRef(onJumpDone);
  onJumpDoneRef.current = onJumpDone;
  useEffect(() => {
    if (!jump) return;
    const frame = requestAnimationFrame(() => {
      const now = atRef.current;
      if (now && stopKey(now) !== stopKey(jump.to)) {
        const way = wayTo(liveRef.current.log, blockOrderRef.current, now, jump.to);
        goRef.current(jump.to, way, true);
      }
      // Used: the parent clears it, so a remount can't replay a stale jump (PR #153 review).
      onJumpDoneRef.current?.();
    });
    return () => cancelAnimationFrame(frame);
    // Once per jump.
  }, [jumpN]);
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  const atKey = at ? stopKey(at) : null;
  useEffect(() => {
    if (atRef.current) onStepRef.current?.(atRef.current);
  }, [atKey]);

  // Watching the coach log (read only, recentSetId is his latest tick): the screen follows each tick to its step, and
  // never while a box is being typed in (it waits for the keyboard to close).
  const followed = useRef(recentSetId);
  useEffect(() => {
    if (recentSetId === followed.current) return;
    const move = () => {
      followed.current = recentSetId;
      const to = tickedSetStop(log, blockOrder, recentSetId);
      const now = atRef.current;
      if (!to || (now && stopKey(to) === stopKey(now))) return;
      goRef.current(to, now && to.blockIndex < now.blockIndex ? -1 : 1, true);
    };
    if (!Keyboard.isVisible()) return move();
    const sub = Keyboard.addListener('keyboardDidHide', move);
    return () => sub.remove();
  }, [recentSetId, log, blockOrder]);

  // After a tick on a superset step: once the log shows the round's sets ticked, offer the move (shared
  // advanceAfterTick); a tick that never lands (a dialog, a failure) is dropped after a while. A change during
  // "Moving to …" (another tick, one taken back, a drop added) works the move out again, or stays.
  useEffect(() => {
    if (!at) return;
    const pending = pendingTick.current;
    const nowMs = Date.now();
    pendingTick.current = onLogChange(log, blockOrder, at, { pending, move: null }, nowMs).pending;
    setAdvance((move) => onLogChange(log, blockOrder, at, { pending, move }, nowMs).move);
  }, [log, at, blockOrder]);
  useEffect(() => {
    if (!advance) return;
    return startMoveWait(advance, {
      at: () => atRef.current,
      clear: () => setAdvance(null),
      go: (to, from) => goRef.current(to, wayTo(liveRef.current.log, blockOrderRef.current, from, to)),
    });
  }, [advance]);

  // One swiped row open at a time; no pager to hold (the strip is the only sideways move).
  const swipeHost = useMemo<RowSwipeHost>(
    () => ({
      // A finger down on a set row: the body swipe stays out of it (the row's own swipe).
      lockPager: (locked) => {
        rowHeld.current = locked;
      },
      opened: (close) => {
        if (openRow.current && openRow.current !== close) openRow.current.current();
        openRow.current = close;
      },
      touched: (openHere) => {
        touchOnOpenRow.current = openHere;
      },
      // A rightward swipe on a closed row: one step back, as a body swipe would be.
      pageBack: () => {
        const { prev } = stepsRef.current;
        if (prev) goRef.current(prev, -1);
      },
    }),
    [],
  );

  const model = useMemo(() => (page ? buildPage(log, page, units, last, history) : null), [log, page, units, last, history]);
  const ex: ExerciseModel | undefined =
    !model || !at ? undefined : model.kind === 'superset' ? (model.exercises.find((e) => e.exerciseIndex === at.exerciseIndex) ?? model.exercises[0]) : model.exercise;
  // The row handlers for an exercise, with ✓ noted so the screen can move on once it lands (one object per exercise,
  // so rows don't redraw).
  const tableFor = useMemo(() => {
    const cache = new Map<string, TableHandlers>();
    return (e: ExerciseModel): TableHandlers => {
      const base = handlers.table(e);
      const known = cache.get(e.logExerciseId);
      if (known && (known as TableHandlers & { base?: TableHandlers }).base === base) return known;
      const made: TableHandlers & { base: TableHandlers } = {
        ...base,
        base,
        onTick: (row) => {
          const now = atRef.current;
          if (!row.done && now) {
            pendingTick.current = { from: stopKey(now), setId: row.setId, at: Date.now() };
            tickedOn.current.set(stopKey(now), row.setId);
          }
          base.onTick(row);
        },
      };
      cache.set(e.logExerciseId, made);
      return made;
    };
  }, [handlers]);
  // Run a move once its layers are drawn; when it ends only the step moved to stays.
  useLayoutEffect(() => {
    if (!motion.run) return;
    const { scene } = motion;
    // The position estimate for an interrupting move (shiftAt) counts from when the animation really starts.
    scene.startedAt = Date.now();
    const easing = Easing.out((x: number) => Easing.cubic(x));
    const anim = Animated.parallel([
      Animated.timing(motion.t, { toValue: 0, duration: scene.ms, easing, useNativeDriver: true }),
      Animated.timing(motion.f, { toValue: 1, duration: scene.ms, easing, useNativeDriver: true }),
    ]);
    anim.start(({ finished }) => {
      if (!finished) return;
      // A finger that started dragging during the move keeps its offset, and its neighbour is drawn beside the step.
      const held = fingerDown.current && !reduceRef.current ? dragged.current : 0;
      setMotion((m) => (m === motion ? makeMotion(finish(m.scene), false, held) : m));
      if (held !== 0) setPeeking(held < 0 ? 1 : -1);
    });
    return () => anim.stop();
    // makeMotion only builds values.
  }, [motion]);

  if (!page || !model || !at) return null;
  const block = log.blocks[blockIndex];
  const superset = model.kind === 'superset';
  const progress = workoutSetProgress(log);
  // A skipped AMRAP's page has no superset parts: the workout's name alone on top, Prev / Next only with other steps.
  const skippedView = amrapSkippedView(log, blockIndex, skippedAmraps);
  const letter = superset ? (supersetLetters(log.blocks)[blockIndex] ?? null) : null;
  const prev = prevStop(log, blockOrder, at);
  const next = nextStop(log, blockOrder, at);
  stepsRef.current = { prev, next };
  const nextName = next ? stopName(log, next) : null;
  // Read only has no button. Finish workout shows on the last step even with nothing ticked (the mock-up).
  const showNext = !readOnly;
  const toastRoom = toastOpen || advance ? toastHeight + space[2] : 0;
  const finishFlow = () =>
    // The warning counts an unscored AMRAP as still open; the footer's set count doesn't count it.
    startFinish(openSetCount(log), {
      cancelMove,
      finish: onFinish,
      ask: (ask) => {
        Keyboard.dismiss();
        // Three buttons: the system stacks them vertically (iOS) so they fit small phones in Light and Dark.
        const open = firstUntickedStop(log, blockOrder);
        Alert.alert(ask.title, ask.body, [
          ...(open ? [{ text: ask.goTo, onPress: () => go(open, blockOrder.indexOf(open.blockIndex) < blockOrder.indexOf(blockIndex) ? -1 : 1) }] : []),
          { text: ask.cancel, style: 'cancel' as const },
          { text: ask.confirm, onPress: onFinish },
        ]);
      },
    });
  const onNext = () => (next ? go(next, 1) : finishFlow());
  const onPrev = prev ? () => go(prev, -1) : null;
  const skipPage = superset ? skipSupersetStop(log, blockOrder, at) : null;
  const skip = supersetSkip({ superset, readOnly, nextPage: skipPage, nextPageName: skipPage ? stopName(log, skipPage) : null });
  const onSkip = !skip ? null : skip.to === 'step' ? () => go(skip.stop, 1) : finishFlow;
  const addReason = addExerciseReason(block.id);
  const supersetNextName = superset ? null : supersetWithNextName(log, block.id);
  const partners = supersetPartners(log, block.id);
  const pairItems: MenuItem[] = partners.map((p) => ({
    title: p.name,
    testID: `pair-${p.logExerciseId}`,
    detail: p.inSuperset ? 'In a superset: moves it here' : undefined,
    onPress: () => {
      supersetMade.current = block.id;
      if (!onSupersetWith) return;
      if (!p.inSuperset) return onSupersetWith(block.id, p.logExerciseId);
      Alert.alert(`Move ${p.name}?`, `${p.name} is already in a superset. Move it into this one?`, [
        { text: 'Cancel', style: 'cancel', onPress: () => (supersetMade.current = null) },
        { text: 'Move it', onPress: () => onSupersetWith(block.id, p.logExerciseId) },
      ]);
    },
  }));
  const canSplit = superset && ex ? canSplitFromSuperset(log, block.id, ex.logExerciseId) : false;
  const menuItems: MenuItem[] = ex
    ? [
        { title: 'Swap exercise', testID: 'menu-swap', onPress: () => handlers.onSwap(ex) },
        ...(onAddExercise && !superset
          ? [
              {
                title: '+ Add exercise after this',
                testID: 'menu-add-exercise',
                disabled: addReason !== null,
                detail: addReason ?? undefined,
                onPress: () => onAddExercise(block.id),
              },
            ]
          : []),
        // A superset: into it, or after the whole group as its own page (coach, 8 Dec: both straight from •••).
        ...(superset && onAddInto
          ? [
              {
                title: `+ Add exercise to Superset ${letter ?? ''}`.trimEnd(),
                testID: 'menu-add-exercise',
                disabled: !canAddToSuperset(log, block.id),
                detail: canAddToSuperset(log, block.id) ? undefined : SUPERSET_FULL,
                onPress: () => onAddInto(block.id),
              },
            ]
          : []),
        ...(superset && onAddAfter
          ? [
              {
                title: '+ Add exercise after this superset',
                testID: 'menu-add-after-superset',
                disabled: !canAddLogExercise(log),
                detail: canAddLogExercise(log) ? undefined : ADD_EXERCISE_LIMIT,
                onPress: () => onAddAfter(block.id),
              },
            ]
          : []),
        ...(!superset && onSupersetWithNew && canSupersetWithNew(log, block.id)
          ? [
              {
                title: 'Superset with a new exercise',
                testID: 'menu-superset-new',
                onPress: () => {
                  supersetMade.current = block.id;
                  onSupersetWithNew(block.id);
                },
              },
            ]
          : []),
        // Luis #53: any exercise of the section, not only the next one. Straight away when it is free; a short question
        // when it sits in another superset (it moves here).
        ...(onSupersetWith && partners.length > 0
          ? [{ title: 'Superset with…', testID: 'menu-superset-with', onPress: () => setPairOpen(true) }]
          : []),
        ...(!superset && onSupersetWithNext && supersetNextName
          ? [
              {
                title: `Superset with next: ${supersetNextName}`,
                testID: 'menu-superset-next',
                onPress: () => {
                  supersetMade.current = block.id;
                  onSupersetWithNext(block.id);
                },
              },
            ]
          : []),
        ...(superset && onSplitFromSuperset
          ? [
              {
                title: 'Remove from superset',
                testID: 'menu-split-superset',
                disabled: !canSplit,
                detail: canSplit ? 'Its own page, right after' : 'This workout is full',
                onPress: () => onSplitFromSuperset(block.id, ex.logExerciseId),
              },
            ]
          : []),
        ...(onRemoveExercise
          ? [{ title: 'Remove exercise', testID: 'menu-remove-exercise', destructive: true, onPress: () => onRemoveExercise(ex.logExerciseId) }]
          : []),
      ]
    : [];
  const onMore = readOnly || !ex ? null : openMenu;
  const position = blockOrder.indexOf(blockIndex) + 1;

  // The layers to draw: the move's (the step moved to at slot 0 is always the step shown now), with the neighbours
  // while a finger drags; one in-place element with a screen reader on.
  const scene: Scene<Stop> | null = screenReader
    ? null
    : motion.scene.layers.length === 1 && motion.scene.t0 === 0
      ? peeking !== 0
        ? withPeeks(settled(at), peeking < 0 ? prev : null, peeking > 0 ? next : null)
        : settled(at)
      : motion.scene;
  const common = {
    log,
    sections,
    blockOrder,
    units,
    last,
    history,
    details,
    handlers,
    tableFor,
    readOnly,
    recentSetId,
    coachName,
    coachNote,
    exerciseNotes,
    lastLoaded,
    layout,
    compact,
    toastRoom,
    onMarkAll,
    onAddExercise,
    addExerciseReason,
    showInfo,
    onMove,
    onMore,
    Scroll,
    tickedHere,
    stopwatch,
    onStopwatch,
    setTimer,
    onTimerStart,
    onTimerStop,
    skippedAmraps,
  };
  // Each layer's animated style, built once per move, width and set of layers (not every render: new nodes would
  // re-attach the native animated props).
  const layerSig = scene ? scene.layers.map((l) => `${stopKey(l.key)}@${l.slot}:${l.fadeFrom}:${l.fadeTo}`).join('|') : '';
  // Each layer also tells its superset strip where it is (u, in widths) and which steps are drawn beside it, so the strip
  // plays the gallery morph with the same motion (exercise-strip.tsx); none in Reduce Motion (the fade only).
  const stripMotions = new Map<string, StripMotion>();
  const cached = styleCache.current;
  const layerStyles = (() => {
    if (cached && cached.motion === motion && cached.width === bodyWidth && cached.sig === layerSig && cached.reduce === scene?.reduce) return cached.map;
    const out = new Map<string, object>();
    styleCache.current = { motion, width: bodyWidth, sig: layerSig, reduce: scene?.reduce, map: out, strips: stripMotions };
    if (!scene) return out;
    for (const l of scene.layers) {
      const sig = `${l.slot}:${l.fadeFrom}:${l.fadeTo}`;
      if (scene.reduce) {
        out.set(sig, { opacity: motion.f.interpolate({ inputRange: [0, 1], outputRange: [l.fadeFrom, l.fadeTo] }) });
        continue;
      }
      const [from, to] = layerXRange(l.slot, scene.t0, bodyWidth);
      const x =
        scene.t0 === 0
          ? Animated.add(new Animated.Value(layerX(l.slot, 0, bodyWidth)), motion.drag)
          : Animated.add(
              motion.t.interpolate(scene.t0 < 0 ? { inputRange: [scene.t0, 0], outputRange: [from, to] } : { inputRange: [0, scene.t0], outputRange: [to, from] }),
              motion.drag,
            );
      out.set(sig, { transform: [{ translateX: x }], opacity: layerOpacity(l, 1) });
      const beside = (slot: number) => {
        const n = scene.layers.find((o) => o.slot === slot);
        return n ? stopKey(n.key) : null;
      };
      if (bodyWidth > 0) stripMotions.set(sig, { u: Animated.multiply(x, 1 / bodyWidth), width: bodyWidth, leftKey: beside(l.slot - 1), rightKey: beside(l.slot + 1) });
    }
    return out;
  })();
  const layerStyle = (slot: number, fadeFrom: number, fadeTo: number) => layerStyles.get(`${slot}:${fadeFrom}:${fadeTo}`) ?? null;
  const stripMotion = (slot: number, fadeFrom: number, fadeTo: number) => styleCache.current?.strips.get(`${slot}:${fadeFrom}:${fadeTo}`) ?? null;
  return (
    <LogLayoutOverride layout={layout}>
      <RowSwipeContext.Provider value={swipeHost}>
        <View style={styles.fill}>
          <View style={[styles.header, { paddingTop: insets.top + space[1], paddingHorizontal: space[3], paddingBottom: space[2], gap: space[2] }]}>
            <Divider edge="bottom" />
            <CloseButton testID="close-section" onPress={onClose} accessibilityLabel={readOnly ? 'Back' : 'Leave workout. Asks: keep going later or discard.'} />
            <Pressable
              testID="pages-title"
              onPress={onSections}
              accessibilityRole="button"
              accessibilityLabel={superset || skippedView ? title : `${title}, exercise ${position} of ${blockOrder.length}`}
              accessibilityHint="Shows every exercise, to jump to any of them."
              style={({ pressed }) => [styles.headerTitle, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[logText('sectionHeading'), styles.centre]} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_SCALE}>
                {superset || skippedView ? `${title} ▾` : title}
              </Text>
              {superset || skippedView ? null : (
                <Text testID="pages-position" style={[text('caption'), styles.soft, styles.centre]} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_SCALE}>
                  Exercise {position} of {blockOrder.length} ▾
                </Text>
              )}
            </Pressable>
            {/* The workout's time so far (singles too since the coach's feedback, 8 Dec); it balances the × either way. */}
            <Text testID="log-elapsed" style={[text('caption'), styles.elapsed]} numberOfLines={2} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
              {elapsed}
            </Text>
          </View>
          {/* The step: a sideways swipe anywhere on it moves one step (it wraps the vertical scroll, so it can take a
              slightly diagonal swipe first); the old step slides out while the new one slides in. */}
          <View
            testID="step-body"
            style={[styles.fill, styles.clip]}
            onLayout={(e) => setBodyWidth(e.nativeEvent.layout.width)}
            {...bodySwipe.panHandlers}
            // A touch anywhere but the open row closes its Delete (rows report first: their touch starts before ours).
            onTouchStart={() => {
              if (openRow.current && !touchOnOpenRow.current) {
                openRow.current.current();
                openRow.current = null;
              }
              touchOnOpenRow.current = false;
            }}
          >
            {scene ? (
              [...scene.layers]
                .sort((x, y) => (x.slot === 0 ? 1 : 0) - (y.slot === 0 ? 1 : 0))
                .map((l) => {
                  const live = l.slot === 0;
                  const stop = live ? at : l.key;
                  return (
                    <Animated.View key={stopKey(stop)} style={[StyleSheet.absoluteFill, layerStyle(l.slot, l.fadeFrom, l.fadeTo)]}>
                      <StripMotionContext.Provider value={stripMotion(l.slot, l.fadeFrom, l.fadeTo)}>
                        <StepBody stop={stop} live={live} {...common} />
                      </StripMotionContext.Provider>
                    </Animated.View>
                  );
                })
            ) : (
              <View key="in-place" style={StyleSheet.absoluteFill}>
                <StepBody stop={at} live {...common} />
              </View>
            )}
          </View>
          <View pointerEvents="box-none" style={[styles.toast, { bottom: footerHeight + space[2], paddingHorizontal: layout.gutter }]}>
            <View pointerEvents="box-none" style={[styles.column, { maxWidth: layout.maxWidth }]} onLayout={(e) => setToastHeight(e.nativeEvent.layout.height)}>
              {advance ? (
                <Pressable
                  testID="advance-stay"
                  onPress={cancelMove}
                  accessibilityRole="button"
                  accessibilityLabel={`Moving to ${moveName(log, at, advance.to)}. Stay on this exercise`}
                  accessibilityLiveRegion="polite"
                  style={({ pressed }) => [styles.advance, { borderRadius: radius.pill, paddingVertical: space[2], paddingHorizontal: space[4] }, pressed && { opacity: pressedOpacity }]}
                >
                  <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('body'), styles.advanceText]}>
                    Moving to {moveName(log, at, advance.to)}… <Text style={styles.advanceStay}>Stay</Text>
                  </Text>
                </Pressable>
              ) : (
                toast
              )}
            </View>
          </View>
          <View onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}>
            <StepFooter
              kind={skippedView ? (prev || next ? 'superset' : 'single') : superset ? 'superset' : 'single'}
              done={progress.done}
              total={progress.total}
              nextLabel={!showNext ? null : superset || (skippedView && prev) ? (next ? 'Next' : 'Finish workout') : loggerNextLabel(log, blockOrder, at)}
              nextHint={next ? `Next: ${nextName}${next.blockIndex === blockIndex && log.blocks[blockIndex]?.kind === 'superset' ? `, round ${next.round}` : ''}` : null}
              onNext={onNext}
              onPrev={onPrev}
              onSkip={skippedView ? null : onSkip}
              skipLabel={skip?.label ?? null}
              bottomInset={insets.bottom}
            />
          </View>
          {/* An AMRAP block: its own full-screen window over the step (before, running, paused, time is up, Edit reps). */}
          {amrapPageOpen(log, blockIndex, readOnly, skippedAmraps) ? (
            <AmrapScreen
              key={log.blocks[blockIndex].id}
              blockId={log.blocks[blockIndex].id}
              title={title}
              details={details}
              userId={session?.user.id ?? null}
              onClose={onClose}
              onSaved={() => (next ? onMove(next, 1) : onFinish())}
              onSkipped={() => {
                setSkippedAmraps((l) => [...l, log.blocks[blockIndex].id]);
                if (next) onMove(next, 1);
                else onFinish();
              }}
            />
          ) : null}
          <ActionMenu title={menuOpen && ex ? ex.name : null} items={menuItems} onClose={() => setMenuOpen(false)} />
          <ActionMenu title={pairOpen && ex ? 'Superset with…' : null} items={pairItems} onClose={() => setPairOpen(false)} />
        </View>
      </RowSwipeContext.Provider>
    </LogLayoutOverride>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  clip: { overflow: 'hidden' },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.bg },
  headerTitle: { flex: 1, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  centre: { textAlign: 'center' },
  soft: { color: palette.text2 },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  elapsed: { width: 56, textAlign: 'right', color: palette.text2 },
  column: { width: '100%' },
  roundRow: { flexDirection: 'row', alignItems: 'center' },
  order: { flexDirection: 'row', alignItems: 'center' },
  dim: { opacity: 0.45 },
  pageContent: { alignItems: 'center' },
  toast: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  note: { backgroundColor: palette.infoBg },
  noteWho: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  noteText: { color: palette.text },
  advance: { alignSelf: 'center', backgroundColor: palette.text },
  advanceText: { color: palette.bg },
  advanceStay: { fontFamily: fontFamilyFor('sans', 800), textDecorationLine: 'underline' },
});
