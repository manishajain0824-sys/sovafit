// Logger v2: one step's body, drawn from its stop (the superset strip or the single header, History | Notes, the Sets
// card, all in the page's scroll). logger-v2-pages.tsx draws one per layer of the step transition
// (lib/logger-v2-transition.ts): the step shown, and while moving or dragging the steps beside it. Every layer is
// drawn live from the log, so a step coming in or going out is always the real step.
//
// Only the `live` layer takes touches and is read by screen readers and test tools; the others are hidden from both
// (so the same test ids are never seen twice), and they don't register their boxes for the keyboard bar's ‹ › or their
// rows for the page's row swipes (a step beside the one shown can be the same exercise).
import { memo, useContext, useMemo, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  loggerDropButton,
  nextStop,
  prevStop,
  sideCard,
  sideCards,
  stopKey,
  stopName,
  stopCurrentSetIds,
  stopDropBase,
  stopRounds,
  type LogExerciseDoc,
  type ProgressionHistory,
  type Stop,
  type WorkoutLogDoc,
  weightUnitOf,
  type UnitsLike,
  amrapLabel,
  amrapRoundReps,
} from '@caltracker/shared';
import { OptionPage, type PageHandlers } from '@/components/log/log-pages';
import { FieldNavContext, RowSwipeContext, type FieldNav, type RowSwipeHost, type TableHandlers } from '@/components/log/set-table';
import { ExerciseDot } from '@/components/ui/exercise-dot';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import type { LastResults } from '@/lib/log-api';
import { buildPage, prefillSets, type ExerciseModel, type FlowSection } from '@/lib/log-flow-model';
import type { LogLayout } from '@/lib/log-layout';
import { setsCard } from '@/lib/logger-v2-rows';
import type { SetTimer } from '@/lib/set-timer';
import type { Stopwatch } from '@/lib/stopwatch';
import { supersetLetters } from '@/lib/workouts';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { amrapSkippedView, stepRowsReadOnly } from './amrap-logic';
import { AmrapSkipped } from './amrap-skipped';
import { ClassicHeader } from './classic-header';
import { FailureLine, ProgressionLine, SubstituteLine } from './coach-lines';
import { ExerciseStrip, type StripNeighbour } from './exercise-strip';
import type { PageScrollComponent } from './logger-v2-pages';
import { SegmentBar } from './segment-bar';
import { SetsCard } from './sets-card';
import { StopwatchPill } from './stopwatch-pill';
import { TimerPill } from './timer-pill';

const MAX_FONT_SCALE = logMaxFontScale(1.3);
const KEYBOARD_ROOM = 56;

/** The page (section and index) a block is on; null when it is on none. */
export function placeOfBlock(sections: readonly FlowSection[], blockIndex: number): { section: number; page: number } | null {
  for (let s = 0; s < sections.length; s += 1) {
    const p = sections[s].pages.findIndex((x) => x.blockIndex === blockIndex);
    if (p >= 0) return { section: s, page: p };
  }
  return null;
}

/**
 * A layer's contexts: the SAME two providers whether the layer is live or not, only their values change (the page's
 * keyboard-bar navigation and row-swipe host when live, none when not). Switching the tree itself would remount the
 * whole step (its scroll back to the top, every row rebuilt) each time a step goes in or out. Pure, so tested.
 */
export function layerProviders(live: boolean, nav: FieldNav | null, host: RowSwipeHost | null, body: ReactNode): ReactElement {
  return (
    <FieldNavContext.Provider value={live ? nav : null}>
      <RowSwipeContext.Provider value={live ? host : null}>{body}</RowSwipeContext.Provider>
    </FieldNavContext.Provider>
  );
}

/** A pick-one step's "go to failure" line, from the exercise it shows: its table's labels carry numbers only. */
export function optionSubline(block: { exercises: readonly { id: string; sets: LogExerciseDoc['sets'] }[] }, shownId: string, idKey: string): ReactElement | null {
  const shown = block.exercises.find((e) => e.id === shownId);
  return shown ? <FailureLine sets={shown.sets} idKey={idKey} /> : null;
}

