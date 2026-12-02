// Logger v2 (see lib/logger-v2-flag.ts for who sees it): the logging screen of the approved interactive mock-up
// (version 16, 1 Dec 2026; ~/sovafit-ops/mockups/logger-luis-direction). It replaces only how the pages draw. The log,
// its store and sync, and every edit (the same PageHandlers, sheets and Undo bar the classic logger uses) stay as they
// are.
//
// One fixed path of steps (shared loggerStops): a single exercise is one step; a superset is one step per exercise per
// round, 1 → 2 (→ 3), then the next round. Prev / Next and a swipe either way move one step; every step is reachable
// both ways, whatever is ticked.
//
//   header: ×, the workout's name ▾ (the overview): singles "Upper / Exercise 2 of 7 ▾", supersets "Upper ▾" + "12 min in"
// Next never asks about sets not ticked (the mock-up has no such question, and a swipe never asked either); Finish
// workout shows on the last step even with nothing ticked; with sets still open anywhere it asks first in a confirm box
// (the app's Alert, as the classic logger's leave prompt; lib/logger-v2-finish.ts).
//   single exercise: picture + name (How to), Rest, Last, •••  |  superset: "Superset A · Round 2 of 3" + order dots,
//     then the strip (the current exercise's bigger card, side cards from the same superset only)
//   History | Notes
//   Sets card (a superset outlines the current round's row)
//   footer: single "Next: <exercise>" / "Finish workout"; superset ‹ Prev · 7 of 21 done · Next ›
// After a superset's round set is ticked, it moves on by itself after a short "Moving to … Stay" pause.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Alert, Animated, Easing, Keyboard, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  advanceAfterTick,
  loggerDropButton,
  loggerNextLabel,
  nextStop,
  prevStop,
  sideCards,
  stopKey,
  stopName,
  stopRounds,
  stopSetIds,
  tickedSetStop,
  workoutSetProgress,
  type ProgressionHistory,
  type Stop,
  type Units,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { ActionMenu, type MenuItem } from '@/components/log/action-menu';
import { OptionPage, type PageHandlers } from '@/components/log/log-pages';
import { RowSwipeContext, type RowSwipeHost, type TableHandlers } from '@/components/log/set-table';
import { CloseButton } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';
import { ExerciseDot } from '@/components/ui/exercise-dot';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import type { LastResults } from '@/lib/log-api';
import { buildPage, elapsedLabel, prefillSets, type ExerciseModel, type FlowPlace, type FlowSection } from '@/lib/log-flow-model';
import { LogLayoutOverride, useLogLayout } from '@/lib/log-layout';
import { isCompact, loggerV2Layout } from '@/lib/logger-v2-layout';
import { finishPrompt } from '@/lib/logger-v2-finish';
import { claimsSwipe, swipeStep } from '@/lib/logger-v2-swipe';
import { dragOffset, startProgress, transitionMs } from '@/lib/logger-v2-transition';
import { useReduceMotion } from '@/components/ui/button';
import { holdStop, stepOnScreen, type HeldStop } from '@/lib/logger-v2-hold';
import { setsCard } from '@/lib/logger-v2-rows';
import { supersetLetters } from '@/lib/workouts';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { ClassicHeader } from './classic-header';
import { ExerciseStrip } from './exercise-strip';
import { SegmentBar } from './segment-bar';
import { SetsCard } from './sets-card';
import { StepFooter } from './step-footer';

