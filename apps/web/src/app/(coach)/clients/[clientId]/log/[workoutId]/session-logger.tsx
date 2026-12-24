'use client';

import { useRouter } from 'next/navigation';
import { useAfterAction, usePageRefresh } from '@/lib/page-refresh';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  activeSwap,
  addDropSet,
  ADD_EXERCISE_LIMIT,
  addExerciseLine,
  addedLabel,
  blockRoundCount,
  canAddLogExercise,
  canRemoveLogSet,
  canStartSessionOn,
  completeAllOpenSets,
  completeAllSets,
  markedSets,
  undoMarked,
  completeSetWith,
  completedSetCount,
  discardLog,
  dropButtonState,
  dropHint,
  dropPlan,
  errorMessage,
  finishLog,
  formatLastResult,
  formatSideWeight,
  isBlockDone,
  isChoiceLocked,
  liveExercises,
  needsPick,
  logSetCount,
  loggedWeightEach,
  showsWeightPerSide,
  weightUnitLabel,
  setProgressText,
  type SetRange,
  pickChoice,
  rebaseEdits,
  planSummary,
  removeLogExercise,
  removeLogSets,
  restoreFits,
  restoreLogSets,
  MAX_LOG_SETS,
  setRemoval,
  swapLogExercise,
  prefillLastTime,
  heldHintForLogExercise,
  progressionHint,
  resolveSetValues,
  setLogNotes,
  startLogFromWorkout,
  suggestionForLogExercise,
  stepName,
  targetFieldsFor,
  isCardio,
  rowWords,
  toTrackingType,
  uncompleteSet,
  untickedSets,
  updateActual,
  withSuggestion,
  type ErrorCode,
  type IsoDate,
  type LogBlockDoc,
  type LogEdit,
  type ExercisePick,
  type LogExerciseDoc,
  type LogSetDoc,
  type ProgressionHistory,
  type MarkedSet,
  type RemovedSets,
  type WorkoutDoc,
  type WorkoutLogDoc,
  type UnitsLike,
  weightUnitOf,
  type ClientFlag,
} from '@caltracker/shared';
import { addExerciseTap, addSetTap, switchTap } from '@/lib/log-taps';
import { Button, Card, ErrorText, PhoneActionBar } from '@/components/ui';
import { MoreMenu } from '@/components/more-menu';
import { cx } from '@/components/ui/cx';
import { failureMessage, isStaleDeployError } from '@/lib/action-errors';
import { reloadAfterDeploy } from '@/lib/page-draft';
import { laterDayNotice, type LastTimes } from '@/lib/coach-session';
import { backOrReplace } from '@/lib/history-back';
import { useBrowserToday } from '@/lib/local-today';
import { openTabIds, tabId } from '@/lib/tab-id';
import {
  clearSessionDrafts,
  draftKey,
  mergeDrafts,
  ownSaveLanded,
  readAllDrafts,
  removeDraftIfUnchanged,
  removeDraftKey,
  usableDrafts,
  writeDraft,
} from '@/lib/session-draft';
import { handBackSession, loadSession, saveSession } from './actions';
import { HandBackRequest } from './hand-back-request';
import { DiscardSheet, RemoveExerciseSheet, UntickedSheet } from './finish-sheets';
import { useWeightEach } from '@/components/weight-each';
import { swipeBlockedBy, swipeDirection, swipePath, type TouchPoint } from '@/lib/swipe';
import { ExercisesMenu, pageName } from './exercises-menu';
import { AddExercisePicker, SwapPicker } from './swap-picker';
import { dropSuperseded, noteRevision, useExerciseNote } from './exercise-note';
import { actualOf, AddExerciseButton, ExerciseName, FIELDS, fieldHeaders, NumberCell, patchOf, prefillOf, setLabel, SubstituteCard, toText, type Edit, type Field } from './log-parts';
import { DropControls, SetUndoToast, SwipeDelete, UndoAnnouncer, useCoarsePointer, useFocusNewDrop, useSwipeRow } from './set-actions';
import { SupersetGrid } from './superset-grid';
import { FlagReminder } from './flag-reminder';
import styles from './session.module.css';

type SaveState =
  | { kind: 'idle' | 'saving' | 'saved' }
  | { kind: 'error'; message: string }
  /** `safe: false` when the message names the client. */
  | { kind: 'final'; code: ErrorCode; message: string; safe: boolean };
type Op = LogEdit;

const SAVE_DELAY_MS = 400;
const RETRY_MS = 3000;
const PARTIAL_NOTICE =
  'Some changes kept on this device could not be added back, because the session changed somewhere else meanwhile (the newer values stay, and sets added or removed here are left out). Check the sets below.';
/** focusAfter's mark for the Undo toast's button. */
const UNDO_FOCUS = '\u0000undo';
const nowIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

/** Mark all ticked these sets: what each was and now is, with the words for the Undo bar. */
export type OnMarked = (marked: MarkedSet[], text: string) => void;
/** Sets were deleted: the Undo toast's words, and the row whose ··· gets focus (null: the toast's Undo). */
export type OnDeleted = (removed: RemovedSets[], text: string, focusRowId: string | null) => void;

/** "140 lb × 6": a set's numbers as the boxes show them (typed, else pre-filled), for the Undo toast. */
function setNumbers(s: LogSetDoc, prefill: ReturnType<typeof resolveSetValues>, fields: readonly Field[], header: Record<Field, string>, units: UnitsLike): string {
  return fields
    .flatMap((f) => {
      const t = toText(f, actualOf(s, f) ?? prefillOf(prefill, f), units);
      if (!t) return [];
      if (f === 'reps') return [t];
      if (f === 'time') return [t];
      return [`${t} ${header[f].toLowerCase().split(' ')[0]}`];
    })
    .join(' × ');
}

/**
 * One exercise's table: SET | LB/KG | REPS | ✓ | ···, editable at any time, including after a tick. Every row has a ···
 * menu (Add drop set after this, Delete set) and on a touch screen swipes left to Delete. Under it "↓ Drop set" and
 * "+ Add set", with the line saying where the drop goes (approved logger board, 2026-11-28).
 */