/** The coach's substitute line for the exercise shown: tapping it opens the same sheet as ••• → Swap today. */
export function substituteSlot(ex: ExerciseModel, idKey: string, readOnly: boolean, handlers: Pick<PageHandlers, 'onSubstitute'>): ReactElement {
  return <SubstituteLine sub={ex.substitute} idKey={idKey} readOnly={readOnly} onPress={() => handlers.onSubstitute(ex)} />;
}

export type StepBodyProps = {
  stop: Stop;
  /** The step shown (takes touches, read by VoiceOver); false for a step going out or beside it. */
  live: boolean;
  log: WorkoutLogDoc;
  sections: readonly FlowSection[];
  blockOrder: readonly number[];
  units: UnitsLike;
  last: LastResults;
  history: ProgressionHistory;
  details: Record<string, ExerciseDetail>;
  handlers: PageHandlers;
  /** The row handlers for an exercise, with ✓ noted for the auto-advance (the page's). */
  tableFor: (ex: ExerciseModel) => TableHandlers;
  readOnly: boolean;
  recentSetId: string | null;
  coachName: string | null;
  coachNote: string | null;
  exerciseNotes: Record<string, string>;
  lastLoaded: boolean;
  layout: LogLayout;
  compact: boolean;
  toastRoom: number;
  onMarkAll: (logExerciseIds: string[], pickOf: string | null) => void;
  onAddExercise: ((afterBlockId: string) => void) | null;
  addExerciseReason: (blockId: string) => string | null;
  showInfo: (info: { title: string; lines: string[]; testID: string }) => void;
  onMove: (to: Stop | null, way: -1 | 1) => void;
  onMore: (() => void) | null;
  Scroll: PageScrollComponent;
  /** The set last ticked while on a step (by stopKey), kept in memory by the page; null: none since the app opened. */
  tickedHere: (stepKey: string) => string | null;
  /** The screen's stopwatch (one for the whole workout screen, so it runs on while moving between steps). */
  stopwatch: Stopwatch;
  onStopwatch: (action: 'toggle' | 'lap' | 'reset') => void;
  /** The screen's set timer (Luis #72), with its start and stop. */
  setTimer: SetTimer;
  onTimerStart: (seconds: number) => void;
  onTimerStop: () => void;
  /** The AMRAP blocks skipped on this screen (their page is read only, drawing 29 Dec). */
  skippedAmraps: readonly string[];
};