const HEADER_MAX_SCALE = logMaxFontScale(1.6);
const MAX_FONT_SCALE = logMaxFontScale(1.3);
const KEYBOARD_ROOM = 56;
/** The pause before moving on after a tick, with "Moving to … Stay" (Luis, 1 Dec: half the mock-up's 1.4 s). */
export const ADVANCE_MS = 700;
/** A tick not seen in the log within this long is dropped (a dialog took over, or it failed). */
const PENDING_TICK_MS = 5000;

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
  showInfo,
  toast,
  toastOpen,
  Scroll,
}: {
  log: WorkoutLogDoc;
  sections: readonly FlowSection[];
  here: FlowPlace;
  units: Units;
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
  showInfo: (info: { title: string; lines: string[]; testID: string }) => void;
  toast: ReactNode;
  toastOpen: boolean;
  Scroll: PageScrollComponent;
}) {
  const { logText, text, space, radius } = useTheme();
  // The new logger's sizes: compact on iPhone SE, one centred column of at most 560 pt on iPad (logger-v2-layout.ts).
  const base = useLogLayout();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const layout = useMemo(() => loggerV2Layout(base, windowWidth, windowHeight), [base, windowWidth, windowHeight]);
  const compact = isCompact(windowWidth, windowHeight);
  const insets = useSafeAreaInsets();
  const elapsed = useElapsed(log.startedAt);
  const [footerHeight, setFooterHeight] = useState(0);
  const [toastHeight, setToastHeight] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  const blockOrder = useMemo(() => sections.flatMap((s) => s.pages.map((p) => p.blockIndex)), [sections]);
  const page = sections[here.section]?.pages[here.page];
  const blockIndex = page?.blockIndex ?? blockOrder[0] ?? 0;
  // The step on screen: a page's opening step is worked out once when the page is entered (start, resume, the
  // overview, a deep link) and held; from then on only go() changes it (logger-v2-hold.ts).
  const [held, setHeld] = useState<HeldStop | null>(null);
  const shown = stepOnScreen(held, log, blockOrder, blockIndex);
  if (shown.hold && (held === null || held.blockId !== shown.hold.blockId || stopKey(held.stop) !== stopKey(shown.hold.stop))) setHeld(shown.hold);
  const at = shown.at;
  const atRef = useRef(at);
  atRef.current = at;
  // The step transition (lib/logger-v2-transition.ts): the old step slides out while the new one slides in, side by
  // side, native driver; a swipe finishes from where the finger left it; Reduce Motion cross-fades.
  const reduceMotion = useReduceMotion();
  const [bodyWidth, setBodyWidth] = useState(windowWidth);
  // One move: its own progress (0 → 1) and finger offset, created BEFORE the new step is drawn and starting where the
  // move starts, so the first frame already has both steps in place (values set after the commit reach the native side
  // a frame late, which showed the new step at rest for one frame).
  type Move = { p: Animated.Value; drag: Animated.Value; dir: 1 | -1; width: number; run: boolean };
  const [move, setMove] = useState<Move>(() => ({ p: new Animated.Value(1), drag: new Animated.Value(0), dir: 1, width: windowWidth, run: false }));
  const moveRef = useRef(move);
  moveRef.current = move;
  const dragged = useRef(0);
  const startAt = useRef(0);
  const lastBody = useRef<{ key: string; el: ReactNode } | null>(null);
  const [leaving, setLeaving] = useState<{ key: string; el: ReactNode } | null>(null);
  const motion = useMemo(() => {
    const travel = reduceMotion ? 0 : move.dir * move.width;
    return {
      // Old: 0 → -dir·width; new: dir·width → 0 (plus the finger while dragging). Side by side, no gap.
      oldX: move.p.interpolate({ inputRange: [0, 1], outputRange: [0, -travel] }),
      newX: Animated.add(move.p.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] }), move.drag),
      oldFade: move.p.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
      newFade: move.p,
    };
  }, [move, reduceMotion]);

  // "Moving to … Stay": the step a tick is about to move on to.
  const [advance, setAdvance] = useState<{ to: Stop; name: string; from: string } | null>(null);
  const pendingTick = useRef<{ from: string; setId: string; at: number } | null>(null);

  const go = (to: Stop | null, way: -1 | 1, from = 0) => {
    if (!to) return;
    pendingTick.current = null;
    setAdvance(null);
    Keyboard.dismiss();
    // The step on screen slides out while the new one slides in, both from `from` (a swipe's distance so far).
    moveRef.current.p.stopAnimation();
    dragged.current = 0;
    startAt.current = from;
    setMove({ p: new Animated.Value(from), drag: new Animated.Value(0), dir: way, width: widthRef.current, run: true });
    setLeaving(lastBody.current);
    setHeld(holdStop(log, to));
    if (to.blockIndex === blockIndex) return;
    for (let s = 0; s < sections.length; s += 1) {
      const p = sections[s].pages.findIndex((x) => x.blockIndex === to.blockIndex);
      if (p >= 0) return onPlace({ section: s, page: p });
    }
  };
  const goRef = useRef(go);
  goRef.current = go;
  // A sideways swipe on the step's body moves exactly one step (lib/logger-v2-swipe.ts), never a block. The handler
  // wraps the page's vertical ScrollView and claims early in the capture phase, so the ScrollView can't keep a slightly
  // diagonal swipe; it never claims while a finger is on a set row (rowHeld), and keeps the swipe once it has it.
  const stepsRef = useRef<{ prev: Stop | null; next: Stop | null }>({ prev: null, next: null });
  const rowHeld = useRef(false);
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;
  const widthRef = useRef(bodyWidth);
  widthRef.current = bodyWidth;
  const bodySwipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) => claimsSwipe(g.dx, g.dy, rowHeld.current),
        onPanResponderTerminationRequest: () => false,
        // The step follows the finger (only a little at an end).
        onPanResponderMove: (_e, g) => {
          if (reduceRef.current) return;
          const { prev, next } = stepsRef.current;
          dragged.current = dragOffset(g.dx, prev !== null, next !== null);
          moveRef.current.drag.setValue(dragged.current);
        },
        onPanResponderRelease: (_e, g) => {
          const way = swipeStep(g.dx, g.dy, g.vx);
          const { prev, next } = stepsRef.current;
          const from = startProgress(dragged.current, widthRef.current);
          if (way > 0 && next) return goRef.current(next, 1, from);
          if (way < 0 && prev) return goRef.current(prev, -1, from);
          dragged.current = 0;
          Animated.spring(moveRef.current.drag, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 20 }).start();
        },
        onPanResponderTerminate: () => {
          dragged.current = 0;
          Animated.spring(moveRef.current.drag, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 20 }).start();
        },
      }),
    [],
  );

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
      goRef.current(to, now && to.blockIndex < now.blockIndex ? -1 : 1);
    };
    if (!Keyboard.isVisible()) return move();
    const sub = Keyboard.addListener('keyboardDidHide', move);
    return () => sub.remove();
  }, [recentSetId, log, blockOrder]);

  // After a tick on a superset step: once the log shows the round's sets ticked, offer the move (shared
  // advanceAfterTick); a tick that never lands (a dialog, a failure) is dropped after a while.
  useEffect(() => {
    const p = pendingTick.current;
    if (!p || !at) return;
    if (p.from !== stopKey(at) || Date.now() - p.at > PENDING_TICK_MS) {
      pendingTick.current = null;
      return;
    }
    const to = advanceAfterTick(log, blockOrder, at, p.setId);
    if (!to) return;
    pendingTick.current = null;
    setAdvance({ to, name: stopName(log, to), from: p.from });
  }, [log, at, blockOrder]);
  useEffect(() => {
    if (!advance) return;
    const t = setTimeout(() => {
      setAdvance(null);
      const now = atRef.current;
      if (now && stopKey(now) === advance.from) goRef.current(advance.to, 1);
    }, ADVANCE_MS);
    return () => clearTimeout(t);
  }, [advance]);

  // One swiped row open at a time; no pager to hold (the strip is the only sideways move).
  const openRow = useRef<{ current: () => void } | null>(null);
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
  const baseTable = ex ? handlers.table(ex) : null;
  // The same row handlers, with ✓ noted so the screen can move on once it lands.
  const table = useMemo<TableHandlers | null>(
    () =>
      baseTable && {
        ...baseTable,
        onTick: (row) => {
          const now = atRef.current;
          if (!row.done && now) pendingTick.current = { from: stopKey(now), setId: row.setId, at: Date.now() };
          baseTable.onTick(row);
        },
      },
    [baseTable],
  );
  // Run the move once its step is drawn; the old step goes when it ends.
  useLayoutEffect(() => {
    if (!move.run) return;
    const anim = Animated.timing(move.p, {
      toValue: 1,
      duration: transitionMs(startAt.current, reduceRef.current),
      easing: reduceRef.current ? (t: number) => t : Easing.out((t: number) => Easing.cubic(t)),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setLeaving(null);
    });
    return () => anim.stop();
  }, [move]);

  if (!page || !model || !at) return null;
  const block = log.blocks[blockIndex];
  const doc = block.exercises[at.exerciseIndex] ?? block.exercises[0];
  const superset = model.kind === 'superset';
  const prefill = prefillSets(doc, last, { history, units });
  const card = setsCard(doc, units, prefill, last[doc.exerciseId]?.sets ?? [], superset ? stopSetIds(log, at) : undefined);
  // A drop goes directly under the set it drops from: a superset step's round set, else the set ticked last (shared).
  // undefined (a single): the shared rule; null (a superset step without a working set): no Drop set.
  const roundSetId = superset ? (stopSetIds(log, at).find((id) => doc.sets.find((x) => x.id === id)?.setType === 'normal') ?? null) : undefined;
  const drop = loggerDropButton(doc, units, prefill, roundSetId);
  const progress = workoutSetProgress(log);
  const letter = superset ? (supersetLetters(log.blocks)[blockIndex] ?? null) : null;
  const prev = prevStop(log, blockOrder, at);
  const next = nextStop(log, blockOrder, at);
  stepsRef.current = { prev, next };
  const prevName = prev ? stopName(log, prev) : null;
  const nextName = next ? stopName(log, next) : null;
  // Read only has no button. Finish workout shows on the last step even with nothing ticked (the mock-up).
  const showNext = !readOnly;
  const firstPage = blockOrder[0] === blockIndex;
  const note = (ex && exerciseNotes[ex.logExerciseId]) ?? (firstPage ? coachNote : null);
  const toastRoom = toastOpen || advance ? toastHeight + space[2] : 0;
  const idKey = `${here.page}-${at.exerciseIndex}`;
  const key = stopKey(at);
  const sides = sideCards(log, blockOrder, at);
  const rounds = stopRounds(log, at);
  const onNext = () => {
    if (next) return go(next, 1);
    const ask = finishPrompt(progress.total - progress.done);
    if (!ask) return onFinish();
    Keyboard.dismiss();
    Alert.alert(ask.title, ask.body, [
      { text: ask.cancel, style: 'cancel' },
      { text: ask.confirm, onPress: onFinish },
    ]);
  };
  const onPrev = prev ? () => go(prev, -1) : null;
  const addReason = addExerciseReason(block.id);
  const menuItems: MenuItem[] = ex
    ? [
        { title: 'Swap exercise', testID: 'menu-swap', onPress: () => handlers.onSwap(ex) },
        ...(onAddExercise
          ? [
              {
                title: superset ? `+ Add exercise to Superset ${letter ?? ''}`.trimEnd() : '+ Add exercise after this',
                testID: 'menu-add-exercise',
                disabled: addReason !== null,
                detail: addReason ?? undefined,
                onPress: () => onAddExercise(block.id),
              },
            ]
          : []),
      ]
    : [];
  const onMore = readOnly || !ex ? null : () => setMenuOpen(true);
  const position = blockOrder.indexOf(blockIndex) + 1;

  const bodyEl = (
    <>
            {superset && ex ? (
              <View style={[styles.column, { maxWidth: layout.maxWidth, alignSelf: 'center', paddingTop: compact ? space[2] : space[3] }]}>
                <View testID="round-row" style={[styles.roundRow, { paddingHorizontal: layout.gutter, gap: space[2] }]}>
                  <Text testID="round-label" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[logText('body'), styles.strong, styles.flex]} numberOfLines={1}>
                    {letter ? `Superset ${letter}` : 'Superset'} · Round {rounds.round} of {rounds.rounds}
                  </Text>
                  <View style={[styles.order, { gap: 4 }]} accessible accessibilityLabel={`Order: ${model.exercises.map((e) => e.exerciseIndex + 1).join(' then ')}`}>
                    {model.exercises.map((e, i) => (
                      <View key={e.logExerciseId} style={[styles.order, { gap: 4 }]}>
                        {i > 0 ? (
                          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]}>
                            →
                          </Text>
                        ) : null}
                        <View style={e.exerciseIndex === at.exerciseIndex ? null : styles.dim}>
                          <ExerciseDot index={e.exerciseIndex} accessible={false} sized={{ dot: 20, numeral: 11 }} />
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
                <ExerciseStrip
                  stepKey={key}
                  left={sides.left}
                  right={sides.right}
                  prevName={prevName}
                  nextName={nextName}
                  name={ex.name}
                  number={at.exerciseIndex + 1}
                  tag={`${letter ?? ''}${at.exerciseIndex + 1} of ${model.exercises.length}`}
                  detail={details[doc.exerciseId]}
                  onPrev={() => go(prev, -1)}
                  onNext={() => go(next, 1)}
                  onHowTo={() => handlers.onInfo(ex)}
                  onMore={onMore}
                />
              </View>
            ) : null}
            {!superset && model.kind !== 'option' && ex ? (
              <View style={[styles.column, { maxWidth: layout.maxWidth, alignSelf: 'center', paddingHorizontal: layout.gutter }]}>
                <ClassicHeader
                  stepKey={key}
                  name={ex.name}
                  detail={details[doc.exerciseId]}
                  restLine={ex.restLine}
                  lastLine={ex.lastLine}
                  prevName={prevName}
                  nextName={nextName}
                  onPrev={() => go(prev, -1)}
                  onNext={() => go(next, 1)}
                  onHowTo={() => handlers.onInfo(ex)}
                  onMore={onMore}
                />
              </View>
            ) : null}
            <Scroll
              page={here.page}
              restoreAfterKeyboard
              testID={`page-${here.page}`}
              style={styles.fill}
              contentContainerStyle={[styles.pageContent, { paddingHorizontal: layout.gutter, paddingBottom: space[6] + KEYBOARD_ROOM + toastRoom }]}
            >
              <View style={[styles.column, { maxWidth: layout.maxWidth }]}>
                {model.kind === 'option' ? (
                  <OptionPage
                    model={model}
                    page={here.page}
                    units={units}
                    details={details}
                    handlers={handlers}
                    headingRef={null}
                    onMarkAll={readOnly || model.allDone ? null : () => onMarkAll([model.exercise.logExerciseId], model.exercise.logExerciseId)}
                    readOnly={readOnly}
                    recentSetId={recentSetId}
                    onAddExercise={onAddExercise ? () => onAddExercise(block.id) : null}
                    addExerciseReason={addReason}
                    coachName={coachName}
                    coachNote={firstPage ? coachNote : null}
                    exerciseNotes={exerciseNotes}
                    lastLoaded={lastLoaded}
                  />
                ) : ex && table ? (
                  <>
                    {note ? (
                      <View testID="coach-note" style={[styles.note, { marginTop: space[3], padding: space[3], borderRadius: 14 }]}>
                        <Text maxFontSizeMultiplier={1.4} style={[text('caption'), styles.noteWho]}>
                          {coachName ? `${coachName} (coach)` : 'Your coach'}
                        </Text>
                        <Text maxFontSizeMultiplier={1.4} style={[text('body'), styles.noteText]}>
                          {note}
                        </Text>
                      </View>
                    ) : null}
                    <SegmentBar name={ex.name} hasNote={doc.note !== null && doc.note.trim() !== ''} onHistory={() => handlers.onLastTime(ex)} onNotes={readOnly ? null : () => handlers.onMessage(ex)} />
                    <View style={{ marginTop: compact ? space[2] : space[3] }}>
                      <SetsCard
                        model={card}
                        idKey={idKey}
                        units={units}
                        page={here.page}
                        readOnly={readOnly}
                        recentSetId={recentSetId}
                        handlers={table}
                        onMarkAll={readOnly || card.rows.every((r) => r.done) ? null : () => onMarkAll([ex.logExerciseId], null)}
                        onPill={() => showInfo({ title: 'Each side', lines: [ex.badgeHelp ?? 'Do the reps on one side, then the same on the other side.'], testID: 'each-side-info' })}
                        drop={!readOnly && drop.show ? () => handlers.onDrop(ex, drop.afterSetId) : null}
                        onAddSet={readOnly ? null : () => handlers.onAddSet(ex)}
                      />
                    </View>
                  </>
                ) : null}
              </View>
            </Scroll>
    </>
  );
  lastBody.current = { key, el: bodyEl };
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
              accessibilityLabel={superset ? title : `${title}, exercise ${position} of ${blockOrder.length}`}
              accessibilityHint="Shows every exercise, to jump to any of them."
              style={({ pressed }) => [styles.headerTitle, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[logText('sectionHeading'), styles.centre]} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_SCALE}>
                {superset ? `${title} ▾` : title}
              </Text>
              {superset ? null : (
                <Text testID="pages-position" style={[text('caption'), styles.soft, styles.centre]} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_SCALE}>
                  Exercise {position} of {blockOrder.length} ▾
                </Text>
              )}
            </Pressable>
            {superset ? (
              <Text testID="log-elapsed" style={[text('caption'), styles.elapsed]} numberOfLines={2} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
                {elapsed}
              </Text>
            ) : (
              // Balances the × so the title stays centred (no time on a single exercise: the mock-up).
              <View style={styles.elapsed} />
            )}
          </View>
          {/* The step: a sideways swipe anywhere on it moves one step (it wraps the vertical scroll, so it can take a
              slightly diagonal swipe first); the old step slides out while the new one slides in. */}
          <View testID="step-body" style={[styles.fill, styles.clip]} onLayout={(e) => setBodyWidth(e.nativeEvent.layout.width)} {...bodySwipe.panHandlers}>
            {leaving && leaving.key !== key ? (
              <Animated.View
                key={leaving.key}
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[StyleSheet.absoluteFill, reduceMotion ? { opacity: motion.oldFade } : { transform: [{ translateX: motion.oldX }] }]}
              >
                {leaving.el}
              </Animated.View>
            ) : null}
            <Animated.View key={key} style={[StyleSheet.absoluteFill, { transform: [{ translateX: motion.newX }] }, reduceMotion && leaving ? { opacity: motion.newFade } : null]}>
              {bodyEl}
            </Animated.View>
          </View>
          <View pointerEvents="box-none" style={[styles.toast, { bottom: footerHeight + space[2], paddingHorizontal: layout.gutter }]}>
            <View pointerEvents="box-none" style={[styles.column, { maxWidth: layout.maxWidth }]} onLayout={(e) => setToastHeight(e.nativeEvent.layout.height)}>
              {advance ? (
                <Pressable
                  testID="advance-stay"
                  onPress={() => {
                    pendingTick.current = null;
                    setAdvance(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Moving to ${advance.name}. Stay on this exercise`}
                  accessibilityLiveRegion="polite"
                  style={({ pressed }) => [styles.advance, { borderRadius: radius.pill, paddingVertical: space[2], paddingHorizontal: space[4] }, pressed && { opacity: pressedOpacity }]}
                >
                  <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('body'), styles.advanceText]}>
                    Moving to {advance.name}… <Text style={styles.advanceStay}>Stay</Text>
                  </Text>
                </Pressable>
              ) : (
                toast
              )}
            </View>
          </View>
          <View onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}>
            <StepFooter
              kind={superset ? 'superset' : 'single'}
              done={progress.done}
              total={progress.total}
              nextLabel={!showNext ? null : superset ? (next ? 'Next' : 'Finish workout') : loggerNextLabel(log, blockOrder, at)}
              nextHint={next ? `Next: ${nextName}${next.blockIndex === blockIndex && log.blocks[blockIndex]?.kind === 'superset' ? `, round ${next.round}` : ''}` : null}
              onNext={onNext}
              onPrev={onPrev}
              bottomInset={insets.bottom}
            />
          </View>
          <ActionMenu title={menuOpen && ex ? ex.name : null} items={menuItems} onClose={() => setMenuOpen(false)} />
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