function ExerciseTable({
  exercise,
  units,
  lastTime,
  progression,
  clientFirstName,
  edit,
  onSwap,
  onDeleted,
  nameHidden = false,
}: {
  clientFirstName: string;
  nameHidden?: boolean;
  /** Opens Swap for this exercise. */
  onSwap: () => void;
  exercise: LogExerciseDoc;
  units: UnitsLike;
  lastTime: LastTimes[string];
  progression: ProgressionHistory;
  edit: Edit;
  /** Sets were deleted: show the Undo toast. */
  onDeleted: OnDeleted;
}) {
  const fields = FIELDS[toTrackingType(exercise.trackingType)];
  // Weight per side: "LB / SIDE", and every weight below reads "/ side" (the per-side number, never a total).
  const perSide = showsWeightPerSide(exercise);
  // A dumbbell or kettlebell exercise reads "LB EACH" / "8 lb each" instead (board WB4), as does an old one-bell log
  // saved per side (shared loggedWeightEach), like the phone.
  const each = loggedWeightEach(useWeightEach(exercise.exerciseId), exercise);
  const header = fieldHeaders(exercise.trackingType, units, weightUnitLabel(units, perSide, each).toUpperCase(), exercise.perSide);
  // A cardio exercise is a session: "+ Add interval", no drop sets (rowWords).
  const cardio = isCardio(exercise.trackingType);
  // No "Coach: …" line on an exercise the coach never planned (added for this session, or a session with no plan).
  const plan = exercise.plannedWorkoutExerciseId === null ? null : planSummary({ ...exercise, weightEach: each }, units);
  const last = formatLastResult(lastTime ?? [], exercise.trackingType, units, { weightPerSide: perSide, weightEach: each, perSide: exercise.perSide });
  // Auto progression: the suggested weight becomes the pre-fill (a weight the coach typed in the plan wins).
  const suggestion = suggestionForLogExercise(exercise, progression, weightUnitOf(units));
  const prefillLast = withSuggestion(lastTime ?? [], suggestion, weightUnitOf(units));
  const held = heldHintForLogExercise(exercise, progression, weightUnitOf(units), clientFirstName);
  const name = exercise.exerciseName;
  const note = useExerciseNote(exercise, edit);
  const coarse = useCoarsePointer();
  const { root, focusNext } = useFocusNewDrop<HTMLElement>(exercise.sets);
  const drop = dropButtonState(exercise, weightUnitOf(units), prefillLast);
  const hintId = useId();

  const addDrop = (setId: string) => {
    const dropId = uuid();
    focusNext(dropId);
    edit((l) => addDropSet(l, exercise.id, setId, dropId, weightUnitOf(units), prefillLast, nowIso()));
  };
  const deleteSet = (s: LogSetDoc, i: number) => {
    const removal = setRemoval(exercise, s.id);
    if (!removal) return;
    const prefill = resolveSetValues(exercise, s.id, prefillLast);
    const label = s.setType === 'drop' ? 'Drop set' : `Set ${setLabel(exercise.sets, i)}`;
    const numbers = setNumbers(s, prefill, fields, header, units);
    const drops = removal.sets.length - 1;
    const what = drops > 0 ? `${label} and its ${drops === 1 ? 'drop set' : `${drops} drop sets`} deleted` : `${label} deleted`;
    // Focus goes to the next row's ··· (else the row before), never lost to the page.
    const end = removal.index + removal.sets.length;
    const next = exercise.sets[end]?.id ?? exercise.sets[removal.index - 1]?.id ?? null;
    edit((l) => removeLogSets(l, [removal], nowIso()));
    onDeleted([removal], numbers ? `${what} · ${numbers}` : what, next);
  };

  return (
    <section ref={root} className={styles.exercise} aria-label={exercise.exerciseName}>
      <header className={styles.exerciseHead}>
        {nameHidden ? (
          <h3 className={styles.srOnly}>{name}</h3>
        ) : (
          <ExerciseName exercise={exercise} edit={edit} onSwap={onSwap}>
            <h3 className={styles.exerciseName}>{name}</h3>
          </ExerciseName>
        )}
        {plan ? <p className={styles.caption}>Coach: {plan}</p> : null}
        {/* Swapped in during this session: its history isn't loaded yet, so no "first time" line until the page reloads. */}
        {last || !activeSwap(exercise) ? <p className={styles.caption}>{last ?? 'Last time: first time'}</p> : null}
        {suggestion ? (
          <p className={styles.caption} data-testid="progression-suggestion">
            Suggested: {formatSideWeight(suggestion.weightKg, units, perSide, each)} · {progressionHint(suggestion, weightUnitOf(units))} (Auto progression)
          </p>
        ) : null}
        {held ? (
          <p className={styles.caption} data-testid="progression-held">
            {held}
          </p>
        ) : null}
      </header>
      <SubstituteCard exercise={exercise} units={units} edit={edit} />
      <p className={styles.caption}>The numbers are pre-filled; ✓ saves them as they are.</p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{cardio ? '#' : 'SET'}</th>
              {fields.map((f) => (
                <th key={f} scope="col">
                  {header[f]}
                </th>
              ))}
              <th scope="col" className={styles.tickCol}>
                <span aria-hidden="true">✓</span>
                <span className={styles.srOnly}>Done</span>
              </th>
              <th scope="col" className={styles.moreCol}>
                <span className={styles.srOnly}>More</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {exercise.sets.map((s, i) => (
              <SetRow
                key={s.id}
                exercise={exercise}
                set={s}
                index={i}
                fields={fields}
                header={header}
                units={units}
                prefillLast={prefillLast}
                coarse={coarse}
                edit={edit}
                onAddDrop={() => addDrop(s.id)}
                onDelete={() => deleteSet(s, i)}
              />
            ))}
          </tbody>
        </table>
      </div>
      <DropControls
        hintId={hintId}
        hint={cardio ? '' : dropHint(drop)}
        canDrop={drop.kind === 'ready'}
        onDrop={() => drop.kind === 'ready' && addDrop(drop.setId)}
        addLabel={rowWords(exercise.trackingType).add}
        onAdd={() => edit(addSetTap(exercise, uuid, nowIso()))}
        noDrop={cardio}
      />
      <label className={styles.noteLabel}>
        <span>Note on {exercise.exerciseName}</span>
        <textarea
          className={styles.note}
          rows={2}
          maxLength={500}
          value={note.value}
          onFocus={note.onFocus}
          onChange={(e) => note.onChange(e.target.value)}
          onBlur={note.onBlur}
        />
      </label>
    </section>
  );
}

/** Why a set can't be deleted: an exercise keeps at least one. */
const LAST_SET_REASON = 'An exercise keeps at least 1 set.';

