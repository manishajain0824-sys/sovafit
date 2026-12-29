// The pages inside a section: a straight exercise, a superset (round by round) and a pick-one group (approved Logger
// and Superset boards, 2026-11-19). They only draw the page model (log-flow-model.ts); every edit goes back to the
// screen through the handlers. readOnly (the coach logs the workout): the same pages with the coach's numbers, and
// no control that edits.
import type { UnitsLike } from '@caltracker/shared';
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type HostInstance } from 'react-native';

import { Button } from '@/components/ui';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import { logControls } from '@/lib/coach-watch';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import {
  anyRoundOpen,
  foldAfterRoundChange,
  foldAll,
  isRoundOpen,
  toggleRound,
  type ExerciseModel,
  type FoldState,
  type OptionPageModel,
  type RoundModel,
  type RowModel,
  type StraightPageModel,
  type SupersetPageModel,
  type DropButton,
} from '@/lib/log-flow-model';
import { ChevronIcon } from '@/components/ui/icons';
import { LockIcon } from '@/components/settings/icons';
import { palette, pressedOpacity, white, segmentOnFill, segmentOnText } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { noteCard, useLogLayout, type LogLayout, type NoteItem } from '@/lib/log-layout';
import { ExerciseDemo, ExerciseTools, Tool } from './exercise-tools';
import { SetActions, SetRowLine, SetTable, useShowLastColumn, type TableHandlers } from './set-table';
import { fontFamilyFor } from '@/theme/fonts';
import { AddExerciseTool } from './exercise-tools';
import { ExerciseBadges } from '@/components/exercise-badges';
import { Badge } from '@/components/ui/badge';
import { ExerciseDot, exerciseColour } from '@/components/ui/exercise-dot';
import { summaryFit, summarySizes, type SummarySizes } from '@/lib/round-summary-fit';
import { supersetPagePlan, supersetTableLines, tableColumns } from '@/lib/superset-table';
import { SupersetSetsTable, type LineEntry } from './superset-table';
import { Divider } from '@/components/ui/divider';

export type PageHandlers = {
  table: (ex: ExerciseModel) => TableHandlers;
  onAddSet: (ex: ExerciseModel) => void;
  /** "+ Add round" on a superset: tops every exercise up to the longest, then one more set each. */
  onAddRound: (model: SupersetPageModel) => void;
  /** "↓ Drop set" on one exercise: a drop after this set (and its drops), the cursor in its reps. */
  onDrop: (ex: ExerciseModel, afterSetId: string) => void;
  /** "↓ Drop set" on a superset: "Drop set for which exercise?". */
  onSupersetDrop: (model: SupersetPageModel) => void;
  onInfo: (ex: ExerciseModel) => void;
  onMessage: (ex: ExerciseModel) => void;
  onSwap: (ex: ExerciseModel) => void;
  /** "Which one are you doing?": the planned exercise or the coach's substitute. */
  onSubstitute: (ex: ExerciseModel) => void;
  /** "Last time": the previous session's sets for this exercise. */
  onLastTime: (ex: ExerciseModel) => void;
  /** The pick-one switch: choose this option (allowed until one of its sets is ticked). */
  onChoose: (blockId: string, logExerciseId: string) => void;
  /** The superset table's ✓ on a line: ticks the round (or unticks it, `done`) for every exercise on it. */
  onTickLine: (entries: LineEntry[], done: boolean) => void;
  /** The superset table's line menu: Add drop set / Delete set for each exercise on the line. */
  onLineMenu: (title: string, entries: LineEntry[]) => void;
};

type Common = {
  page: number;
  units: UnitsLike;
  details: Record<string, ExerciseDetail>;
  handlers: PageHandlers;
  /** The page's heading: VoiceOver moves here when the page comes on screen. */
  headingRef: Ref<HostInstance>;
  /** Mark all (or Mark all rounds); null hides it (everything ticked). */
  onMarkAll: (() => void) | null;
  /** The coach logs this workout: nothing on the page edits it; photos and info still open. */
  readOnly: boolean;
  /** Read only: the set the coach ticked last, outlined. */
  recentSetId: string | null;
  /** + Exercise: one for this session, right after this page; null hides it (read only). */
  onAddExercise: (() => void) | null;
  /** The session is full ("A session holds at most 30 exercises."): + Exercise dims and says why; else null. */
  addExerciseReason: string | null;
  /** The coach's first name ("Note for Luca"), or null. */
  coachName: string | null;
  /** The coach's note on the workout: shown on the first page only. */
  coachNote: string | null;
  /** The coach's note on each exercise of the plan, by log exercise id: shown in the iPad note card. */
  exerciseNotes: Record<string, string>;
  /** Last results loaded: only then may the note card say "Last time: first time". */
  lastLoaded: boolean;
};

