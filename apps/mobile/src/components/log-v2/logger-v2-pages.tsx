// Logger v2 (behind LOGGER_V2_ENABLED, see lib/logger-v2-flag.ts): the logging screen in Luis's direction
// (owner-approved mock-up, 30 Nov 2026). It replaces only how the pages draw. The log, its store and sync, and every
// edit (the same PageHandlers, sheets and Undo bar the current logger uses) stay as they are.
//
//   header (×, the workout's name ▾ to the overview, time in)
//   exercise strip: previous · current · next (swipe on the strip, or tap a tab)
//   icon bar: How to · Swap · Last time · Note · + Exercise
//   Sets card (one exercise at a time; in a superset, the exercise on the strip)
//   footer: one bar for the whole workout, then Next / Finish workout
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Keyboard, LayoutAnimation, Pressable, StyleSheet, Text, View, useWindowDimensions, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  completedSetCount,
  cursorStep,
  liveExercises,
  loggerDropButton,
  loggerNextLabel,
  loggerStrip,
  nextStop,
  progressContext,
  settleStop,
  tickedSetStop,
  workoutSetProgress,
  type ProgressionHistory,
  type Stop,
  type Units,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { OptionPage, type PageHandlers } from '@/components/log/log-pages';
import { RowSwipeContext, type RowSwipeHost } from '@/components/log/set-table';
import { CloseButton } from '@/components/ui/nav-buttons';
import { Divider } from '@/components/ui/divider';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import type { LastResults } from '@/lib/log-api';
import { buildPage, elapsedLabel, prefillSets, type ExerciseModel, type FlowPlace, type FlowSection } from '@/lib/log-flow-model';
import { LogLayoutOverride, useLogLayout } from '@/lib/log-layout';
import { isCompact, loggerV2Layout } from '@/lib/logger-v2-layout';
import { setsCard } from '@/lib/logger-v2-rows';
import { supersetLetters } from '@/lib/workouts';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { ExerciseStrip } from './exercise-strip';
import { IconBar } from './icon-bar';
import { ProgressFooter } from './progress-footer';
import { SetsCard } from './sets-card';

const HEADER_MAX_SCALE = logMaxFontScale(1.6);
const KEYBOARD_ROOM = 56;

/** A page's scroll view that makes room for the keypad (the current logger's PageScroll, passed in). */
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

