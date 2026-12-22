'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  activeSwap,
  addDropSet,
  completeSetWith,
  formatLastResult,
  formatSideWeight,
  liveExercises,
  planSummary,
  heldHintForLogExercise,
  progressionHint,
  removalHasTicks,
  removeLogSets,
  resolveSetValues,
  setExerciseNote,
  setRemoval,
  showsWeightPerSide,
  stepName,
  suggestionForLogExercise,
  supersetDropHint,
  supersetDropState,
  supersetExerciseMark,
  toTrackingType,
  uncompleteSet,
  updateActual,
  weightUnitLabel,
  withSuggestion,
  type ExerciseTone,
  type LogBlockDoc,
  type LogExerciseDoc,
  type ProgressionHistory,
  type RemovedSets,
  type SupersetDropChoice,
  type UnitsLike,
  weightUnitOf,
} from '@caltracker/shared';
import { addRoundTap } from '@/lib/log-taps';
import { MoreMenu, type MoreMenuItem } from '@/components/more-menu';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { useWeightEachIds } from '@/components/weight-each';
import type { LastTimes } from '@/lib/coach-session';
import { actualOf, ExerciseName, FIELDS, fieldHeaders, NumberCell, patchOf, prefillOf, SubstituteCard, toText, type Edit, type Field } from './log-parts';
import type { OnDeleted } from './session-logger';
import { DropControls, SwipeDelete, useCoarsePointer, useFocusNewDrop, useSwipeRow } from './set-actions';
import { neighbourRowKey, rowTick, supersetGridRows, type GridRow } from './superset-grid-model';
import styles from './session.module.css';

const nowIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

/** An exercise's number on its colour (approved logger board): the number is always there, never colour alone. */
export function ExerciseMark({ number, tone }: { number: number; tone: ExerciseTone }) {
  return (
    <span className={styles.mark} data-tone={tone}>
      {number}
    </span>
  );
}

/** What the grid needs per exercise: its columns, header words, pre-fill and mark. */
type Column = {
  exercise: LogExerciseDoc;
  number: number;
  tone: ExerciseTone;
  fields: Field[];
  header: Record<Field, string>;
  prefillLast: ReturnType<typeof withSuggestion>;
};

const LAST_ROUND_REASON = 'A superset keeps at least 1 round.';

/**
 * A superset on iPad and desktop as Luca asked (approved logger board, 2026-11-28): the exercises as short cards
 * (number on its colour, name, coach line, a one-line note, Swap), then one table with a column pair per exercise under
 * its number and colour bar, a row per round and a D row per drop. Every row has ··· (Add drop set after this, Delete)
 * and swipes left to Delete on a touch screen. "↓ Drop set" asks which exercise; "+ Add round" adds a round to all.
 */