/** Mark all sits at the end of the page, away from the Next button. */
function MarkAll({ page, title, onPress }: { page: number; title: string; onPress: (() => void) | null }) {
  const { space } = useTheme();
  if (!onPress) return null;
  return (
    <View style={{ marginTop: space[2] }}>
      <Button variant="secondary" size="logging" testID={`mark-all-${page}`} title={title} onPress={onPress} />
    </View>
  );
}

const keyOf = (page: number, ex: ExerciseModel) => `${page}-${ex.exerciseIndex}`;

/** "Luca: Go a bit heavier on the squats today" on the first page (approved Logger board). */
function CoachNote({ coachName, note }: { coachName: string | null; note: string | null }) {
  const { logText: text, space, radius } = useTheme();
  if (!note) return null;
  return (
    <Text testID="log-coach-note" style={[text('body'), styles.note, { borderRadius: radius.input, padding: space[3] }]}>
      <Text style={styles.bold}>{`${coachName ?? 'Your coach'}: `}</Text>
      {note}
    </Text>
  );
}

/**
 * The coach's substitute: "Machine taken? Switch to X" before choosing; "Instead of Y · Switch" after (approved LT1
 * board). Switching stays possible until a set is ticked.
 */
function SubstituteStrip({ ex, idKey, readOnly, onPress }: { ex: ExerciseModel; idKey: string; readOnly: boolean; onPress: () => void }) {
  const { logText: text, space, radius } = useTheme();
  const sub = ex.substitute;
  const canSwitch = logControls(readOnly).substituteSwitch;
  if (!sub || ((sub.locked || !canSwitch) && sub.doingInsteadOf === null)) return null;
  const box = [text('body'), styles.strip, { borderRadius: radius.input, padding: space[3] }];
  if (sub.doingInsteadOf !== null) {
    return (
      <View testID={`substitute-doing-${idKey}`} style={[styles.doing, box]}>
        <Text style={[text('body'), styles.ink, styles.flex]} accessibilityLabel={`Doing the substitute, instead of the planned ${sub.doingInsteadOf}`}>
          {'Instead of '}
          <Text style={styles.bold}>{sub.doingInsteadOf}</Text>
        </Text>
        {sub.locked || !canSwitch ? null : (
          <Pressable
            testID={`substitute-switch-${idKey}`}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel="Switch exercise"
            style={styles.switch}
          >
            <Text style={[text('sectionHeading'), styles.link]}>Switch</Text>
          </Pressable>
        )}
      </View>
    );
  }
  return (
    <Text testID={`substitute-strip-${idKey}`} onPress={onPress} accessibilityRole="button" style={box}>
      <Text style={styles.bold}>Machine taken?</Text>
      {` Switch to ${sub.otherNames} ›`}
    </Text>
  );
}

/** Auto progression's suggestion and the client's own note for the coach. */
function Notes({ ex, idKey }: { ex: ExerciseModel; idKey: string }) {
  const { logText: text } = useTheme();
  return (
    <>
      {ex.progression ? (
        <Text testID={`progression-${idKey}`} style={text('caption')} accessibilityLabel={`Auto progression: ${ex.progression}`}>
          {ex.progression}
        </Text>
      ) : null}
      {ex.note ? (
        <Text testID={`exercise-note-${idKey}`} style={text('body')}>
          {`Note: ${ex.note}`}
        </Text>
      ) : null}
    </>
  );
}