/** Where a page opens: a superset at the exercise of the set after the last tick, else its (first) exercise. */
function openingStop(log: WorkoutLogDoc, blockIndex: number): Stop {
  const block = log.blocks[blockIndex];
  if (block?.kind === 'superset') {
    const at = cursorStep(block);
    return { blockIndex, exerciseIndex: at?.exerciseIndex ?? liveExercises(block)[0]?.exerciseIndex ?? 0 };
  }
  return { blockIndex, exerciseIndex: block ? (liveExercises(block)[0]?.exerciseIndex ?? 0) : 0 };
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
  onNextPage,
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
  /**
   * Next onto another page: asks first when this page has sets not ticked, exactly as the current logger's Next does
   * (Tick all / Skip them / Cancel), then runs `move`. A swipe or a tab tap moves without asking, as a page swipe does.
   */
  onNextPage: (from: FlowPlace, move: () => void) => void;
  onSections: () => void;
  onClose: () => void;
  onMarkAll: (logExerciseIds: string[], pickOf: string | null) => void;
  /** "Finish workout": the finish sheet. */
  onFinish: () => void;
  /** + Exercise: after (or, on a superset, into) this block; null hides it (read only). */
  onAddExercise: ((afterBlockId: string) => void) | null;
  addExerciseReason: (blockId: string) => string | null;
  showInfo: (info: { title: string; lines: string[]; testID: string }) => void;
  toast: ReactNode;
  toastOpen: boolean;
  Scroll: PageScrollComponent;
}) {
  const { logText, text, space } = useTheme();
  // The new logger's sizes: compact on iPhone SE, one centred column of at most 560 pt on iPad (logger-v2-layout.ts),
  // passed down to the rows and boxes.
  const base = useLogLayout();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const layout = useMemo(() => loggerV2Layout(base, windowWidth, windowHeight), [base, windowWidth, windowHeight]);
  const insets = useSafeAreaInsets();
  const elapsed = useElapsed(log.startedAt);
  const [footerHeight, setFooterHeight] = useState(0);
  const [toastHeight, setToastHeight] = useState(0);

  const blockOrder = useMemo(() => sections.flatMap((s) => s.pages.map((p) => p.blockIndex)), [sections]);
  const page = sections[here.section]?.pages[here.page];
  const blockIndex = page?.blockIndex ?? blockOrder[0] ?? 0;
  // The exercise on the strip; a page opened from outside (the overview, a deep link) starts at its opening stop.
  const [picked, setPicked] = useState<Stop>(() => openingStop(log, blockIndex));
  const wanted = picked.blockIndex === blockIndex ? picked : openingStop(log, blockIndex);
  const at = settleStop(log, blockOrder, wanted) ?? wanted;

  // Watching the coach log (read only, recentSetId is his latest tick): the strip follows each tick to its exercise,
  // eased, and never while a box is being typed in (it waits for the keyboard to close). A tick on another page goes
  // to that page too (as the current logger does); the tick counts as followed only once its page is the one shown,
  // so the strip then lands on the ticked exercise, not the page's opening one.
  const atRef = useRef(at);
  atRef.current = at;
  const followed = useRef(recentSetId);
  useEffect(() => {
    if (recentSetId === followed.current) return;
    const move = () => {
      const to = tickedSetStop(log, blockOrder, recentSetId);
      if (to && to.blockIndex !== blockIndex) {
        setPicked(to);
        for (let s = 0; s < sections.length; s += 1) {
          const p = sections[s].pages.findIndex((x) => x.blockIndex === to.blockIndex);
          if (p >= 0) return onPlace({ section: s, page: p });
        }
      }
      followed.current = recentSetId;
      if (!to || (to.blockIndex === atRef.current.blockIndex && to.exerciseIndex === atRef.current.exerciseIndex)) return;
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setPicked(to);
    };
    if (!Keyboard.isVisible()) return move();
    const sub = Keyboard.addListener('keyboardDidHide', move);
    return () => sub.remove();
    // onPlace and sections are read when a tick arrives, not followed.
  }, [recentSetId, log, blockIndex, blockOrder]);

  // One swiped row open at a time; no pager to hold (the strip is the only sideways move).
  const openRow = useRef<{ current: () => void } | null>(null);
  const swipeHost = useMemo<RowSwipeHost>(
    () => ({
      lockPager: () => undefined,
      opened: (close) => {
        if (openRow.current && openRow.current !== close) openRow.current.current();
        openRow.current = close;
      },
      pageBack: () => undefined,
    }),
    [],
  );

  const model = useMemo(() => (page ? buildPage(log, page, units, last, history) : null), [log, page, units, last, history]);

  const go = (to: Stop | null) => {
    if (!to) return;
    Keyboard.dismiss();
    setPicked(to);
    if (to.blockIndex === blockIndex) return;
    for (let s = 0; s < sections.length; s += 1) {
      const p = sections[s].pages.findIndex((x) => x.blockIndex === to.blockIndex);
      if (p >= 0) return onPlace({ section: s, page: p });
    }
  };

  if (!page || !model) return null;
  const strip = loggerStrip(log, blockOrder, at);
  const block = log.blocks[blockIndex];
  const doc = block.exercises[at.exerciseIndex] ?? block.exercises[0];
  const ex: ExerciseModel | undefined =
    model.kind === 'superset' ? (model.exercises.find((e) => e.exerciseIndex === at.exerciseIndex) ?? model.exercises[0]) : model.exercise;
  const progression = { history, units };
  const prefill = prefillSets(doc, last, progression);
  const card = setsCard(doc, units, prefill, last[doc.exerciseId]?.sets ?? []);
  const drop = loggerDropButton(doc, units, prefill);
  const progress = workoutSetProgress(log);
  const letter = page.kind === 'superset' ? (supersetLetters(log.blocks)[blockIndex] ?? null) : null;
  const next = nextStop(log, blockOrder, at);
  const nextLabel = loggerNextLabel(log, blockOrder, at);
  // Never a Finish before anything is logged (the current logger's rule); read only has no button.
  const showNext = !readOnly && (next !== null || completedSetCount(log) > 0);
  const firstPage = blockOrder[0] === blockIndex;
  const note = (ex && exerciseNotes[ex.logExerciseId]) ?? (firstPage ? coachNote : null);
  const toastRoom = toastOpen ? toastHeight + space[2] : 0;
  const idKey = `${here.page}-${at.exerciseIndex}`;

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
            accessibilityLabel={title}
            accessibilityHint="Shows every exercise, to jump to any of them."
            style={({ pressed }) => [styles.headerTitle, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[logText('sectionHeading'), styles.centre]} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_SCALE}>
              {title} ▾
            </Text>
          </Pressable>
          <Text testID="log-elapsed" style={[text('caption'), styles.elapsed]} numberOfLines={2} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
            {elapsed}
          </Text>
        </View>
        <View style={[styles.column, { maxWidth: layout.maxWidth, alignSelf: 'center' }]}>
          <ExerciseStrip
            prev={strip.prev}
            current={strip.current}
            next={strip.next}
            detail={details[doc.exerciseId]}
            onPrev={() => go(strip.prev)}
            onNext={() => go(strip.next)}
            onCurrent={() => ex && handlers.onInfo(ex)}
          />
        </View>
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
                addExerciseReason={addExerciseReason(block.id)}
                coachName={coachName}
                coachNote={firstPage ? coachNote : null}
                exerciseNotes={exerciseNotes}
                lastLoaded={lastLoaded}
              />
            ) : ex ? (
              <>
                <IconBar
                  name={ex.name}
                  onHowTo={() => handlers.onInfo(ex)}
                  onSwap={readOnly ? null : () => handlers.onSwap(ex)}
                  swapDotted={ex.substitute !== null && !ex.substitute.locked}
                  onLastTime={() => handlers.onLastTime(ex)}
                  onNote={readOnly ? null : () => handlers.onMessage(ex)}
                  onAddExercise={onAddExercise ? () => onAddExercise(block.id) : null}
                  addExerciseTitle={block.kind === 'superset' ? 'Add an exercise, to this superset or after it' : 'Add an exercise after this one'}
                  addExerciseReason={addExerciseReason(block.id)}
                />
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
                <View style={{ marginTop: isCompact(windowWidth, windowHeight) ? space[2] : space[3] }}>
                  <SetsCard
                    model={card}
                    idKey={idKey}
                    units={units}
                    page={here.page}
                    readOnly={readOnly}
                    recentSetId={recentSetId}
                    handlers={handlers.table(ex)}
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
        <View pointerEvents="box-none" style={[styles.toast, { bottom: footerHeight + space[2], paddingHorizontal: layout.gutter }]}>
          <View pointerEvents="box-none" style={[styles.column, { maxWidth: layout.maxWidth }]} onLayout={(e) => setToastHeight(e.nativeEvent.layout.height)}>
            {toast}
          </View>
        </View>
        <View onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}>
          <ProgressFooter
            count={progress.label}
            context={progressContext(log, blockOrder, blockIndex, letter)}
            fraction={progress.fraction}
            nextLabel={showNext ? nextLabel : null}
            onNext={() => {
              if (!next) return onFinish();
              if (next.blockIndex === blockIndex) return go(next);
              onNextPage(here, () => go(next));
            }}
            bottomInset={insets.bottom}
          />
        </View>
      </View>
    </RowSwipeContext.Provider>
    </LogLayoutOverride>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.bg },
  headerTitle: { flex: 1, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  centre: { textAlign: 'center' },
  elapsed: { width: 56, textAlign: 'right', color: palette.text2 },
  column: { width: '100%' },
  pageContent: { alignItems: 'center' },
  toast: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  note: { backgroundColor: palette.infoBg },
  noteWho: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  noteText: { color: palette.text },
});