/** One row of an exercise's table: its boxes, ✓, ··· and (touch) the swipe to Delete. */
function SetRow({
  exercise,
  set: s,
  index: i,
  fields,
  header,
  units,
  prefillLast,
  coarse,
  edit,
  onAddDrop,
  onDelete,
}: {
  exercise: LogExerciseDoc;
  set: LogSetDoc;
  index: number;
  fields: readonly Field[];
  header: Record<Field, string>;
  units: UnitsLike;
  prefillLast: ReturnType<typeof withSuggestion>;
  coarse: boolean;
  edit: Edit;
  onAddDrop: () => void;
  onDelete: () => void;
}) {
  const prefill = resolveSetValues(exercise, s.id, prefillLast);
  const done = s.completedAt !== null;
  const setName = `${exercise.exerciseName} ${stepName(exercise, i)}`;
  const deletable = canRemoveLogSet(exercise, s.id);
  const canDrop = s.setType !== 'warmup' && dropPlan(exercise, s.id, weightUnitOf(units), prefillLast) !== null;
  const swipe = useSwipeRow(coarse, deletable);
  const isDrop = s.setType === 'drop';
  return (
    <tr data-row-id={s.id} className={cx(done && styles.doneRow, swipe.spring && styles.springRow)} data-swiped={swipe.open ? '' : undefined} {...swipe.bind}>
      <th scope="row">{setLabel(exercise.sets, i)}</th>
      {fields.map((f) => (
        <td key={f}>
          <NumberCell
            label={`${header[f]}, ${setName}`}
            focusKey={`${s.id}:${f === 'reps' ? 'reps' : f}`}
            field={f}
            value={actualOf(s, f)}
            prefill={prefillOf(prefill, f)}
            units={units}
            onCommit={(v) => edit((l) => updateActual(l, s.id, patchOf(f, v)))}
          />
        </td>
      ))}
      <td className={styles.tickCol}>
        <button
          type="button"
          className={cx(styles.tick, done && styles.tickDone)}
          aria-pressed={done}
          aria-label={`Done: ${setName}`}
          onClick={() => {
            // Tick or untick is decided now, from what the coach sees: if this edit is re-applied on a newer
            // copy (rebaseEdits), a set the client ticked meanwhile stays ticked instead of being toggled off.
            const at = nowIso();
            edit((l) => {
              const ex = l.blocks.flatMap((b) => b.exercises).find((e) => e.id === exercise.id);
              if (!ex || !ex.sets.some((x) => x.id === s.id)) return l;
              return done ? uncompleteSet(l, s.id, at) : completeSetWith(l, s.id, resolveSetValues(ex, s.id, prefillLast), at);
            });
          }}
        >
          ✓
        </button>
      </td>
      <td className={styles.moreCol}>
        <MoreMenu
          label={`More for ${setName}`}
          sheetOnPhone
          items={[
            ...(s.setType === 'warmup' || isCardio(exercise.trackingType) ? [] : [{ label: '↓ Add drop set after this', onSelect: onAddDrop, unavailable: !canDrop, ...(canDrop ? {} : { hint: dropRowReason(exercise) }) }]),
            { label: isDrop ? 'Delete drop set' : 'Delete set', danger: true, onSelect: onDelete, unavailable: !deletable, ...(deletable ? {} : { hint: LAST_SET_REASON }) },
          ]}
        />
        {swipe.open ? (
          <SwipeDelete
            label={isDrop ? 'Delete drop set' : 'Delete set'}
            detail={setName}
            onDelete={() => {
              swipe.close();
              onDelete();
            }}
          />
        ) : null}
      </td>
    </tr>
  );
}

/** Why "Add drop set after this" can't be used on a row. */
function dropRowReason(ex: LogExerciseDoc): string {
  return dropHint({ kind: 'blocked', reason: targetFieldsFor(ex.trackingType).includes('weight') ? 'too_light' : 'not_weighted' });
}

/**
 * One page: a straight exercise, a superset (rounds) or a pick-one group. + Exercise sits after Swap on a single
 * exercise's title (in the page head on a superset or pick-one page): it adds one right after this page.
 */