/** The 64 pt demo thumbnail, the name and "Rest 1:30". Tapping the thumbnail opens the exercise sheet. */
function ExerciseHead({
  ex,
  idKey,
  details,
  headingRef,
  page,
  onInfo,
  lastLine,
}: {
  ex: ExerciseModel;
  idKey: string;
  details: Record<string, ExerciseDetail>;
  headingRef: Ref<HostInstance>;
  page: number;
  onInfo: () => void;
  /** "Last: 140 lb × 8" when the set table has no LAST TIME column (a phone, with each row's ···). */
  lastLine: string | null;
}) {
  const { logText: text, space } = useTheme();
  const layout = useLogLayout();
  return (
    <View style={[styles.rowCentre, { gap: layout.tablet ? space[4] : space[3] }]}>
      <ExerciseDemo name={ex.name} detail={details[ex.exerciseId]} testID={`demo-${idKey}`} size={layout.demo} onPress={onInfo} />
      <View style={[styles.flex, { gap: 2 }]}>
        <Text ref={headingRef} testID={`exercise-name-${page}`} style={[text('screenTitle'), styles.sans, { fontSize: layout.name }]} accessibilityRole="header">
          {ex.name}
        </Text>
        {ex.restLine ? (
          <Text testID={`rest-line-${idKey}`} style={[text('body'), styles.soft]} accessibilityLabel={`${ex.restLine} between sets`}>
            {ex.restLine}
          </Text>
        ) : null}
        {lastLine ? (
          <Text testID={`last-line-${idKey}`} style={[text('caption'), styles.soft]}>
            {lastLine}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Demo, name, tools, then the set table. Shared by a straight exercise and a pick-one group. */
function SingleExercise({
  page,
  ex,
  rows,
  units,
  details,
  handlers,
  headingRef,
  onMarkAll,
  readOnly,
  recentSetId,
  coachName,
  coachNote,
  exerciseNotes,
  lastLoaded,
  between,
  subline,
  drop,
  onAddExercise,
  addExerciseReason,
}: Common & { ex: ExerciseModel; rows: RowModel[]; between?: ReactNode; subline?: ReactNode; drop: DropButton }) {
  const { space } = useTheme();
  const idKey = keyOf(page, ex);
  const can = logControls(readOnly);
  const lastColumn = useShowLastColumn(can.more);
  const layout = useLogLayout();
  // iPad: the coach's notes in a card (luca-batch-1 item 5); the phone keeps the coach's line on top. No last-time
  // line in it any more: the Last time chip and the LAST TIME column already show it (design review, #93).
  const card = layout.tablet
    ? noteCard({ notes: [{ text: coachNote }, { text: exerciseNotes[ex.logExerciseId] ?? null }], last: ex.lastLine, lastLoaded, showLast: false })
    : null;
  const cardView = card ? <NoteCard idKey={idKey} coachName={coachName} notes={card.notes} lastTime={card.lastTime} /> : null;
  const info = (
    <>
      {layout.tablet ? null : <CoachNote coachName={coachName} note={coachNote} />}
      {between}
      <ExerciseHead
        ex={ex}
        idKey={idKey}
        details={details}
        headingRef={headingRef}
        page={page}
        onInfo={() => handlers.onInfo(ex)}
        lastLine={lastColumn ? null : ex.lastLine}
      />
      <ExerciseBadges badges={ex.badges} help={ex.badgeHelp} testID={`badges-${idKey}`} logging />
      <Notes ex={ex} idKey={idKey} />
      <ExerciseTools
        idKey={idKey}
        name={ex.name}
        coachName={coachName}
        hasSubstitute={ex.substitute !== null && !ex.substitute.locked}
        onMessage={can.message ? () => handlers.onMessage(ex) : null}
        onSwap={can.swap ? () => handlers.onSwap(ex) : null}
        onAddExercise={onAddExercise}
        addExerciseReason={addExerciseReason}
        onLastTime={can.history ? () => handlers.onLastTime(ex) : null}
      />
      <SubstituteStrip ex={ex} idKey={idKey} readOnly={readOnly} onPress={() => handlers.onSubstitute(ex)} />
      {layout.split ? cardView : null}
    </>
  );
  const sets = (
    <>
      {subline}
      <SetTable
        rows={rows}
        idKey={idKey}
        units={units}
        page={page}
        readOnly={readOnly}
        recentSetId={recentSetId}
        handlers={handlers.table(ex)}
        onAddSet={!can.addSet ? null : () => handlers.onAddSet(ex)}
        drop={drop}
        onDrop={(afterSetId) => handlers.onDrop(ex, afterSetId)}
        showMore={can.more}
        addTitle={ex.words.add}
        tagHeading={ex.cardio ? '#' : 'SET'}
      />
      <MarkAll page={page} title="Mark all" onPress={can.markAll ? onMarkAll : null} />
      {layout.split ? null : cardView}
    </>
  );
  return <PageColumns layout={layout} gap={space[3]} info={info} sets={sets} />;
}

/**
 * The iPad note card (luca-batch-1 item 5): "NOTE FROM LUCA", the coach's notes, and "Last time: 55 lb × 10". Under
 * Mark all when upright, under the tools in the left column when sideways. While the keypad is up it covers the card,
 * which is fine: the sets stay in view.
 */
function NoteCard({ idKey, coachName, notes, lastTime }: { idKey: string; coachName: string | null; notes: Array<NoteItem & { text: string }>; lastTime: string | null }) {
  const { logText: text, space, radius } = useTheme();
  return (
    <View testID={`note-card-${idKey}`} style={[styles.noteCard, { borderRadius: radius.card, padding: space[4], gap: space[2], marginTop: space[3] }]}>
      {notes.length > 0 ? (
        <>
          <Text style={[text('caption'), styles.overline]}>{`Note from ${coachName ?? 'your coach'}`}</Text>
          {notes.map((n, i) =>
            n.exerciseIndex !== undefined ? (
              // A superset's exercise: its number on its colour and its name, then the note.
              <View key={i} style={[styles.rowStart, { gap: space[2] }]}>
                <ExerciseDot index={n.exerciseIndex} accessible={false} />
                <Text testID={`note-card-text-${idKey}-${i}`} style={[text('body'), styles.flex]}>
                  <Text style={styles.bold}>{`${n.name ?? ''}: `}</Text>
                  {n.text}
                </Text>
              </View>
            ) : (
              <Text key={i} testID={`note-card-text-${idKey}-${i}`} style={text('body')}>
                {n.text}
              </Text>
            ),
          )}
        </>
      ) : null}
      {lastTime ? (
        <Text testID={`note-card-last-${idKey}`} style={[text('caption'), styles.soft, notes.length > 0 && { marginTop: space[1] }]}>
          {lastTime}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The page's parts: one column (phone, upright iPad), or on a sideways iPad the exercise on the left and its sets on
 * the right, each column starting at the top. Both parts are always the same two views, only restyled, so turning the
 * iPad never remounts the set table (a box being typed in keeps its keypad).
 */
function PageColumns({ layout, gap, info, sets }: { layout: LogLayout; gap: number; info: ReactNode; sets: ReactNode }) {
  // Explicit widths, not flex: a flex basis kept from before a rotation left the columns at about 31/69 (review),
  // and the bottom button and Undo bar use the same right width (layout.columns).
  const left = layout.split ? layout.columns.left : '100%';
  const right = layout.split ? layout.columns.right : '100%';
  return (
    <View style={layout.split ? [styles.split, { columnGap: layout.columnGap }] : { gap }}>
      <View testID="page-info-column" style={{ width: left, gap }}>
        {info}
      </View>
      <View testID="page-sets-column" style={{ width: right, gap }}>
        {sets}
      </View>
    </View>
  );
}

export function StraightPage({ model, ...common }: Common & { model: StraightPageModel }) {
  return <SingleExercise {...common} ex={model.exercise} rows={model.rows} drop={model.drop} />;
}

/**
 * A pick-one group: a switch between its options (two side by side; more wrap), and only the chosen option's sets.
 * The first option shows until one is chosen; ticking a set picks it. Switching is allowed until a set is ticked.
 */
export function OptionPage({ model, subline, ...common }: Common & { model: OptionPageModel; subline?: ReactNode }) {
  const { logText: text, space, radius } = useTheme();
  const can = logControls(common.readOnly);
  const switcher = (
    <View style={{ gap: space[2] }}>
      <View style={[styles.rowCentre, { gap: space[2] }]}>
        <Text style={[text('caption'), styles.overline]}>Pick one</Text>
        {model.locked ? (
          <Badge
            testID={`option-locked-${common.page}`}
            label="Locked"
            tone="surface"
            icon={<LockIcon />}
            accessibilityLabel="Locked: the pick can’t change once a set is ticked"
          />
        ) : null}
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Choose one"
        style={[styles.segments, { borderRadius: radius.input + 2, padding: 4, gap: 4 }]}
      >
        {model.choices.map((c, i) => {
          const blocked = !can.tick || (model.locked && !c.chosen);
          return (
            <Pressable
              key={c.logExerciseId}
              testID={`option-${common.page}-${i}`}
              disabled={blocked}
              onPress={() => (c.chosen ? undefined : common.handlers.onChoose(model.blockId, c.logExerciseId))}
              accessibilityRole="radio"
              accessibilityState={{ checked: c.chosen, disabled: blocked }}
              style={({ pressed }) => [
                styles.segment,
                { borderRadius: radius.input - 2, paddingHorizontal: space[2] },
                c.chosen && styles.segmentOn,
                blocked && !c.chosen && styles.segmentOff,
                pressed && { opacity: pressedOpacity },
              ]}
            >
              <Text style={[text('sectionHeading'), styles.segmentText, c.chosen && styles.bold, c.chosen && { color: segmentOnText }]} numberOfLines={2}>
                {c.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {model.locked || !can.tick ? null : (
        <Text testID={`option-line-${common.page}`} style={[text('caption'), styles.soft]}>
          Locks after your first set
        </Text>
      )}
    </View>
  );
  return <SingleExercise {...common} ex={model.exercise} rows={model.rows} between={switcher} subline={subline} drop={model.drop} />;
}

/**
 * A superset, always as stacked rounds (owner decision, 30 Nov: the one "Sets" table was too crowded; it stays behind
 * SUPERSET_TABLE_ENABLED, off, see supersetPagePlan). As before (approved Superset boards SS1–SS5, LG1; logger-changes board): "Superset B" with Collapse all / Expand all,
 * the exercises as slim rows (photo, its number on its colour, Last, Swap), then the round cards. Each exercise
 * keeps its colour and number everywhere (the dot, and a stripe down its rows); no A1 / B1 letters. Every round folds into one line with its numbers; on first open only
 * the current round is open, and finishing a round folds it and opens the next. "+ Add round", then Mark all.
 */
export function SupersetPage({
  model,
  page,
  units,
  details,
  handlers,
  onAddExercise,
  addExerciseReason,
  headingRef,
  onMarkAll,
  readOnly,
  recentSetId,
  coachName,
  coachNote,
  exerciseNotes,
}: Common & { model: SupersetPageModel }) {
  const { logText: text, space, radius, lift } = useTheme();
  const can = logControls(readOnly);
  const [fold, setFold] = useState<FoldState>({});
  // The round finished (or an earlier set unticked): the old current round folds, the new one opens.
  const shownRound = useRef(model.currentRound);
  useEffect(() => {
    const from = shownRound.current;
    shownRound.current = model.currentRound;
    if (from !== model.currentRound) setFold((f) => foldAfterRoundChange(f, from, model.currentRound));
  }, [model.currentRound]);
  const anyOpen = anyRoundOpen(fold, model.rounds);
  // At large text sizes Swap and ··· go under the name, so a name never breaks mid-word.
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale > STACK_ABOVE_SCALE;
  const layout = useLogLayout();
  const columns = tableColumns(model);
  const plan = supersetPagePlan(columns, layout.columns.right, fontScale);
  let order = 0;
  const rowsOf = (round: RoundModel, faded: boolean) =>
    round.entries.map((entry) => {
      const ex = model.exercises[entry.exerciseIndex];
      const idKey = keyOf(page, ex);
      return entry.rows.map((row) => (
        <SetRowLine
          key={row.setId}
          row={row}
          idKey={idKey}
          unitBelow
          exerciseIndex={ex.exerciseIndex}
          surface="card"
          faded={faded}
          showMore={can.more}
          exerciseLabel={ex.name}
          units={units}
          readOnly={readOnly}
          recent={row.setId === recentSetId}
          page={page}
          order={order++}
          handlers={handlers.table(ex)}
        />
      ));
    });
  const rest = (round: RoundModel) =>
    round.restLine ? (
      <Text testID={`round-rest-${page}-${round.round}`} style={[text('caption'), styles.soft, { paddingHorizontal: space[2] }]}>
        {round.restLine}
      </Text>
    ) : null;
  /** The folded line's numbers on ONE line: "① 90 × 8  ② 90 × 12", or "1 of 3 done · next ①" (FoldedSummary). */
  const summaryOf = (round: RoundModel) => <FoldedSummary round={round} />;
  const nameOf = (i: number) => model.exercises[i]?.name ?? '';
  const spoken = (round: RoundModel) =>
    round.progress
      ? `${round.progress.done} of ${round.progress.total} done, next ${nameOf(round.progress.next.exerciseIndex)}`
      : round.parts.map((p) => `${nameOf(p.exerciseIndex)} ${p.text.replace(/\+↓/g, 'drop')}`).join(', ');
  const foldAllButton = (
    <Pressable
      testID={`fold-all-${page}`}
      onPress={() => setFold(foldAll(model.rounds, !anyOpen))}
      accessibilityRole="button"
      accessibilityLabel={anyOpen ? 'Collapse all rounds' : 'Expand all rounds'}
      hitSlop={8}
      style={({ pressed }) => [styles.foldAll, layout.split && styles.foldAllEnd, pressed && { opacity: pressedOpacity }]}
    >
      <Text style={[text('sectionHeading'), styles.link]}>{anyOpen ? 'Collapse all' : 'Expand all'}</Text>
    </Pressable>
  );
  // Sideways on iPad: the heading and the exercises on the left; Collapse all, the rounds, Add round and Mark all on
  // the right.
  // iPad: the coach's notes in the note card (luca-batch-1 item 5): the workout's, then each exercise's with its
  // number and name. No last-time line here (each exercise row has its own "Last").
  const card = layout.tablet
    ? noteCard({
        notes: [{ text: coachNote }, ...model.exercises.map((e) => ({ text: exerciseNotes[e.logExerciseId] ?? null, exerciseIndex: e.exerciseIndex, name: e.name }))],
        last: null,
        lastLoaded: true,
        showLast: false,
      })
    : null;
  const cardView = card ? <NoteCard idKey={`${page}`} coachName={coachName} notes={card.notes} lastTime={null} /> : null;
  const info = (
    <>
      {layout.tablet ? null : <CoachNote coachName={coachName} note={coachNote} />}
      <View style={[styles.titleRow, { columnGap: space[3] }]}>
        <View style={[styles.flex, { gap: 2 }]}>
          <Text ref={headingRef} testID={`superset-heading-${page}`} style={[text('screenTitle'), styles.sans, { fontSize: layout.name }]} accessibilityRole="header">
            {model.heading}
          </Text>
          <Text testID={`superset-intro-${page}`} style={[text('body'), styles.soft]}>
            {model.intro}
          </Text>
        </View>
        {layout.split || plan.kind === 'table' ? null : foldAllButton}
      </View>
      <View>
        {model.exercises.map((ex, i) => {
          const idKey = keyOf(page, ex);
          const help = model.helpAfter[ex.exerciseIndex];
          return (
            <View key={ex.logExerciseId} style={{ paddingVertical: space[2], paddingLeft: space[3], gap: space[1] }}>
              {i > 0 ? <Divider edge="top" /> : null}
              {/* The exercise's colour down the card's left edge, as over its columns in the table. */}
              <View pointerEvents="none" style={[styles.cardBar, { backgroundColor: exerciseColour(ex.exerciseIndex), top: space[2], bottom: space[2] }]} />
              <View testID={`exercise-row-${idKey}`} style={[styles.slimRow, stacked && styles.slimStacked, { gap: space[2] }]}>
                <View style={[styles.rowCentre, stacked ? styles.slimFull : styles.slimMain, { gap: space[3] }]}>
                  <ExerciseDemo
                    name={ex.name}
                    detail={details[ex.exerciseId]}
                    testID={`demo-${idKey}`}
                    label={ex.label}
                    size={layout.slimDemo}
                    onPress={() => handlers.onInfo(ex)}
                  />
                  <ExerciseDot testID={`exercise-tag-${idKey}`} index={ex.exerciseIndex} />
                  <View style={[styles.flex, { gap: 2 }]}>
                    <Text testID={`exercise-name-${idKey}`} style={[text('sectionHeading'), styles.slimName]}>
                      {ex.name}
                    </Text>
                    {ex.lastLine || ex.badges.length > 0 ? (
                      <View style={[styles.rowCentre, styles.wrap, { gap: space[2] }]}>
                        {/* Tapping "Last: …" opens last time's sheet (the card has no ··· menu any more). */}
                        {ex.lastLine ? (
                          <Text
                            testID={`last-line-${idKey}`}
                            onPress={can.history ? () => handlers.onLastTime(ex) : undefined}
                            accessibilityRole={can.history ? 'button' : undefined}
                            accessibilityLabel={can.history ? `${ex.lastLine}. Last time for ${ex.name}` : undefined}
                            style={[text('caption'), styles.soft, can.history && styles.underline]}
                          >
                            {ex.lastLine}
                          </Text>
                        ) : null}
                        {/* The chip only: its one-line explanation shows once on the page, below. */}
                        <ExerciseBadges badges={ex.badges} help={null} testID={`badges-${idKey}`} />
                      </View>
                    ) : null}
                  </View>
                </View>
                {/* Swap only: its sheet also holds Remove exercise (no ··· menu; coach advisor, 30 Nov). */}
                {can.swap ? (
                  <Tool
                    title="Swap"
                    label={ex.substitute !== null && !ex.substitute.locked ? `Substitute available for ${ex.name}` : `Swap ${ex.name}`}
                    testID={`swap-${idKey}`}
                    dotted={ex.substitute !== null && !ex.substitute.locked}
                    onPress={() => handlers.onSwap(ex)}
                  />
                ) : null}
              </View>
              {help ? (
                <Text testID={`badges-help-${page}`} style={[text('caption'), styles.soft]}>
                  {help}
                </Text>
              ) : null}
              <Notes ex={ex} idKey={idKey} />
              <SubstituteStrip ex={ex} idKey={idKey} readOnly={readOnly} onPress={() => handlers.onSubstitute(ex)} />
            </View>
          );
        })}
        {/* Once for the whole superset, under its exercises: it asks "Add to this superset" or "Add after". */}
        {onAddExercise ? (
          <View style={[styles.addRow, { paddingVertical: space[2] }]}>
            <AddExerciseTool idKey={`${page}`} name={model.heading} superset icons={layout.tablet} unavailable={addExerciseReason} onPress={onAddExercise} />
          </View>
        ) : null}
      </View>
      {layout.split ? cardView : null}
    </>
  );
  const actions = can.addSet ? (
    <SetActions
      idKey={`${page}`}
      addTestID={`add-round-${page}`}
      addTitle={plan.kind === 'table' ? '+ Add set' : '+ Add round'}
      onAdd={() => handlers.onAddRound(model)}
      drop={model.drop.kind === 'ready' ? { kind: 'ready', afterSetId: '', hint: model.drop.hint } : model.drop}
      onDrop={() => handlers.onSupersetDrop(model)}
    />
  ) : null;
  if (plan.kind === 'table') {
    const sets = (
      <>
        <SupersetSetsTable
          page={page}
          exercises={model.exercises}
          headings={columns.map((c) => c.headings)}
          widths={plan.widths}
          lines={supersetTableLines(model)}
          units={units}
          readOnly={readOnly}
          recentSetId={recentSetId}
          handlers={handlers}
        />
        {actions}
        <MarkAll page={page} title="Mark all" onPress={can.markAll ? onMarkAll : null} />
        {layout.split ? null : cardView}
      </>
    );
    return <PageColumns layout={layout} gap={space[3]} info={info} sets={sets} />;
  }
  const rounds = (
    <>
      {layout.split ? foldAllButton : null}
      {model.rounds.map((round) => {
        const open = isRoundOpen(fold, round);
        const done = round.kind === 'done';
        const current = round.kind === 'current';
        const future = round.kind === 'future';
        const card = open || current;
        return (
          <View
            key={round.round}
            style={[card ? [styles.card, { padding: 2 }, lift()] : styles.foldBox, { borderRadius: radius.card, gap: space[1] }]}
          >
            <Pressable
              testID={`round-${page}-${round.round}`}
              onPress={() => setFold((f) => toggleRound(f, round))}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={`${open ? round.heading : round.title}${current ? ', current round' : ''}${done ? ', done' : ''}${
                open ? '' : `: ${spoken(round)}`
              }. ${open ? 'Hide' : 'Show'} its sets.`}
              style={({ pressed }) => [styles.foldLine, { paddingHorizontal: space[3], gap: space[2.5] }, pressed && { opacity: pressedOpacity }]}
            >
              <View style={[styles.dot, done ? styles.dotDone : styles.dotOpen]}>{done ? <Text style={styles.dotMark}>✓</Text> : null}</View>
              <Text testID={`round-heading-${page}-${round.round}`} style={[text('sectionHeading'), future && !open && styles.soft]}>
                {open ? round.heading : round.title}
              </Text>
              {open ? <View style={styles.flex} /> : summaryOf(round)}
              <ChevronIcon direction={open ? 'up' : 'down'} size={18} />
            </Pressable>
            {open ? (
              <View style={{ gap: space[1] }}>
                {rowsOf(round, future)}
                {rest(round)}
              </View>
            ) : null}
          </View>
        );
      })}
      {actions}
      <MarkAll page={page} title="Mark all" onPress={can.markAll ? onMarkAll : null} />
      {layout.split ? null : cardView}
    </>
  );
  return <PageColumns layout={layout} gap={space[3]} info={info} sets={rounds} />;
}

/**
 * A folded round's numbers, on one line that never wraps (owner, 30 Nov; the approved stacked-v3 mock-up), at the
 * biggest size that fits (summaryFit: 20 pt dots, 15 pt bold values; any count steps down to 90%, 85%, 80%,
 * then compact 75% and 70% with "220×10" and "+3↓"; else the first parts, "…" and the drops count, which never
 * goes). Drops show as one count at the end ("· +2 drops"), never as a list. The label and chevron beside it keep their
 * room. The round's button reads every part, drops included, to VoiceOver, so this is hidden from it.
 */
function FoldedSummary({ round }: { round: RoundModel }) {
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const line = [styles.rowCentre, styles.flex, styles.oneLine];
  const hidden = { importantForAccessibility: 'no-hide-descendants' as const, accessibilityElementsHidden: true };
  const valueStyle = (s: SummarySizes) => [styles.summaryValue, { fontSize: s.value, lineHeight: Math.round(s.value * 1.25) }];
  if (round.progress) {
    const p = round.progress;
    const s = summarySizes(1, fontScale);
    return (
      <View style={[line, { gap: s.dotGap }]} {...hidden}>
        <Text allowFontScaling={false} numberOfLines={1} style={[valueStyle(s), styles.shrink]}>{`${p.done} of ${p.total} done · next`}</Text>
        <ExerciseDot index={p.next.exerciseIndex} sized={s} accessible={false} />
        {p.next.tag ? (
          <Text allowFontScaling={false} numberOfLines={1} style={valueStyle(s)}>
            {p.next.tag}
          </Text>
        ) : null}
      </View>
    );
  }
  const drops = round.parts.reduce((n, part) => n + part.drops, 0);
  const { sizes: s, texts, shown, suffix, ellipsis } = summaryFit(
    round.parts.map((part) => part.main),
    width,
    fontScale,
    drops,
  );
  const parts = round.parts.slice(0, shown);
  return (
    <View style={[line, { columnGap: s.partGap }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...hidden}>
      {parts.map((part, i) => (
        <View key={part.exerciseIndex} style={[styles.rowCentre, { gap: s.dotGap }, i === parts.length - 1 && styles.shrink]}>
          <ExerciseDot index={part.exerciseIndex} sized={s} accessible={false} />
          <Text allowFontScaling={false} numberOfLines={1} style={[valueStyle(s), styles.shrink]}>
            {texts[i]}
          </Text>
        </View>
      ))}
      {ellipsis ? (
        <Text allowFontScaling={false} style={valueStyle(s)}>
          …
        </Text>
      ) : null}
      {/* The drops count always shows (its room is kept first); values are cut before it. */}
      {suffix ? (
        <Text allowFontScaling={false} numberOfLines={1} style={valueStyle(s)}>
          {suffix}
        </Text>
      ) : null}
    </View>
  );
}

/** Above this text size a superset's exercise row puts Swap and ··· on a line of their own. */
const STACK_ABOVE_SCALE = 1.3;

const DOT = 26;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontFamily: fontFamilyFor('sans', 800) },
  rowCentre: { flexDirection: 'row', alignItems: 'center' },
  rowStart: { flexDirection: 'row', alignItems: 'flex-start' },
  // The logger stays in Bricolage (PO, 2026-11-23): no serif here, even for the exercise name.
  sans: { fontFamily: fontFamilyFor('sans', 800), letterSpacing: -0.3 },
  split: { flexDirection: 'row', alignItems: 'flex-start' },
  noteCard: { backgroundColor: palette.surface },
  soft: { color: palette.text2 },
  underline: { textDecorationLine: 'underline' },
  note: { backgroundColor: palette.infoBg, color: palette.text, overflow: 'hidden' },
  overline: { color: palette.text2, fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 0.4 },
  strip: { backgroundColor: palette.tape, color: palette.ink, overflow: 'hidden' },
  doing: { flexDirection: 'row', alignItems: 'center' },
  ink: { color: palette.ink },
  onInk: { color: white, fontSize: 14 },
  link: { color: palette.ink, textDecorationLine: 'underline' },
  switch: { minWidth: tapTarget.min, minHeight: tapTarget.min, alignItems: 'flex-end', justifyContent: 'center' },
  segments: { flexDirection: 'row', flexWrap: 'wrap', borderWidth: borderWidth.secondaryButton, borderColor: palette.borderStrong },
  segment: { flexGrow: 1, flexBasis: '45%', minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: segmentOnFill },
  segmentOff: { opacity: 0.4 },
  segmentText: { color: palette.ink, textAlign: 'center', fontSize: 15 },
  wrap: { flexWrap: 'wrap' },
  // One line that clips rather than wraps; it gives way before the label and chevron do.
  oneLine: { flexWrap: 'nowrap', overflow: 'hidden', minWidth: 0, flexShrink: 1 },
  shrink: { flexShrink: 1, minWidth: 0 },
  // The folded line's values: bold, in the secondary colour (the mock-up); Bricolage has no 600, so 700.
  summaryValue: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  slimRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end' },
  slimName: { fontSize: 16 },
  slimStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  slimFull: { alignSelf: 'stretch' },
  slimMain: { flexGrow: 1, flexShrink: 1, flexBasis: 200 },
  card: { backgroundColor: palette.card },
  cardBar: { position: 'absolute', left: 0, width: 4, borderRadius: 2 },
  addRow: { flexDirection: 'row' },
  foldAll: { minHeight: tapTarget.min, justifyContent: 'center' },
  foldAllEnd: { alignSelf: 'flex-end' },
  foldBox: { backgroundColor: palette.surface, overflow: 'hidden' },
  foldLine: { flexDirection: 'row', alignItems: 'center', minHeight: tapTarget.logging },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, alignItems: 'center', justifyContent: 'center' },
  dotDone: { backgroundColor: palette.text },
  dotOpen: { borderWidth: borderWidth.card, borderColor: palette.borderStrong },
  dotMark: { color: white, fontFamily: fontFamilyFor('sans', 800), fontSize: 14 },
});