export function SupersetGrid({
  block,
  units,
  lastTimes,
  progression,
  clientFirstName,
  edit,
  onSwap,
  onDeleted,
}: {
  clientFirstName: string;
  block: LogBlockDoc;
  units: UnitsLike;
  lastTimes: LastTimes;
  progression: ProgressionHistory;
  edit: Edit;
  onSwap: (logExerciseId: string) => void;
  onDeleted: OnDeleted;
}) {
  const eachIds = useWeightEachIds();
  const coarse = useCoarsePointer();
  const hintId = useId();
  const columns: Column[] = liveExercises(block).map(({ exercise, exerciseIndex }) => {
    const perSide = showsWeightPerSide(exercise);
    const each = eachIds.has(exercise.exerciseId);
    const mark = supersetExerciseMark(exerciseIndex);
    const suggestion = suggestionForLogExercise(exercise, progression, weightUnitOf(units));
    return {
      exercise,
      number: mark.number,
      tone: mark.tone,
      fields: FIELDS[toTrackingType(exercise.trackingType)],
      header: fieldHeaders(exercise.trackingType, units, weightUnitLabel(units, perSide, each).toUpperCase(), exercise.perSide),
      prefillLast: withSuggestion(lastTimes[exercise.exerciseId] ?? [], suggestion, weightUnitOf(units)),
    };
  });
  // Keyed by the log exercise (the same exercise can be in a superset twice).
  const prefillFor = (logExerciseId: string) => columns.find((c) => c.exercise.id === logExerciseId)?.prefillLast ?? [];
  const lastSetsOf = (_exerciseId: string, logExerciseId: string) => prefillFor(logExerciseId);
  const rows = supersetGridRows(block);
  const fieldCount = columns.reduce((n, c) => n + c.fields.length, 0);
  const allSets = block.exercises.flatMap((e) => e.sets);
  const { root, focusNext } = useFocusNewDrop<HTMLDivElement>(allSets);
  const drop = supersetDropState(block, weightUnitOf(units), lastSetsOf);
  // The drop picker: from "↓ Drop set" (the last round, ticked or not: owner, 30 Nov) or a row's "Add drop set after
  // this" (that round, ticked or not, as on the phone).
  const [picker, setPicker] = useState<{ round: number; button: boolean } | null>(null);
  const [confirm, setConfirm] = useState<{ row: GridRow; removed: RemovedSets[] } | null>(null);
  // Wider than its box (4 exercises on an iPad held upright, a phone): the grid scrolls sideways in its own box, and
  // then rows don't swipe (a sideways swipe scrolls the grid; Delete is in each row's ···).
  const wrapRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const wrap = wrapRef.current;
    const table = wrap?.firstElementChild;
    if (!wrap || !table) return;
    const check = () => {
      const over = table.scrollWidth > wrap.clientWidth + 1;
      wrap.toggleAttribute('data-overflow', over);
      setOverflow(over);
    };
    const ro = new ResizeObserver(check);
    ro.observe(wrap);
    ro.observe(table);
    check();
    return () => ro.disconnect();
  }, []);

  /** Adds a drop to each chosen exercise (one edit), and focuses the first new drop's reps box. */
  const addDrops = (choices: readonly SupersetDropChoice[]) => {
    const made = choices.filter((c) => c.setId !== null).map((c) => ({ c, id: uuid() }));
    if (made.length === 0) return;
    focusNext(made[0]!.id);
    const at = nowIso();
    edit((l) => made.reduce((acc, { c, id }) => addDropSet(acc, c.logExerciseId, c.setId!, id, weightUnitOf(units), prefillFor(c.logExerciseId), at), l));
  };

  /** Each set in the row (with its drops); null when one of them can't go (an exercise's last working set). */
  const rowRemovals = (row: GridRow): RemovedSets[] | null => {
    const out: RemovedSets[] = [];
    for (const cell of row.cells) {
      if (!cell) continue;
      const ex = block.exercises.find((e) => e.id === cell.exerciseId);
      const r = ex ? setRemoval(ex, cell.set.id) : null;
      if (!r) return null;
      out.push(r);
    }
    return out.length > 0 ? out : null;
  };
  const rowName = (row: GridRow) => (row.kind === 'drop' ? 'drop set' : row.kind === 'warmup' ? 'warm-up' : `round ${row.label}`);
  const doDelete = (row: GridRow, removed: RemovedSets[]) => {
    const gone = removed.flatMap((r) => r.sets.map((s) => s.id));
    const next = neighbourRowKey(rows, row.key, gone);
    edit((l) => removeLogSets(l, removed, nowIso()));
    const name = rowName(row);
    onDeleted(removed, `${name.charAt(0).toUpperCase()}${name.slice(1)} deleted`, next);
  };
  /** A round with ticked sets still asks first (approved board); everything else goes at once, with Undo. */
  const requestDelete = (row: GridRow) => {
    const removed = rowRemovals(row);
    if (!removed || removed.length === 0) return;
    if (row.kind !== 'drop' && removalHasTicks(removed)) setConfirm({ row, removed });
    else doDelete(row, removed);
  };

  const tickRow = (row: GridRow) => {
    const state = rowTick(row);
    const at = nowIso();
    const cells = row.cells.flatMap((c) => (c ? [c] : []));
    edit((l) =>
      cells.reduce((acc, cell) => {
        const ex = acc.blocks.flatMap((b) => b.exercises).find((e) => e.id === cell.exerciseId);
        const s = ex?.sets.find((x) => x.id === cell.set.id);
        if (!ex || !s) return acc;
        // Decided from what the coach sees (see the single table): all done → untick all, else tick the rest.
        if (state === 'done') return s.completedAt !== null ? uncompleteSet(acc, s.id, at) : acc;
        return s.completedAt === null ? completeSetWith(acc, s.id, resolveSetValues(ex, s.id, prefillFor(ex.id)), at) : acc;
      }, l),
    );
  };

  return (
    <div ref={root} className={styles.superset}>
      <ul className={styles.exCards} aria-label="Exercises in this superset">
        {columns.map((col) => (
          <SupersetExerciseCard key={col.exercise.id} column={col} units={units} lastTime={lastTimes[col.exercise.exerciseId] ?? []} progression={progression} clientFirstName={clientFirstName} edit={edit} onSwap={() => onSwap(col.exercise.id)} />
        ))}
      </ul>
      <section className={styles.exercise} aria-label="Sets, round by round">
        <p className={styles.caption}>The numbers are pre-filled; ✓ saves them as they are.</p>
        <div ref={wrapRef} className={styles.tableWrap}>
          {/* Fixed layout: SET, ✓ and ··· keep their width and every box column shares the rest equally, so each
              exercise's column pair is the same width and the grid fills the card. Narrower than the boxes need,
              it scrolls (min-width). */}
          <table className={cx(styles.table, styles.grid)} style={{ minWidth: `calc(var(--grid-fixed) + ${fieldCount} * var(--grid-box))` }}>
            <colgroup>
              <col className={styles.gridSetCol} />
              {columns.flatMap((col) => col.fields.map((f) => <col key={`${col.exercise.id}:${f}`} />))}
              <col className={styles.gridTickCol} />
              <col className={styles.gridMoreCol} />
            </colgroup>
            <thead>
              <tr className={styles.gridHeadRow}>
                <td />
                {columns.map((col) => (
                  <th key={col.exercise.id} scope="colgroup" colSpan={col.fields.length} className={styles.gridExercise} data-tone={col.tone}>
                    <span className={styles.gridExerciseName}>
                      <ExerciseMark number={col.number} tone={col.tone} />{' '}
                      <span>{col.exercise.exerciseName}</span>
                    </span>
                  </th>
                ))}
                <td />
                <td />
              </tr>
              <tr>
                <th scope="col">SET</th>
                {columns.flatMap((col) =>
                  col.fields.map((f) => (
                    <th key={`${col.exercise.id}:${f}`} scope="col">
                      {col.header[f]}
                    </th>
                  )),
                )}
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
              {rows.map((row) => {
                const removed = rowRemovals(row);
                const dropHere = row.round === null ? null : supersetDropState(block, weightUnitOf(units), lastSetsOf, row.round);
                return (
                  <GridRowView
                    key={row.key}
                    row={row}
                    columns={columns}
                    units={units}
                    coarse={coarse && !overflow}
                    edit={edit}
                    deletable={removed !== null && removed.length > 0}
                    canDrop={dropHere?.kind === 'ready'}
                    dropReason={dropHere && dropHere.kind !== 'ready' ? supersetDropHint(dropHere) : null}
                    deleteLabel={row.kind === 'drop' ? 'Delete drop set' : row.kind === 'warmup' ? 'Delete warm-up' : 'Delete round'}
                    onTick={() => tickRow(row)}
                    onAddDrop={() => row.round !== null && setPicker({ round: row.round, button: false })}
                    onDelete={() => requestDelete(row)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
        <DropControls
          hintId={hintId}
          hint={supersetDropHint(drop)}
          canDrop={drop.kind === 'ready'}
          onDrop={() => drop.kind === 'ready' && setPicker({ round: drop.round, button: true })}
          addLabel="+ Add round"
          onAdd={() => edit(addRoundTap(block, uuid, nowIso()))}
        />
      </section>
      {picker !== null ? (
        <DropPicker
          state={supersetDropState(block, weightUnitOf(units), lastSetsOf, picker.button ? undefined : picker.round)}
          columns={columns}
          units={units}
          onPick={addDrops}
          onClose={() => setPicker(null)}
        />
      ) : null}
      {confirm ? (
        <ConfirmRoundDelete
          name={rowName(confirm.row)}
          onConfirm={() => doDelete(confirm.row, confirm.removed)}
          onClose={() => setConfirm(null)}
        />
      ) : null}
    </div>
  );
}

/** One exercise of the superset as a short card: its mark, name, coach and last-time line, a one-line note, Swap. */
function SupersetExerciseCard({
  column,
  units,
  lastTime,
  progression,
  clientFirstName,
  edit,
  onSwap,
}: {
  column: Column;
  units: UnitsLike;
  lastTime: LastTimes[string];
  progression: ProgressionHistory;
  clientFirstName: string;
  edit: Edit;
  onSwap: () => void;
}) {
  const { exercise, number, tone } = column;
  const eachIds = useWeightEachIds();
  const each = eachIds.has(exercise.exerciseId);
  const perSide = showsWeightPerSide(exercise);
  // No "Coach: …" in a session with no plan (the coach never planned these).
  const plan = exercise.plannedWorkoutExerciseId === null ? null : planSummary({ ...exercise, weightEach: each }, units);
  const last = formatLastResult(lastTime ?? [], exercise.trackingType, units, { weightPerSide: perSide, weightEach: each });
  const suggestion = suggestionForLogExercise(exercise, progression, weightUnitOf(units));
  const held = heldHintForLogExercise(exercise, progression, weightUnitOf(units), clientFirstName);
  const [note, setNote] = useState(exercise.note ?? '');
  const lastLine = last ?? (activeSwap(exercise) ? null : 'Last time: first time');
  const line = [plan ? `Coach: ${plan}` : null, lastLine].filter(Boolean).join(' · ');
  return (
    <li className={styles.exCard} data-tone={tone} aria-label={`${number} ${exercise.exerciseName}`}>
      <div className={styles.exCardMain}>
        <ExerciseName exercise={exercise} edit={edit} onSwap={onSwap}>
          <h3 className={cx(styles.exerciseName, styles.exCardName)}>
            <ExerciseMark number={number} tone={tone} />{' '}
            <span>{exercise.exerciseName}</span>
          </h3>
        </ExerciseName>
        {line ? <p className={styles.caption}>{line}</p> : null}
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
        <SubstituteCard exercise={exercise} units={units} edit={edit} />
      </div>
      <input
        className={cx(styles.cell, styles.exCardNote)}
        aria-label={`Note on ${exercise.exerciseName}`}
        placeholder="Note"
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => edit((l) => setExerciseNote(l, exercise.id, note.trim() ? note : null, nowIso()))}
      />
    </li>
  );
}

/** One row of the grid: each exercise's boxes (or a dash where it has no set), one ✓ for the row, ··· and swipe. */
function GridRowView({
  row,
  columns,
  units,
  coarse,
  edit,
  deletable,
  canDrop,
  dropReason,
  deleteLabel,
  onTick,
  onAddDrop,
  onDelete,
}: {
  row: GridRow;
  columns: Column[];
  units: UnitsLike;
  coarse: boolean;
  edit: Edit;
  deletable: boolean;
  canDrop: boolean;
  dropReason: string | null;
  deleteLabel: string;
  onTick: () => void;
  onAddDrop: () => void;
  onDelete: () => void;
}) {
  const swipe = useSwipeRow(coarse, deletable);
  const tick = rowTick(row);
  const rowName = row.kind === 'drop' ? 'drop set' : row.kind === 'warmup' ? 'warm-up' : `round ${row.label}`;
  const items: MoreMenuItem[] = [
    ...(row.kind === 'warmup' ? [] : [{ label: '↓ Add drop set after this', onSelect: onAddDrop, unavailable: !canDrop, ...(canDrop || !dropReason ? {} : { hint: dropReason }) }]),
    { label: deleteLabel, danger: true, onSelect: onDelete, unavailable: !deletable, ...(deletable ? {} : { hint: LAST_ROUND_REASON }) },
  ];
  return (
    <tr
      data-row-id={row.key}
      className={cx(tick === 'done' && styles.doneRow, swipe.spring && styles.springRow)}
      data-swiped={swipe.open ? '' : undefined}
      data-kind={row.kind}
      {...swipe.bind}
    >
      <th scope="row">{row.label}</th>
      {columns.flatMap((col, ci) => {
        const cell = row.cells[ci];
        if (!cell) {
          return col.fields.map((f) => (
            <td key={`${col.exercise.id}:${f}`} className={styles.gridEmpty} aria-label={`${col.number} ${col.exercise.exerciseName}: no set`}>
              <span aria-hidden="true">–</span>
            </td>
          ));
        }
        const s = cell.set;
        const prefill = resolveSetValues(col.exercise, s.id, col.prefillLast);
        const setName = `${col.number} ${col.exercise.exerciseName} ${stepName(col.exercise, cell.setIndex)}`;
        return col.fields.map((f) => (
          <td key={`${col.exercise.id}:${f}`}>
            <NumberCell
              label={`${col.header[f]}, ${setName}`}
              focusKey={`${s.id}:${f}`}
              field={f}
              value={actualOf(s, f)}
              prefill={prefillOf(prefill, f)}
              units={units}
              onCommit={(v) => edit((l) => updateActual(l, s.id, patchOf(f, v)))}
            />
          </td>
        ));
      })}
      <td className={styles.tickCol}>
        <button
          type="button"
          className={cx(styles.tick, tick === 'done' && styles.tickDone, tick === 'mixed' && styles.tickMixed)}
          aria-pressed={tick === 'done' ? true : tick === 'mixed' ? 'mixed' : false}
          aria-label={`Done: ${rowName}`}
          onClick={onTick}
        >
          {tick === 'mixed' ? '–' : '✓'}
        </button>
      </td>
      <td className={styles.moreCol}>
        <MoreMenu label={`More for ${rowName}`} sheetOnPhone items={items} />
        {swipe.open ? (
          <SwipeDelete
            label={deleteLabel}
            detail={rowName}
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

/**
 * "Drop set for which exercise?" (approved board, superset drop): one row per exercise with its mark and the drop
 * weight; an exercise whose set in that round isn't ticked is greyed with its reason. "All exercises · one drop each"
 * only when every exercise can take one.
 */
function DropPicker({
  state,
  columns,
  units,
  onPick,
  onClose,
}: {
  state: ReturnType<typeof supersetDropState>;
  columns: Column[];
  units: UnitsLike;
  onPick: (choices: readonly SupersetDropChoice[]) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const pick = (choices: readonly SupersetDropChoice[]) => {
    void ref.current?.close().then(() => onPick(choices));
  };
  const weightLine = (c: SupersetDropChoice) => {
    const col = columns.find((x) => x.exercise.id === c.logExerciseId);
    if (!c.plan || c.plan.weightKg === null || !col) return null;
    const unit = col.header.weight.toLowerCase().replace(/\s*\/\s*side/, '');
    return `Drop to ${toText('weight', c.plan.weightKg, units)} ${unit}${c.plan.reps !== null ? ` × ${c.plan.reps}` : ''}`;
  };
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="drop-set"
      title="Drop set for which exercise?"
      titleSafe
      subtitle={state.kind === 'ready' ? `After ${state.roundLabel}` : undefined}
      onClose={onClose}
      noKeyboardOnTouch
    >
      {state.kind === 'ready' ? (
        <ul className={styles.pickList}>
          {state.choices.map((c) => {
            const col = columns.find((x) => x.exercise.id === c.logExerciseId);
            const ok = c.reason === null;
            const reasonId = `drop-reason-${c.logExerciseId}`;
            return (
              <li key={c.logExerciseId}>
                <button
                  type="button"
                  className={styles.pickRow}
                  aria-disabled={!ok || undefined}
                  aria-describedby={reasonId}
                  onClick={() => ok && pick([c])}
                >
                  {col ? <ExerciseMark number={col.number} tone={col.tone} /> : null}{' '}
                  <span className={styles.pickText}>
                    <span className={styles.pickName}>{c.exerciseName}</span>
                    <span id={reasonId} className={styles.caption}>
                      {ok ? weightLine(c) : c.reason}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {state.all ? (
            <li>
              <button type="button" className={styles.pickRow} onClick={() => pick(state.choices)}>
                <span className={styles.pickText}>
                  <span className={styles.pickName}>{state.choices.length === 2 ? 'Both exercises' : 'All exercises'}</span>
                  <span className={styles.caption}>One drop each</span>
                </span>
              </button>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className={styles.caption}>{supersetDropHint(state)}</p>
      )}
    </AdaptiveDialog>
  );
}

/** "Delete round 2?": a round with ticked sets still asks first (approved board). Undo works after it too. */
function ConfirmRoundDelete({ name, onConfirm, onClose }: { name: string; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const bodyId = useId();
  return (
    <AdaptiveDialog
      ref={ref}
      historyId="delete-round"
      role="alertdialog"
      describedBy={bodyId}
      title={`Delete ${name}?`}
      stackFooterOnPhone
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              void ref.current?.close().then(onConfirm);
            }}
            phSafe
          >
            Delete {name}
          </Button>
        </>
      }
    >
      <p id={bodyId} className={styles.sheetBody}>
        Its ticked sets are deleted too, for every exercise in the round. You can undo this straight after.
      </p>
    </AdaptiveDialog>
  );
}