function StepBodyView(props: StepBodyProps): ReactNode {
  const { stop, live, log, sections, blockOrder, units, last, history, details, handlers, tableFor, readOnly, recentSetId } = props;
  const { coachName, coachNote, exerciseNotes, lastLoaded, layout, compact, toastRoom, onMarkAll, onAddExercise, addExerciseReason, showInfo, onMove, onMore, Scroll, tickedHere, stopwatch, onStopwatch, setTimer, onTimerStart, onTimerStop, skippedAmraps } = props;
  const { logText, text, space } = useTheme();
  const nav = useContext(FieldNavContext);
  const host = useContext(RowSwipeContext);
  const place = placeOfBlock(sections, stop.blockIndex);
  const page = place ? sections[place.section]?.pages[place.page] : undefined;
  const model = useMemo(() => (page ? buildPage(log, page, units, last, history) : null), [log, page, units, last, history]);
  if (!place || !page || !model) return null;
  const pageIndex = place.page;
  const block = log.blocks[stop.blockIndex];
  const rowsReadOnly = stepRowsReadOnly(log, stop.blockIndex, readOnly);
  if (!block) return null;
  // A skipped AMRAP has a page of its own, read only (drawing 29 Dec): no strip, tools, sets, Swap or menu.
  if (amrapSkippedView(log, stop.blockIndex, skippedAmraps)) {
    const reps = amrapRoundReps(block);
    const rows = block.exercises.map((e, i) => ({ id: e.id, name: e.exerciseName, reps: reps[i] ?? 0, detail: details[e.exerciseId] }));
    return layerProviders(
      live,
      nav,
      host,
      <View style={styles.fill} pointerEvents={live ? 'auto' : 'none'} accessibilityElementsHidden={!live} importantForAccessibility={live ? 'auto' : 'no-hide-descendants'}>
        <Scroll page={place.page} testID={`page-${place.page}`} style={styles.fill} contentContainerStyle={[styles.pageContent, { paddingHorizontal: layout.gutter, paddingTop: space[4], paddingBottom: space[6] + toastRoom }]}>
          <View style={[styles.column, { maxWidth: layout.maxWidth }]}>
            <AmrapSkipped label={amrapLabel(block)} rows={rows} />
          </View>
        </Scroll>
      </View>,
    );
  }
  const ex: ExerciseModel | undefined = model.kind === 'superset' ? (model.exercises.find((e) => e.exerciseIndex === stop.exerciseIndex) ?? model.exercises[0]) : model.exercise;
  const doc = block.exercises[stop.exerciseIndex] ?? block.exercises[0];
  const superset = model.kind === 'superset';
  const prefill = prefillSets(doc, last, { history, units });
  const card = setsCard(doc, units, prefill, last[doc.exerciseId]?.sets ?? [], superset ? stopCurrentSetIds(log, stop) : undefined);
  // A drop goes directly under the set it drops from: a superset step's round set (or a later set ticked on this step),
  // else the set ticked last (shared).
  // undefined (a single): the shared rule; null (a superset step without a working set): no Drop set.
  const tickedOnStep = superset ? tickedHere(stopKey(stop)) : null;
  const roundSetId = superset ? stopDropBase(log, stop, tickedOnStep) : undefined;
  const drop = loggerDropButton(doc, weightUnitOf(units), prefill, roundSetId, tickedOnStep);
  const letter = superset ? (supersetLetters(log.blocks)[stop.blockIndex] ?? null) : null;
  const prev = prevStop(log, blockOrder, stop);
  const next = nextStop(log, blockOrder, stop);
  const prevName = prev ? stopName(log, prev) : null;
  const nextName = next ? stopName(log, next) : null;
  const firstPage = blockOrder[0] === stop.blockIndex;
  const note = (ex && exerciseNotes[ex.logExerciseId]) ?? (firstPage ? coachNote : null);
  const idKey = `${pageIndex}-${stop.exerciseIndex}`;
  const sides = sideCards(log, blockOrder, stop);
  const rounds = stopRounds(log, stop);
  const addReason = addExerciseReason(block.id);
  const table = ex ? tableFor(ex) : null;
  // The icon-only Swap beside ••• (coach, 8 Dec): the menu's "Swap exercise", shown wherever ••• is.
  const onSwap = onMore && ex ? () => handlers.onSwap(ex) : null;
  // The gallery strip's neighbours: the previous / next step if it is in the same superset.
  const count = superset ? model.exercises.length : 0;
  const neighbour = (s: Stop | null): StripNeighbour | null => {
    if (!superset || !s || s.blockIndex !== stop.blockIndex) return null;
    const exDoc = block.exercises[s.exerciseIndex];
    return { key: stopKey(s), card: sideCard(log, s), tag: `${letter ?? ''}${s.exerciseIndex + 1} of ${count}`, detail: exDoc ? details[exDoc.exerciseId] : undefined };
  };

  const body = (
    <View
      style={styles.fill}
      pointerEvents={live ? 'auto' : 'none'}
      accessibilityElementsHidden={!live}
      importantForAccessibility={live ? 'auto' : 'no-hide-descendants'}
    >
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
                  <View style={e.exerciseIndex === stop.exerciseIndex ? null : styles.dim}>
                    <ExerciseDot index={e.exerciseIndex} accessible={false} sized={{ dot: 20, numeral: 11 }} />
                  </View>
                </View>
              ))}
            </View>
          </View>
          <ExerciseStrip
            left={sides.left}
            right={sides.right}
            self={sideCard(log, stop)}
            prevCard={neighbour(prev)}
            nextCard={neighbour(next)}
            leftShown={count > 2}
            prevName={prevName}
            nextName={nextName}
            name={ex.name}
            number={stop.exerciseIndex + 1}
            tag={`${letter ?? ''}${stop.exerciseIndex + 1} of ${model.exercises.length}`}
            detail={details[doc.exerciseId]}
            onPrev={() => onMove(prev, -1)}
            onNext={() => onMove(next, 1)}
            onHowTo={() => handlers.onInfo(ex)}
            onMore={onMore}
            onSwap={onSwap}
          />
        </View>
      ) : null}
      {!superset && model.kind !== 'option' && ex ? (
        <View style={[styles.column, { maxWidth: layout.maxWidth, alignSelf: 'center', paddingHorizontal: layout.gutter }]}>
          <ClassicHeader
            name={ex.name}
            detail={details[doc.exerciseId]}
            restLine={ex.restLine}
            lastLine={ex.lastLine}
            onHowTo={() => handlers.onInfo(ex)}
            onMore={onMore}
            onSwap={onSwap}
          />
        </View>
      ) : null}
      <Scroll
        page={pageIndex}
        restoreAfterKeyboard
        testID={`page-${pageIndex}`}
        style={styles.fill}
        contentContainerStyle={[styles.pageContent, { paddingHorizontal: layout.gutter, paddingBottom: space[6] + KEYBOARD_ROOM + toastRoom }]}
      >
        <View style={[styles.column, { maxWidth: layout.maxWidth }]}>
          {model.kind === 'option' ? (
            <OptionPage
              model={model}
              subline={optionSubline(block, model.exercise.logExerciseId, idKey)}
              page={pageIndex}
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
              {/* A superset step: the shown exercise's coach substitute, right under the strip. */}
              {superset ? substituteSlot(ex, idKey, readOnly, handlers) : null}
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
              <SegmentBar name={ex.name} hasNote={doc.note !== null && doc.note.trim() !== ''} onHistory={() => handlers.onLastTime(ex)} onNotes={readOnly ? null : () => handlers.onMessage(ex)}
                middle={readOnly ? null : (
                  <>
                    <StopwatchPill watch={stopwatch} onToggle={() => onStopwatch('toggle')} onLap={() => onStopwatch('lap')} onReset={() => onStopwatch('reset')} />
                    <TimerPill timer={setTimer} onStart={onTimerStart} onStop={onTimerStop} lastSeconds={setTimer.total > 0 ? setTimer.total : null} />
                  </>
                )}
              />
              {/* A single exercise: the coach substitute under History | Notes. */}
              {superset ? null : substituteSlot(ex, idKey, readOnly, handlers)}
              <View style={{ marginTop: compact ? space[2] : space[3] }}>
                <SetsCard
                  model={card}
                  idKey={idKey}
                  units={units}
                  page={pageIndex}
                  readOnly={rowsReadOnly}
                  recentSetId={recentSetId}
                  handlers={table}
                  onMarkAll={rowsReadOnly || card.rows.every((r) => r.done) ? null : () => onMarkAll([ex.logExerciseId], null)}
                  onPill={(pill) =>
                    pill === 'Weight per hand'
                      ? showInfo({ title: 'Weight per hand', lines: ['Type the weight you hold in one hand, not both together.'], testID: 'weight-per-hand-info' })
                      : showInfo({ title: 'Each side', lines: [ex.badgeHelp ?? 'Do the reps on one side, then the same on the other side.'], testID: 'each-side-info' })
                  }
                  drop={!rowsReadOnly && drop.show ? () => handlers.onDrop(ex, drop.afterSetId) : null}
                  onAddSet={rowsReadOnly ? null : () => handlers.onAddSet(ex)}
                  subline={
                    <>
                      <ProgressionLine line={ex.progression} idKey={idKey} />
                      <FailureLine sets={doc.sets} idKey={idKey} />
                    </>
                  }
                />
              </View>
            </>
          ) : null}
        </View>
      </Scroll>
    </View>
  );
  return layerProviders(live, nav, host, body);
}

export const StepBody = memo(StepBodyView);

const styles = StyleSheet.create({
  // No background of its own: the step body behind it has one, and the gallery strip of the layer beside it can show
  // through while the two layers hand over (exercise-strip.tsx).
  fill: { flex: 1 },
  flex: { flex: 1 },
  soft: { color: palette.text2 },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  column: { width: '100%' },
  roundRow: { flexDirection: 'row', alignItems: 'center' },
  order: { flexDirection: 'row', alignItems: 'center' },
  dim: { opacity: 0.45 },
  pageContent: { alignItems: 'center' },
  note: { backgroundColor: palette.infoBg },
  noteWho: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  noteText: { color: palette.text },
});