function BlockPage({
  log,
  block,
  units,
  lastTimes,
  progression,
  clientFirstName,
  edit,
  workspaceId,
  onDeleted,
  onMarked,
  onAddExercise,
  onRemoveExercise,
}: {
  onDeleted: OnDeleted;
  onMarked: OnMarked;
  /** The whole session: whether an exercise counts as added (a planned session) and the picker's "after …" line. */
  log: WorkoutLogDoc;
  /** A library exercise for this session only, right after this page. */
  onAddExercise: (pick: ExercisePick) => void;
  /** ··· → Remove exercise on an added exercise. */
  onRemoveExercise: (exercise: LogExerciseDoc) => void;
  block: LogBlockDoc;
  units: UnitsLike;
  lastTimes: LastTimes;
  progression: ProgressionHistory;
  clientFirstName: string;
  edit: (fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => void;
  workspaceId: string;
}) {
  const superset = block.kind === 'superset';
  // One exercise on its own page: the page title names it, with Swap beside it.
  const single = block.kind === 'straight' && block.exercises.length === 1 ? block.exercises[0]! : null;
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const swapping = swapFor ? liveExercises(block).find(({ exercise }) => exercise.id === swapFor)?.exercise : undefined;
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<LogExerciseDoc | null>(null);
  const added = single ? addedLabel(log, single) : null;
  const addReason = canAddLogExercise(log) ? null : ADD_EXERCISE_LIMIT;
  const rounds = blockRoundCount(block);
  /** Last time with Auto progression's suggestion applied, for Mark all. */
  const prefillOfExercise = (l: WorkoutLogDoc, blockId: string, exerciseId: string) => {
    const ex = l.blocks.find((b) => b.id === blockId)?.exercises.find((e) => e.exerciseId === exerciseId);
    const last = lastTimes[exerciseId] ?? [];
    return ex ? prefillLastTime(ex, last, progression, weightUnitOf(units)) : last;
  };
  return (
    <div className={styles.pageBody}>
      <div className={styles.pageHead}>
        {single ? (
          <ExerciseName
            exercise={single}
            edit={edit}
            onSwap={() => setSwapFor(single.id)}
            added={added}
            onAddExercise={() => setAdding(true)}
            addExerciseReason={addReason}
            onRemove={added ? () => setRemoving(single) : undefined}
          >
            <h2 className={styles.pageTitle}>{single.exerciseName}</h2>
          </ExerciseName>
        ) : (
          <div className={styles.nameRow}>
            <h2 className={styles.pageTitle}>
              {superset ? `Superset · ${rounds} ${rounds === 1 ? 'round' : 'rounds'}` : block.kind === 'choice' ? 'Pick one' : pageName(block)}
            </h2>
            {/* Once for the whole page: the new exercise goes after the superset, never inside it. */}
            <AddExerciseButton after={pageName(block)} unavailable={addReason} onClick={() => setAdding(true)} />
          </div>
        )}
        {needsPick(block) ? null : (
          <Button variant="secondary" className={styles.big} onClick={() => {
            // Undo needs what each set was: taken from the log this edit is applied to.
            let marked: MarkedSet[] = [];
            edit((l) => {
              const next = completeAllSets(l, block.id, (id) => prefillOfExercise(l, block.id, id), nowIso());
              marked = markedSets(l, next);
              return next;
            });
            if (marked.length > 0) onMarked(marked, marked.length === 1 ? 'Marked 1 set done' : `Marked ${marked.length} sets done`);
          }}>
            Mark all
          </Button>
        )}
      </div>
      {block.kind === 'choice' ? (
        needsPick(block) ? (
          <div className={styles.options}>
            {block.exercises.map((e) => (
              <Button key={e.id} variant="secondary" className={styles.big} onClick={() => edit((l) => pickChoice(l, block.id, e.id, nowIso()))}>
                Do {e.exerciseName}
              </Button>
            ))}
          </div>
        ) : isChoiceLocked(block) ? null : (
          <button type="button" className={styles.textButton} onClick={() => edit((l) => pickChoice(l, block.id, null, nowIso()))}>
            Change pick
          </button>
        )
      ) : null}
      {superset ? (
        <SupersetGrid
          block={block}
          units={units}
          lastTimes={lastTimes}
          progression={progression}
          clientFirstName={clientFirstName}
          edit={edit}
          onSwap={setSwapFor}
          onDeleted={onDeleted}
        />
      ) : (
        liveExercises(block).map(({ exercise }) => (
          <ExerciseTable
            key={exercise.id}
            exercise={exercise}
            units={units}
            lastTime={lastTimes[exercise.exerciseId] ?? []}
            progression={progression}
            clientFirstName={clientFirstName}
            edit={edit}
            onSwap={() => setSwapFor(exercise.id)}
            onDeleted={onDeleted}
            // One exercise on its own page: the page title already names it.
            nameHidden={single !== null}
          />
        ))
      )}
      {swapping ? (
        <SwapPicker
          exercise={swapping}
          workspaceId={workspaceId}
          units={units}
          onSubstitute={(substituteId) => edit(switchTap(swapping.id, substituteId, uuid, nowIso()))}
          onSwap={(pick) => edit((l) => swapLogExercise(l, swapping.id, pick, nowIso()))}
          onClose={() => setSwapFor(null)}
        />
      ) : null}
      {addReason ? (
        <p className={styles.caption} aria-hidden="true" data-testid="add-exercise-limit">
          {addReason}
        </p>
      ) : null}
      {adding ? (
        <AddExercisePicker
          historyId={`add-after-${block.id}`}
          subtitle={addExerciseLine(log, block.id)}
          workspaceId={workspaceId}
          onPick={onAddExercise}
          onClose={() => setAdding(false)}
        />
      ) : null}
      {removing ? (
        <RemoveExerciseSheet
          name={removing.exerciseName}
          ticked={removing.sets.filter((x) => x.completedAt !== null).length}
          onRemove={() => {
            const ex = removing;
            setRemoving(null);
            onRemoveExercise(ex);
          }}
          onKeep={() => setRemoving(null)}
        />
      ) : null}
    </div>
  );
}

/**
 * The coach's session: the same structure the client sees on the phone (sections, then each exercise, superset or
 * pick-one group as a page), with every edit made by the shared log operations and saved through
 * coach_save_workout_log. On a wide screen (iPad landscape, laptop) the pages list sits on the left and the current
 * page on the right; on a narrow one they stack.
 */
export function SessionLogger({
  client,
  workout,
  initialLog,
  coachId,
  scheduledOn,
  units,
  lastTimes,
  progression,
  workspaceId,
  onProgress,
  flags = [],
}: {
  /** The client's open flags: a coach-only reminder on the exercises that work the same area. */
  flags?: readonly ClientFlag[];
  client: { id: string; firstName: string; name: string };
  /** The coach's workspace: Swap searches its exercises. */
  workspaceId: string;
  workout: WorkoutDoc;
  initialLog: WorkoutLogDoc | null;
  /** The signed-in coach: this device's kept copies of the session are theirs only. */
  coachId: string;
  /** The workout's calendar day: a later day's can't be started (the page and the database refuse it too). */
  scheduledOn: IsoDate | null;
  units: UnitsLike;
  lastTimes: LastTimes;
  /** Auto progression history (empty when the program has it off). */
  progression: ProgressionHistory;
  /** Told the sets done and in all whenever they change (the Training now tab shows them). */
  /** Sets ticked and the total (a range while a pick-one group is still to choose: the shared rule). */
  onProgress?: ((done: number, total: SetRange) => void) | undefined;
}) {
  const router = useRouter();
  const refresh = usePageRefresh();
  const afterAction = useAfterAction();
  const [log, setLog] = useState<WorkoutLogDoc | null>(initialLog);
  const [page, setPage] = useState(() => {
    const open = initialLog?.blocks.findIndex((b) => !isBlockDone(b)) ?? 0;
    return open < 0 ? 0 : open;
  });
  const currentRef = useRef<HTMLDivElement>(null);
  const scrollToHeading = useRef(false);
  const focusHeading = useRef(false);
  useEffect(() => {
    if (!scrollToHeading.current) return;
    scrollToHeading.current = false;
    const heading = currentRef.current?.querySelector('h2');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    heading?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    // After + Exercise or Remove exercise: focus goes to the new page's heading (the button that opened the
    // picker is gone), after any dialog has handed focus back.
    if (!focusHeading.current || !heading) return;
    focusHeading.current = false;
    heading.tabIndex = -1;
    const t = setTimeout(() => heading.focus({ preventScroll: true }), 0);
    return () => clearTimeout(t);
  }, [page]);
  // Swipe left / right on the current exercise for Next / Previous (#44, touch only, as on the iPad). Passive listeners:
  // the page still scrolls up and down; a mostly vertical move, a text box, a set row's own swipe (delete) or a
  // sideways-scrolling grid is left alone (swipeDirection, swipeBlockedBy).
  const swipeTurn = useRef<(dir: 'next' | 'prev') => void>(() => {});
  useEffect(() => {
    const area = currentRef.current;
    if (!area) return;
    let start: TouchPoint | null = null;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start = e.touches.length === 1 && t && !swipeBlockedBy(swipePath(e.target, area)) ? { x: t.clientX, y: t.clientY, t: e.timeStamp } : null;
    };
    const onEnd = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      const from = start;
      start = null;
      if (!from || !t || area.querySelector('fieldset:disabled')) return;
      const dir = swipeDirection(from, { x: t.clientX, y: t.clientY, t: e.timeStamp });
      if (dir) swipeTurn.current(dir);
    };
    const onCancel = () => {
      start = null;
    };
    area.addEventListener('touchstart', onStart, { passive: true });
    area.addEventListener('touchend', onEnd, { passive: true });
    area.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      area.removeEventListener('touchstart', onStart);
      area.removeEventListener('touchend', onEnd);
      area.removeEventListener('touchcancel', onCancel);
    };
  });
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const [notice, setNotice] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  /** Finish's "N sets aren't ticked" sheet, or Cancel session's "Discard this session?". */
  const [sheet, setSheet] = useState<'unticked' | 'discard' | null>(null);
  const [notes, setNotesState] = useState(initialLog?.notes ?? '');
  // What the session note box shows, for the save loop (state would be stale in its closure).
  const notesRef = useRef(initialLog?.notes ?? '');
  const setNotes = (v: string) => {
    notesRef.current = v;
    setNotesState(v);
  };
  // Bumped when the server's copy replaces this page's, so the exercise note boxes start again from it.
  const [reloads, setReloads] = useState(0);
  const today = useBrowserToday();
  const [handingBack, setHandingBack] = useState(false);
  // Set before the last save of a hand back, so nothing typed meanwhile is lost or sent after the hand back.
  const handingBackRef = useRef(false);
  // Sets already ticked when this page opened: after a take over, some were logged on the client's phone.
  const [earlierSets] = useState(() => (initialLog ? completedSetCount(initialLog) : 0));

  const logRef = useRef<WorkoutLogDoc | null>(initialLog);
  // The edits since the last saved revision, so a refused (stale) save can re-apply them on the server's copy.
  const unsaved = useRef<{ edit: Op; revision: number }[]>([]);
  const savedRevision = useRef(initialLog?.revision ?? 0);
  // The highest revision handed to a save so far (it may still be on its way): a note edit after it needs a newer one.
  const sentRevision = useRef(initialLog?.revision ?? 0);
  // The server's copy as last saved (or loaded): what this page's kept copy on the device grew from.
  const savedDoc = useRef<WorkoutLogDoc | null>(initialLog);
  // The copy Start session is sending. Until the server confirms it, it is the base edits are kept on the device
  // against: the session already exists on the server by then, and a set typed in that moment must not be lost if the
  // page closes before the reply arrives.
  const startedDoc = useRef<WorkoutLogDoc | null>(null);
  // A kept copy taken whole added or removed sets (or made a pick): a refused save can only redo its numbers.
  const shapeUnsaved = useRef(false);
  // This device's kept copies of the session (from tabs closed or left mid-save), read once as the page opens,
  // before anything typed here can replace this tab's own. Merged in once the server's copy arrives.
  const [keptAtOpen] = useState(() =>
    typeof window === 'undefined' || !initialLog ? [] : usableDrafts(readAllDrafts(), { logId: initialLog.id, userId: coachId, now: Date.now() }),
  );
  /**
   * Keeps the page's copy on the device while it has edits the server doesn't (lib/session-draft), and drops it once
   * saved. Every edit writes it straight away, so leaving the page at any moment loses nothing.
   */
  const keepOnDevice = useCallback(
    (doc: WorkoutLogDoc | null) => {
      if (!doc) return;
      const base = savedDoc.current ?? startedDoc.current;
      if (doc.status === 'in_progress' && base && base.id === doc.id && doc.revision > Math.max(savedRevision.current, base.revision)) {
        writeDraft({ userId: coachId, tabId: tabId(), savedAt: Date.now(), base, doc });
      } else {
        removeDraftKey(draftKey(doc.id, tabId()));
      }
    },
    [coachId],
  );
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopped = useRef(false);
  const flushRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));

  /** Sends the latest doc when it has changes the server doesn't have. Resolves true once it is saved. */
  const sendLatest = useCallback(async (): Promise<boolean> => {
    // Round again while edits arrived during a save, until the server has the latest.
    for (;;) {
      const doc = logRef.current;
      if (!doc || stopped.current) return false;
      if (doc.revision <= savedRevision.current) return true;
      setSave({ kind: 'saving' });
      sentRevision.current = Math.max(sentRevision.current, doc.revision);
      try {
        const outcome = await saveSession({ clientId: client.id, doc });
        if (!outcome.ok) {
          if (outcome.final) {
            stopped.current = true;
            removeDraftKey(draftKey(doc.id, tabId()));
            setSave({ kind: 'final', code: outcome.code, message: errorMessage(outcome.code), safe: true });
          } else {
            setSave({ kind: 'error', message: errorMessage(outcome.code) });
            timer.current = setTimeout(() => void flushRef.current(), RETRY_MS);
          }
          return false;
        }
        if (outcome.applied) {
          if (doc.revision >= savedRevision.current) savedDoc.current = doc;
          shapeUnsaved.current = false;
          savedRevision.current = Math.max(savedRevision.current, doc.revision);
          unsaved.current = unsaved.current.filter((u) => u.revision > savedRevision.current);
          keepOnDevice(logRef.current);
          setSave({ kind: 'saved' });
          continue;
        }
        if (outcome.loggedByOther) {
          stopped.current = true;
          removeDraftKey(draftKey(doc.id, tabId()));
          setSave({ kind: 'final', code: 'session_client_logging', message: `${client.firstName || 'Your client'} is logging this on their phone now.`, safe: false });
          refresh();
          return false;
        }
        // Stale: the server has a newer copy. Usually the client's last sets from their phone, uploaded just after
        // the take over (the server accepts that one final save until the coach's first), or this session open in
        // another tab. Take the server's copy and re-apply this page's unsaved edits on top, so neither is lost.
        const server = await loadSession(doc.id);
        if (!server) {
          setSave({ kind: 'saved' });
          return false;
        }
        // Our own earlier save landed (its reply was lost) and this retry was refused as stale by it: nothing changed
        // elsewhere, so no notice and nothing to rebase.
        // Only while in progress: a lost reply to Finish or Discard must still go through the normal path below.
        if (doc.status === 'in_progress' && ownSaveLanded(server, doc)) {
          savedDoc.current = doc;
          shapeUnsaved.current = false;
          savedRevision.current = Math.max(savedRevision.current, doc.revision);
          unsaved.current = unsaved.current.filter((u) => u.revision > savedRevision.current);
          keepOnDevice(logRef.current);
          setSave({ kind: 'saved' });
          continue;
        }
        // A session note typed but not yet saved (the box not left) is kept; otherwise the box shows the server's.
        const typing = notesRef.current !== (logRef.current?.notes ?? '');
        const rebased = rebaseEdits(server, unsaved.current.map((u) => u.edit));
        unsaved.current = rebased.unsaved;
        logRef.current = rebased.doc;
        savedRevision.current = server.revision;
        savedDoc.current = server;
        keepOnDevice(rebased.doc);
        setLog(rebased.doc);
        if (!typing) setNotes(rebased.doc.notes ?? '');
        setReloads((n) => n + 1);
        const shapeLost = shapeUnsaved.current;
        shapeUnsaved.current = false;
        setNotice(
          rebased.doc.status === 'in_progress' && shapeLost
            ? 'This session changed somewhere else, so you now see the latest copy with your numbers and ticks added back. Sets added or removed on this device before it closed could not be added back: check the sets below.'
            : rebased.doc.status === 'in_progress'
            ? `This session changed somewhere else (for example sets ${client.firstName || 'your client'} ticked on their phone just before you took over). You now see the latest copy, with your own changes kept.`
            : 'This session was changed somewhere else, so you now see the latest saved copy.',
        );
        if (rebased.doc !== server) continue; // send the re-applied edits
        setSave({ kind: 'saved' });
        return server.status === doc.status;
      } catch (e) {
        // After a deploy no retry can work: reload once. The edits are kept on this device and merged back on load.
        if (isStaleDeployError(e) && reloadAfterDeploy()) return false;
        setSave({ kind: 'error', message: failureMessage(e, "Couldn't save. Check your connection; it will try again.") });
        timer.current = setTimeout(() => void flushRef.current(), RETRY_MS);
        return false;
      }
    }
  }, [client.id, client.firstName, refresh, keepOnDevice]);

  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    chain.current = chain.current.then(sendLatest, sendLatest);
    return chain.current;
  }, [sendLatest]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  // Leaving the screen (another page, or this one replaced after a take over) sends what is still waiting to be
  // saved instead of dropping it. So does the page being hidden or closed (the app put away, the tab closed, a
  // reload): the browser may stop the page any moment after, so the wait for more typing is cut short. Either way
  // the edits are already kept on the device, and the session sends them when it opens again if this save is lost.
  useEffect(() => {
    const sendNow = () => {
      if (!timer.current) return;
      clearTimeout(timer.current);
      timer.current = null;
      void flushRef.current();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') sendNow();
    };
    window.addEventListener('pagehide', sendNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', sendNow);
      document.removeEventListener('visibilitychange', onVisibility);
      sendNow();
    };
  }, []);

  // Opening the session (again), the server's copy is loaded once more, for what the copy this page was given may
  // not know:
  // - The session was finished, discarded or handed back since: Back can show this page from the browser's memory
  //   with the old copy. It locks at once, the device's copies go, and the page loads afresh (log or Start screen).
  // - Copies kept on this device have changes the server never got (a page left or closed mid-save, in this tab or
  //   another): they are merged onto the server's copy (lib/session-draft) and sent now, with anything typed here
  //   meanwhile on top. Offline, they are merged onto the copy this page was given.
  // - Nothing typed here and nothing kept that the server lacks, but the server is ahead (Back to a page from the
  //   browser's memory, or a kept copy whose save arrived after this page's copy was made): show the server's.
  const [opening] = useState(initialLog);
  useEffect(() => {
    if (!opening || opening.status !== 'in_progress') return;
    let live = true;
    const merge = (server: WorkoutLogDoc) => {
      const current = logRef.current;
      if (!current || current.status !== 'in_progress' || stopped.current) return;
      const local = unsaved.current.map((u) => u.edit);
      // Nothing to add on this page, but the server is ahead of the copy it opened with: show the server's.
      const showServer = () => {
        if (local.length > 0 || server.revision <= current.revision) return;
        // A session note typed but not yet saved (the box not left) is kept; otherwise the box shows the server's.
        const typing = notesRef.current !== (current.notes ?? '');
        logRef.current = server;
        savedRevision.current = server.revision;
        savedDoc.current = server;
        setLog(server);
        if (!typing) setNotes(server.notes ?? '');
        setReloads((n) => n + 1);
      };
      if (keptAtOpen.length === 0) {
        showServer();
        return;
      }
      const m = mergeDrafts(server, keptAtOpen, local);
      // This tab's old copy is replaced below (or done with). Another tab's goes only once that tab is closed: an
      // open one may still be saving it. A closed tab's copy, now merged, would otherwise be merged again next time.
      const mine = tabId();
      void openTabIds().then((open) => {
        for (const k of keptAtOpen) {
          if (k.tabId === mine || (open && !open.has(k.tabId))) removeDraftIfUnchanged(k.key, k.raw);
        }
      });
      if (!m.restored && local.length === 0) {
        // The kept copies brought nothing the server lacks: their save arrived after this page's copy was made (the
        // reply was lost as the page closed). The server's copy has the typed sets, so it is the one to show.
        showServer();
        if (m.partial) setNotice(PARTIAL_NOTICE);
        return;
      }
      shapeUnsaved.current = m.shapeChanged;
      const typing = notesRef.current !== (current.notes ?? '');
      savedRevision.current = server.revision;
      savedDoc.current = server;
      unsaved.current = m.unsaved;
      logRef.current = m.doc;
      keepOnDevice(m.doc);
      setLog(m.doc);
      if (!typing) setNotes(m.doc.notes ?? '');
      setReloads((n) => n + 1);
      if (m.partial) setNotice(PARTIAL_NOTICE);
      void flushRef.current();
    };
    const end = (server: WorkoutLogDoc) => {
      clearSessionDrafts(server.id);
      if (logRef.current?.status !== 'in_progress') return;
      stopped.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      logRef.current = server;
      setLog(server);
      setNotice(server.status === 'discarded' ? 'This session was discarded.' : 'This session has ended.');
      refresh();
    };
    const recheck = (first: boolean) =>
      loadSession(opening.id)
        .then((server) => {
          if (!live || !server) return;
          if (server.status !== 'in_progress') end(server);
          else if (first) merge(server);
        })
        .catch(() => {
          if (live && first) merge(opening);
        });
    void recheck(true);
    // Shown again from the browser's back-forward memory, without this page starting again.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) void recheck(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => {
      live = false;
      window.removeEventListener('pageshow', onShow);
    };
  }, [opening, keptAtOpen, refresh, keepOnDevice]);

  /** Applies one operation to this page's copy and remembers it until saved. False when it changed nothing. */
  const applyLocal = useCallback((fn: Op): boolean => {
    const current = logRef.current;
    if (!current) return false;
    let next = fn(current);
    if (next === current) return false;
    // A burst of typing in a note counts as one revision (see noteRevision).
    const revision = noteRevision(unsaved.current, fn, { current: current.revision, next: next.revision, sent: sentRevision.current });
    if (revision !== next.revision) next = { ...next, revision };
    logRef.current = next;
    // One edit per note is enough: typing in a note would otherwise pile up one per key to replay on a stale save.
    unsaved.current = dropSuperseded(unsaved.current, fn);
    unsaved.current.push({ edit: fn, revision: next.revision });
    // On the device at once (synchronously), before the save's short wait.
    if (next.status === 'in_progress') keepOnDevice(next);
    setLog(next);
    return true;
  }, [keepOnDevice]);

  /** Every edit goes through a shared log operation; a refused edit (the same doc back) saves nothing. */
  const edit = useCallback(
    (fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => {
      const current = logRef.current;
      if (!current || current.status !== 'in_progress' || stopped.current || handingBackRef.current) return;
      if (!applyLocal(fn)) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [flush, applyLocal],
  );

  // Deleting a set asks nothing; this Undo toast puts it back (approved logger board). A newer delete replaces it.
  const [undo, setUndo] = useState<{ key: number; text: string; removed: RemovedSets[]; marked?: MarkedSet[]; blocked: boolean } | null>(null);
  // The one permanent live region's words (UndoAnnouncer): only its text changes.
  const [announce, setAnnounce] = useState('');
  const undoButton = useRef<HTMLButtonElement>(null);
  // After a delete or an Undo, the row (data-row-id) whose ··· takes focus once it is on screen; UNDO = the toast's Undo.
  const focusAfter = useRef<string | null>(null);
  const onDeleted = useCallback<OnDeleted>((removed, text, focusRowId) => {
    setUndo((u) => ({ key: (u?.key ?? 0) + 1, text, removed, blocked: false }));
    setAnnounce(`${text}. Undo is in the bar at the bottom.`);
    focusAfter.current = focusRowId ?? UNDO_FOCUS;
  }, []);
  const onMarked = useCallback<OnMarked>((marked, text) => {
    setUndo((u) => ({ key: (u?.key ?? 0) + 1, text, removed: [], marked, blocked: false }));
    // Focus stays on Mark all: the button is still there, and the live region says where Undo is.
    setAnnounce(`${text}. Undo is in the bar at the bottom.`);
  }, []);
  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    const row = id === UNDO_FOCUS ? null : document.querySelector(`[data-row-id="${CSS.escape(id)}"] button[aria-haspopup="menu"]`);
    (row instanceof HTMLElement ? row : undoButton.current)?.focus();
  }, [log, undo]);
  const undoDelete = () => {
    const current = logRef.current;
    if (!undo || !current) return;
    if (undo.marked) {
      // Mark all: the sets it ticked go back as they were; later edits to other sets stay.
      const marked = undo.marked;
      edit((l) => undoMarked(l, marked));
      setUndo(null);
      setAnnounce('Undone: the sets are as they were.');
      return;
    }
    const removed = undo.removed;
    const fits = restoreFits(current, removed);
    if (!fits.ok) {
      // Putting them back would pass the most sets an exercise holds: say so instead of a save the server refuses.
      const name = current.blocks.flatMap((b) => b.exercises).find((e) => e.id === fits.logExerciseId)?.exerciseName ?? 'This exercise';
      const why = `Can't undo: ${name} already has ${MAX_LOG_SETS} sets, the most allowed. Delete one first.`;
      setUndo({ ...undo, key: undo.key + 1, text: why, blocked: true });
      setAnnounce(why);
      return;
    }
    edit((l) => restoreLogSets(l, removed, nowIso()));
    setUndo(null);
    setAnnounce('Undone: the deleted sets are back.');
    focusAfter.current = removed[0]?.sets[0]?.id ?? null;
  };

  const progress = log ? logSetCount(log) : null;
  const progressDone = progress?.done ?? 0;
  const progressMin = progress?.total.min ?? 0;
  const progressMax = progress?.total.max ?? 0;
  useEffect(() => {
    onProgress?.(progressDone, { min: progressMin, max: progressMax });
  }, [onProgress, progressDone, progressMin, progressMax]);

  function start() {
    // The server needs revision 1 or more; this is the session's first version.
    const doc = { ...startLogFromWorkout(workout, uuid, nowIso()), revision: 1 };
    logRef.current = doc;
    startedDoc.current = doc;
    unsaved.current = [];
    setLog(doc);
    setPage(0);
    void flush();
  }

  /** Finish: with sets still open it first asks (Mark all done and finish, Finish anyway, Keep logging). */
  function requestFinish() {
    const current = logRef.current;
    if (!current) return;
    if (untickedSets(current).open > 0) setSheet('unticked');
    else void finish(false);
  }

  /** Last time with Auto progression's suggestion applied, as each page's Mark all fills it. */
  const markAllPrefill = (l: WorkoutLogDoc, blockId: string, exerciseId: string) => {
    const ex = l.blocks.find((b) => b.id === blockId)?.exercises.find((e) => e.exerciseId === exerciseId);
    const last = lastTimes[exerciseId] ?? [];
    return ex ? prefillLastTime(ex, last, progression, weightUnitOf(units)) : last;
  };

  async function finish(markAll: boolean) {
    setSheet(null);
    const current = logRef.current;
    if (!current) return;
    // A note typed but not yet left (no blur) still goes with the finish, and Mark all done with it. One operation,
    // so a stale save re-applies all of it on the server's copy too.
    const at = nowIso();
    const typed = notes;
    const finishOp: Op = (l) => {
      const ticked = markAll ? completeAllOpenSets(l, (blockId, exerciseId) => markAllPrefill(l, blockId, exerciseId), at) : l;
      const withNotes = setLogNotes(ticked, typed, at);
      const finished = finishLog(withNotes, at);
      return finished === withNotes ? l : finished;
    };
    if (finishOp(current) === current) {
      setNotice('Tick at least one set to finish the session.');
      return;
    }
    setFinishing(true);
    applyLocal(finishOp);
    const finished = logRef.current!;
    const saved = await flush();
    if (!saved || logRef.current?.status !== 'completed') {
      setFinishing(false);
      return;
    }
    // Open the finished log at once; it asks for the client's stickers, PRs and streaks itself (?award=1), so a slow
    // award never holds the coach up.
    // The session has ended: no copy of it stays on this device (other tabs' included).
    clearSessionDrafts(finished.id);
    // In place of this page, so Back goes to where the session was opened from, not to a session that has ended.
    router.replace(`/clients/${client.id}/logs/${finished.id}?award=1`);
  }

  /** Discard session, after "Discard this session?". */
  async function cancel() {
    setSheet(null);
    if (!logRef.current) return;
    const at = nowIso();
    applyLocal((l) => discardLog(l, at));
    if (!(await flush())) return;
    clearSessionDrafts(logRef.current.id);
    // Back to the calendar it was opened from (same week and view), else to the calendar, in place of this page.
    backOrReplace(router, `/clients/${client.id}/training`);
  }

  /** Gives the workout back to the client's phone; they carry on from what is saved, and the coach watches it live. */
  async function handBack() {
    const current = logRef.current;
    if (!current) return;
    // Stop edits first, then send what is typed so far: the client carries on from exactly that.
    handingBackRef.current = true;
    setHandingBack(true);
    const undo = () => {
      handingBackRef.current = false;
      setHandingBack(false);
    };
    const saved = await flush();
    if (!saved) {
      undo();
      return;
    }
    try {
      const outcome = await handBackSession(current.id);
      if (!outcome.ok) {
        setNotice(errorMessage(outcome.code));
        undo();
        return;
      }
    } catch (e) {
      setNotice(failureMessage(e, "Couldn't hand it back. Check your connection and try again."));
      undo();
      return;
    }
    stopped.current = true;
    // Straight to the live view of this workout, so the coach can watch the client carry on. On the log page itself
    // (Training now) that address is already open: a shell page reads its data again (afterAction).
    router.replace(`/clients/${client.id}/logs/${current.id}`);
    void afterAction();
  }

  const status =
    save.kind === 'saving' ? 'Saving…' : save.kind === 'saved' ? 'All changes saved' : save.kind === 'error' ? save.message : '';

  // The coach's own today (null until the browser knows it): a later day's workout can't be started.
  const laterDay = today !== null && !canStartSessionOn(scheduledOn, today);

  if (!log) {
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>
          {workout.name} with {client.firstName || client.name}
        </h1>
        <Card className={styles.liveCard}>
          <p className={styles.caption}>
            You log this session here, with the coach&apos;s numbers filled in. {client.firstName || 'Your client'}&apos;s
            phone shows &ldquo;Your coach is logging this session&rdquo; until you finish.
          </p>
          <ul className={styles.preview}>
            {workout.blocks.map((b) => (
              <li key={b.id}>{b.kind === 'choice' ? `Pick one: ${b.exercises.map((e) => e.exerciseName).join(' / ')}` : b.exercises.map((e) => e.exerciseName).join(' + ')}</li>
            ))}
          </ul>
          {laterDay ? (
            <p className={styles.notice} role="status">
              {laterDayNotice(client.firstName)}
            </p>
          ) : (
            <div className={styles.actions}>
              <Button className={styles.big} onClick={start} disabled={workout.blocks.length === 0}>
                Start session
              </Button>
            </div>
          )}
          {workout.blocks.length === 0 ? <p className={styles.caption}>This workout has no exercises yet. Add some first.</p> : null}
        </Card>
      </div>
    );
  }

  const block = log.blocks[page] ?? log.blocks[0];
  /** Previous / Next sit below the sets: bring the new exercise's heading into view instead of staying at the bottom. */
  const turnPage = (to: number) => {
    scrollToHeading.current = true;
    setPage(to);
  };
  swipeTurn.current = (dir) => {
    if (dir === 'next' && page < log.blocks.length - 1) turnPage(page + 1);
    if (dir === 'prev' && page > 0) turnPage(page - 1);
  };
  /** + Exercise: right after this page, then straight to it (nothing moves when the edit is refused: 30 pages). */
  const addExerciseAfter = (pick: ExercisePick) => {
    const before = logRef.current;
    const after = block?.id ?? null;
    edit(addExerciseTap(pick, after, uuid, nowIso()));
    if (logRef.current === before) return;
    focusHeading.current = true;
    turnPage(page + 1);
  };
  /** Remove exercise (an added one): back to the page it was added after. */
  const removeAddedExercise = (ex: LogExerciseDoc) => {
    const before = logRef.current;
    edit((l) => removeLogExercise(l, ex.id, nowIso()));
    if (logRef.current === before) return;
    focusHeading.current = true;
    turnPage(Math.max(0, page - 1));
  };
  const { done, total } = logSetCount(log);
  const setsDone = `${setProgressText(done, total)} done`;
  const locked = log.status !== 'in_progress' || save.kind === 'final' || handingBack;

  return (
    // data-no-menu-button: on an iPhone the floating Menu button would sit on Previous / Next; Back leaves the screen.
    <div className={styles.session} data-no-menu-button="">
      <header className={styles.sessionHead}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>
            {log.name} with {client.firstName || client.name}
          </h1>
          <ExercisesMenu log={log} page={page} onJump={turnPage} />
        </div>
        <div className={styles.metaRow}>
          <p className={styles.caption}>
            {setsDone} · Logged by you
          </p>
          <p role="status" className={styles.saveStatus}>
            {status}
          </p>
        </div>
      </header>
      {save.kind === 'final' ? (
        <ErrorText code={save.code} safe={save.safe}>
          {save.message}
        </ErrorText>
      ) : null}
      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}
      {/* The client asked, from their phone, to log it themselves (request_workout_hand_back). */}
      <HandBackRequest
        logId={log.id}
        clientFirstName={client.firstName}
        active={log.status === 'in_progress' && save.kind !== 'final'}
        busy={handingBack}
        onHandBack={() => void handBack()}
      />

      <div ref={currentRef} className={styles.current} aria-label="Current exercise">
        {block ? <FlagReminder logId={log.id} exercises={block.exercises} flags={flags} clientFirstName={client.firstName} /> : null}
        {/* While locked the boxes and buttons stay visible but cannot change anything. */}
        <fieldset disabled={locked} className={styles.fieldset}>
          {block ? (
            <BlockPage
              key={`${block.id}:${reloads}`}
              log={log}
              block={block}
              units={units}
              lastTimes={lastTimes}
              progression={progression}
              clientFirstName={client.firstName || 'your client'}
              edit={edit}
              workspaceId={workspaceId}
              onDeleted={onDeleted}
              onMarked={onMarked}
              onAddExercise={addExerciseAfter}
              onRemoveExercise={removeAddedExercise}
            />
          ) : null}
          <div className={styles.pager}>
            <Button variant="secondary" className={styles.big} disabled={page === 0} onClick={() => turnPage(Math.max(0, page - 1))}>
              ← Previous
            </Button>
            <Button
              variant="secondary"
              className={styles.big}
              disabled={page >= log.blocks.length - 1}
              onClick={() => turnPage(Math.min(log.blocks.length - 1, page + 1))}
            >
              Next →
            </Button>
          </div>
        </fieldset>
      </div>

      <fieldset disabled={locked || finishing || handingBack} className={cx(styles.fieldset, styles.footer)}>
        <label className={styles.noteLabel}>
          <span>Session note (the client sees it)</span>
          <textarea
            className={styles.note}
            rows={3}
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => edit((l) => setLogNotes(l, notes, nowIso()))}
          />
        </label>
        {/* Kept apart from Finish and Hand back (in the bar below), so it is never tapped by mistake. */}
        <div className={styles.cancelZone}>
          <button type="button" className={styles.cancelButton} onClick={() => setSheet('discard')}>
            Cancel session…
          </button>
          <span className={styles.caption}>Deletes everything logged in this session</span>
        </div>
      </fieldset>
      {/* Finish is always in reach: a bar at the bottom of the screen on a phone, a footer that sticks to the bottom
          of the window on iPad and desktop (UI rules §8). */}
      <PhoneActionBar
        label="Session actions"
        status={setsDone}
        className={styles.sessionBar}
        notice={
          undo && !locked ? (
            <SetUndoToast
              key={undo.key}
              text={undo.text}
              undoRef={undoButton}
              onUndo={undo.blocked ? null : undoDelete}
              onDone={() => {
                setUndo(null);
                setAnnounce('');
              }}
            />
          ) : null
        }
      >
        <Button
          variant="secondary"
          className={styles.barButton}
          onClick={() => void handBack()}
          pending={handingBack}
          disabled={locked || finishing}
          // The full words for screen readers, also on a phone where only "Hand back" shows.
          aria-label={handingBack ? undefined : `Hand back to ${client.firstName || 'client'}`}
        >
          <span className={styles.barNarrow}>Hand back</span>
          <span className={styles.barWide}>Hand back to {client.firstName || 'client'}</span>
        </Button>
        <Button
          variant="finish"
          className={styles.barButton}
          onClick={requestFinish}
          pending={finishing}
          disabled={locked || handingBack}
          aria-label={finishing ? undefined : 'Finish session'}
        >
          {finishing ? (
            'Finishing…'
          ) : (
            <>
              <span className={styles.barNarrow}>Finish</span>
              <span className={styles.barWide}>Finish session</span>
            </>
          )}
        </Button>
      </PhoneActionBar>
      <UndoAnnouncer text={announce} />
      {sheet === 'unticked' ? (
        <UntickedSheet
          {...untickedSets(log)}
          clientName={client.firstName || 'your client'}
          onMarkAllAndFinish={() => void finish(true)}
          onFinishAnyway={() => void finish(false)}
          onKeepLogging={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'discard' ? (
        <DiscardSheet
          done={done}
          earlierSets={earlierSets}
          workoutName={log.name}
          clientName={client.firstName || 'the client'}
          onDiscard={() => void cancel()}
          onKeepLogging={() => setSheet(null)}
        />
      ) : null}
    </div>
  );
}
