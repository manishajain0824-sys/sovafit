'use client';

import { useEffect, useId, useMemo, useReducer, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  errorMessage,
  isProgramCopy,
  mergeExerciseMuscles,
  COVERAGE_GROUP_CHIP,
  COVERAGE_GROUP_NAMES,
  addStraightBlock,
  copyName,
  duplicateRow,
  moveRowToDoc,
  removeExercise,
  renameDoc,
  shiftRow,
  plannerColumn,
  programAnalytics,
  programCopyName,
  programWeekDays,
  repeatedExerciseIds,
  replaceExercise,
  setSetsAndReps,
  setsAndRepsError,
  setsAndRepsOf,
  weightUnitOf,
  type CoverageGroupId,
  type ExerciseMuscles,
  type ExercisePick,
  type PlannerRow,
  type UnitsLike,
  type WorkoutDoc,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ExercisePicker } from '@/components/workout-builder/exercise-picker';
import { addProgramWorkout, saveSlotCopy } from '../programs/actions';
import { duplicateWorkout, previewWorkout } from '../workouts/actions';
import { daySwapTodayClients, saveExerciseMuscles, saveOnlyThisProgram, saveToLibrary, swapProgramDays } from './actions';
import { NO_DAY_SWAP, applyDaySwap, daySwapReducer, swapLabel, swapTouches, type TodayClients } from './day-swap';
import { DaySwapDialog } from './day-swap-dialog';
import { ActionMenu } from './action-menu';
import { MusclesDialog } from './muscles-dialog';
import { MuscleCoverage, useAnatomyPref } from './muscle-coverage';
import { ProgressRing } from '@/components/program-progression/ring';
import { ProgramOverview } from './program-overview';
import { OptionsMenu, jumpToOverview, nextToAsk, saveAllMessage } from './planner-toolbar';
import { NO_DRAFTS, draftsReducer, isSaving } from './drafts';
import styles from './planner.module.css';
import { slotOccurrences, type ProgramScope } from './scope';

/** Exercises a day card shows before "+N more exercises". */
const ROWS_SHOWN = 6;

export type PlannerProgram = { id: string; name: string; weeks: number };
export type PlannerSlot = { id: string; week: number; day: number; position: number; workoutId: string; workoutName: string };

type Props = {
  mode: 'picked' | 'program';
  library: { id: string; name: string }[];
  programs: PlannerProgram[];
  program: PlannerProgram | null;
  week: number;
  /** Program mode: analytics over the shown week, or every week of the program (slots then hold all weeks). */
  scope: ProgramScope;
  slots: PlannerSlot[];
  picked: string[];
  docs: Record<string, WorkoutDoc>;
  /** Primary / secondary muscles (library names) of every exercise in the shown workouts, for Program Overview. */
  exerciseMuscles: Record<string, ExerciseMuscles>;
  /** Per workout on the week: how many other programs use it (what "Also update the Library workout" changes). */
  otherPrograms: Record<string, number>;
  units: UnitsLike;
  workspaceId: string;
  pickedMax: number;
};

/** One column on screen: a picked workout, a program day's workout, or a rest day. */
type Column = { key: string; day: number | null; workoutId: string | null; removable: boolean };
/** The row being edited in place: which column (a workout can be on two days) and which exercise. */
type Editing = { column: string; workoutId: string; row: PlannerRow };
type Scope = 'library' | 'program';
/** The card whose "Swap Day N workout" picker is open. */
type DayPick = { day: number; slotId: string; workoutId: string };

const href = (q: Record<string, string>) => `/planner?${new URLSearchParams(q).toString()}`;
const scopeQuery = (scope: ProgramScope): Record<string, string> => (scope === 'full' ? { scope: 'full' } : {});
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The Planner (Library > Planner): whole workouts side by side, repeats marked. Tap an exercise to edit it in place
 * (swap it, or its sets × reps and load); changed workouts gather in a bar at the bottom with Discard and Save. In a
 * program week, Save asks every time whether the change is for this program only or also for the Library workout
 * (coach, 8 Dec). A workout that is saving is locked until the save ends.
 */
export function PlannerView({ mode, library, programs, program, week, scope: programScope, slots, picked, docs, exerciseMuscles, otherPrograms, units, workspaceId, pickedMax }: Props) {
  const router = useRouter();
  const [navigating, startNav] = useTransition();
  const [state, dispatch] = useReducer(draftsReducer, NO_DRAFTS);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [swapping, setSwapping] = useState<Editing | null>(null);
  const [muscling, setMuscling] = useState<Editing | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [markRepeats, setMarkRepeats] = useState(true);
  const [showLoad, setShowLoad] = useState(true);
  const [showRest, setShowRest] = useState(true);
  const [adding, setAdding] = useState<number | null>(null);
  // Save Changes in a program week: the changed workouts still to be asked about, one Save question each.
  const [askQueue, setAskQueue] = useState<string[]>([]);
  const [anatomy, setAnatomy] = useAnatomyPref();
  // Missing muscle -> library: the group being filled, the exercise picked for it, and the card edited last (the default target).
  const [fillGroup, setFillGroup] = useState<CoverageGroupId | null>(null);
  const [fillPick, setFillPick] = useState<ExercisePick | null>(null);
  const [lastWorkout, setLastWorkout] = useState<string | null>(null);
  // Whole-day swap (plan §4): the one pending swap (saved only on Save), and the open picker.
  const [swapState, dispatchSwap] = useReducer(daySwapReducer, NO_DAY_SWAP);
  const [dayPick, setDayPick] = useState<DayPick | null>(null);
  const [dayPickLoading, setDayPickLoading] = useState(false);
  const [todayClients, setTodayClients] = useState<TodayClients | null>(null);
  const pendingSwap = swapState.pending;
  // The Library workout a pending swap puts on a day: shown (and counted) until saved.
  const swapDoc = pendingSwap?.kind === 'library' && pendingSwap.programId === program?.id ? pendingSwap.doc : null;
  const shownSlots = useMemo(() => applyDaySwap(slots, pendingSwap, program?.id), [slots, pendingSwap, program?.id]);

  const docOf = (workoutId: string | null) =>
    workoutId ? (state.drafts[workoutId] ?? docs[workoutId] ?? (swapDoc?.id === workoutId ? swapDoc : null)) : null;

  const columns: Column[] = useMemo(() => {
    if (mode === 'program') {
      if (!program) return [];
      return programWeekDays(shownSlots, week).flatMap((day, i): Column[] =>
        day.length === 0
          ? [{ key: `rest-${i + 1}`, day: i + 1, workoutId: null, removable: false }]
          : day.map((s) => ({ key: s.id, day: i + 1, workoutId: s.workoutId, removable: false })),
      );
    }
    return picked.map((id) => ({ key: id, day: null, workoutId: id, removable: true }));
  }, [mode, program, shownSlots, week, picked]);

  const shownDocs = columns.map((c) => docOf(c.workoutId)).filter((d): d is WorkoutDoc => d !== null);
  const repeats = repeatedExerciseIds(shownDocs);
  const dirtyIds = [...new Set(columns.map((c) => c.workoutId).filter((id): id is string => id !== null && state.drafts[id] !== undefined))];

  // Exercises added or swapped in a draft are not in the server's muscle table: fetch theirs once.
  const [fetchedMuscles, setFetchedMuscles] = useState<Record<string, ExerciseMuscles>>({});
  const muscleTable = useMemo(() => ({ ...exerciseMuscles, ...fetchedMuscles }), [exerciseMuscles, fetchedMuscles]);
  const unknownIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of Object.values(state.drafts)) for (const b of d.blocks) for (const e of b.exercises) if (!(e.exerciseId in muscleTable)) ids.add(e.exerciseId);
    return [...ids].sort();
  }, [state.drafts, muscleTable]);
  const unknownKey = unknownIds.join(',');
  useEffect(() => {
    if (!unknownKey) return;
    let live = true;
    const ids = unknownKey.split(',');
    const supabase = createBrowserSupabase();
    // The workspace's own muscles (exercise_overrides) before the exercise's, as on the server.
    void Promise.all([
      supabase.from('exercises').select('id, primary_muscles, secondary_muscles').in('id', ids),
      supabase.from('exercise_overrides').select('exercise_id, primary_muscles, secondary_muscles').eq('workspace_id', workspaceId).in('exercise_id', ids),
    ]).then(([ex, own]) => {
      if (!live || !ex.data) return;
      const overrides = new Map((own.data ?? []).map((o) => [o.exercise_id, { primary: o.primary_muscles, secondary: o.secondary_muscles }]));
      setFetchedMuscles((cur) => ({
        ...cur,
        ...Object.fromEntries(ex.data.map((e) => [e.id, { ...mergeExerciseMuscles({ primary: e.primary_muscles ?? [], secondary: e.secondary_muscles ?? [] }, overrides.get(e.id)) }])),
      }));
    });
    return () => {
      live = false;
    };
  }, [unknownKey, workspaceId]);

  // "Day N" of each workout in the shown week, for the muscle detail card's group headers.
  const dayOf = (workoutId: string) => {
    if (mode !== 'program' || programScope === 'full') return null;
    const days = columns.filter((x) => x.workoutId === workoutId && x.day !== null).map((x) => `Day ${x.day}`);
    return days.length ? days.join(', ') : null;
  };

  // Overview reads the drafts too, so unsaved edits show at once. A workout on two days counts twice in a week.
  const analytics = useMemo(() => {
    const full = mode === 'program' && programScope === 'full' && program !== null;
    const times = new Map<string, number>();
    if (full) for (const [id, n] of slotOccurrences(shownSlots, 'full', week)) times.set(id, n);
    else for (const c of columns) if (c.workoutId) times.set(c.workoutId, (times.get(c.workoutId) ?? 0) + 1);
    const list = [...times].flatMap(([id, occurrences]) => {
      const d = docOf(id);
      return d ? [{ doc: d, occurrences }] : [];
    });
    return programAnalytics({ scope: full ? 'full' : mode === 'program' ? 'week' : 'picked', docs: list, exerciseMuscles: muscleTable, weeks: program?.weeks });
    // docOf only reads state.drafts and docs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, state.drafts, docs, swapDoc, muscleTable, mode, programScope, program, shownSlots, week]);
  const fullProgram = mode === 'program' && programScope === 'full' && program !== null;
  const scopeLabel = program && mode === 'program' ? (fullProgram ? `Full program, ${program.weeks} weeks` : `Week ${week} of ${program.weeks}`) : 'Picked workouts';

  function go(to: string) {
    setEditing(null);
    startNav(() => router.replace(to, { scroll: false }));
  }

  // The latest drafts, for a Save Changes loop that outlives the render it started in (edits made meanwhile count).
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const swapRef = useRef(swapState);
  useEffect(() => {
    swapRef.current = swapState;
  }, [swapState]);

  // A pending swap belongs to its program: picking another program (or Picked mode) drops it, as Discard would.
  useEffect(() => {
    if (pendingSwap && !swapState.saving && pendingSwap.programId !== program?.id) dispatchSwap({ type: 'discard' });
  }, [pendingSwap, swapState.saving, program?.id]);

  function openDayPick(p: DayPick) {
    if (!program) return;
    setDayPick(p);
    setTodayClients(null);
    const asked = { programId: program.id, week };
    // Best effort: without the answer the picker shows no "today" note.
    void daySwapTodayClients(asked)
      .then((out) => setTodayClients(out.ok ? out.today : {}))
      .catch(() => setTodayClients({}));
  }

  async function pickLibraryForDay(p: DayPick, workoutId: string, note: string | null) {
    if (!program) return;
    setDayPickLoading(true);
    try {
      const loaded = await previewWorkout(workoutId);
      if (!loaded) {
        setStatus(errorMessage('workout_not_in_library'));
      } else {
        dispatchSwap({ type: 'pick', swap: { kind: 'library', programId: program.id, week, day: p.day, slotId: p.slotId, doc: loaded.doc, note } });
        setStatus('');
      }
    } catch {
      setStatus(errorMessage('server_error'));
    } finally {
      setDayPickLoading(false);
      setDayPick(null);
    }
  }

  function pickDayForDay(p: DayPick, other: number, note: string | null) {
    if (!program) return;
    dispatchSwap({ type: 'pick', swap: { kind: 'days', programId: program.id, week, dayA: p.day, dayB: other, note } });
    setStatus('');
    setDayPick(null);
  }

  /**
   * Save of the pending whole-day swap: no scope question (it is always this program only). Two days trade in one
   * transaction (swap_program_days); a Library pick is copied and the day pointed at the copy (saveSlotCopy, which
   * deletes the copy again if pointing fails). A failed save keeps the swap to try again; one that worked leaves with
   * the refresh, so the screen never shows the old days in between.
   */
  async function saveDaySwap(): Promise<boolean> {
    const cur = swapRef.current;
    const w = cur.pending;
    if (!w || cur.saving) return false;
    // Marked saving at once (not on the next render), so a second click or Save Changes can't send the swap twice.
    swapRef.current = { ...cur, saving: true };
    dispatchSwap({ type: 'saveStart' });
    setStatus('Saving…');
    let ok = false;
    let message: string;
    try {
      if (w.kind === 'days') {
        const out = await swapProgramDays({ programId: w.programId, week: w.week, dayA: w.dayA, dayB: w.dayB });
        ok = out.ok;
        message = out.ok ? `Swapped Day ${w.dayA} and Day ${w.dayB}.` : errorMessage(out.code);
      } else {
        const out = await saveSlotCopy({ slotId: w.slotId, doc: w.doc });
        ok = out.ok;
        message = out.ok ? `Day ${w.day} now has “${out.name}”, a copy for this program.` : errorMessage(out.code);
      }
    } catch {
      message = errorMessage('program_save_failed');
    }
    setStatus(message);
    if (ok) {
      startNav(() => {
        dispatchSwap({ type: 'saveEnd', ok: true });
        router.refresh();
      });
    } else {
      dispatchSwap({ type: 'saveEnd', ok: false });
    }
    return ok;
  }

  async function save(workoutId: string, scope: Scope): Promise<boolean> {
    const doc = stateRef.current.drafts[workoutId];
    if (!doc || isSaving(stateRef.current, workoutId)) return false;
    if (editing?.workoutId === workoutId) setEditing(null);
    dispatch({ type: 'saveStart', id: workoutId });
    setStatus('Saving…');
    let ok = false;
    let message: string;
    try {
      if (scope === 'program' && program) {
        const out = await saveOnlyThisProgram({ programId: program.id, doc });
        ok = out.ok;
        message = out.ok ? `Saved for this program as “${out.name}”. The Library workout didn’t change.` : errorMessage(out.code);
      } else {
        const out = await saveToLibrary(doc);
        ok = out.ok;
        message = out.ok ? `Saved “${doc.name}” in the Library.` : errorMessage(out.code);
      }
    } catch {
      message = errorMessage('workout_save_failed');
    } finally {
      // Always ends the save, so the workout never stays locked.
      dispatch({ type: 'saveEnd', id: workoutId, ok });
      setAsking(null);
    }
    setStatus(message);
    if (ok) startNav(() => router.refresh());
    return ok;
  }

  function onSave(workoutId: string) {
    if (isSaving(state, workoutId)) return;
    setEditing(null);
    // A program week asks every time; picked workouts are Library workouts, so their Save is the Library save.
    if (mode === 'program' && program) setAsking(workoutId);
    else void save(workoutId, 'library');
  }

  const savingAny = dirtyIds.some((id) => isSaving(state, id)) || swapState.saving;
  const unsavedCount = dirtyIds.length + (pendingSwap ? 1 : 0);

  // Save Changes: every changed workout. A program week asks the scope question for each in turn (the same prompt as
  // the per-workout Save); picked workouts are Library workouts, so they save straight away.
  function onSaveAll() {
    const todo = dirtyIds.filter((id) => !isSaving(state, id));
    const swap = pendingSwap !== null && !swapState.saving;
    if (todo.length === 0 && !swap) return;
    setEditing(null);
    if (mode === 'program' && program) {
      // The day swap first (it asks nothing), then the question for each changed workout.
      // A failed day swap stops here: no workout is saved or asked about until the coach tries again.
      if (swap) void saveDaySwap().then((ok) => ok && todo.length > 0 && setAskQueue(todo));
      else setAskQueue(todo);
      return;
    }
    void (async () => {
      let saved = 0;
      let tried = 0;
      for (const id of todo) {
        // Skip one that was discarded, is already saving, or was saved meanwhile; an edit made since the click is saved as it is now.
        const cur = stateRef.current;
        if (cur.drafts[id] === undefined || isSaving(cur, id)) continue;
        tried += 1;
        if (await save(id, 'library')) saved += 1;
      }
      if (tried > 1 || saved < tried) setStatus(saveAllMessage(saved, tried));
    })();
  }
  // The question on screen: the next changed workout in the Save Changes queue (it moves on once that one is saved), else the one asked by its own Save.
  const prompt = (askQueue.length ? nextToAsk(askQueue, dirtyIds).ask : null) ?? asking;

  async function addToDay(day: number, workoutId: string) {
    if (!program) return;
    setAdding(null);
    if (swapTouches(pendingSwap, program.id, week, day)) return setStatus('Save or discard the day swap first.');
    setStatus('Adding…');
    try {
      await addProgramWorkout({ id: crypto.randomUUID(), programId: program.id, week, day, workoutId });
      setStatus(`Added to Day ${day}.`);
      startNav(() => router.refresh());
    } catch {
      setStatus(errorMessage('workout_save_failed'));
    }
  }

  async function duplicateCard(workoutId: string) {
    const base = docs[workoutId];
    if (!base || state.drafts[workoutId] !== undefined) return setStatus('Save or discard the changes to this workout first, then duplicate it.');
    setStatus('Duplicating…');
    try {
      const out = await duplicateWorkout(workoutId);
      if (!out.ok) return setStatus(errorMessage(out.code));
      if (mode === 'picked' && picked.length < pickedMax) {
        setStatus(`Duplicated as “${copyName(base.name)}”.`);
        go(href({ w: [...picked, out.id].join(',') }));
      } else {
        setStatus(`Duplicated as “${copyName(base.name)}” in the Library. Add it to a day with “Add a workout”.`);
      }
    } catch {
      setStatus(errorMessage('workout_copy_failed'));
    }
  }

  function moveRow(fromId: string, toId: string, row: PlannerRow) {
    const from = docOf(fromId);
    const to = docOf(toId);
    if (!from || !to || isSaving(state, fromId) || isSaving(state, toId)) return;
    const out = moveRowToDoc(from, to, row.blockId, row.key, () => crypto.randomUUID());
    if (!out) return setStatus(`${to.name} has no room for another exercise.`);
    dispatch({ type: 'edit', id: fromId, doc: out.from });
    dispatch({ type: 'edit', id: toId, doc: out.to });
    setLastWorkout(toId);
    setStatus(`Moved ${row.name} to ${to.name}.`);
  }

  const pickedSet = new Set(picked);

  // Workouts a missing muscle's exercise can go to: the one edited last first. Adding edits the draft, so coverage updates at once.
  const fillTargets = [...new Set(columns.map((c) => c.workoutId).filter((id): id is string => id !== null))]
    .map((id) => ({ id, name: docOf(id)?.name ?? '' }))
    .filter((t) => t.name !== '' && !isSaving(state, t.id))
    .sort((a, b) => Number(b.id === lastWorkout) - Number(a.id === lastWorkout));
  function addPicked(workoutId: string, pick: ExercisePick) {
    const base = docOf(workoutId);
    if (base) {
      dispatch({ type: 'edit', id: workoutId, doc: addStraightBlock(base, pick, () => crypto.randomUUID()) });
      setStatus(`Added ${pick.name} to ${base.name}.`);
    }
    setFillPick(null);
    setFillGroup(null);
  }

  return (
    <div className={styles.view} aria-busy={navigating || undefined}>
      <section className={styles.programCard} aria-label={mode === 'program' ? 'Program' : 'Picked workouts setup'}>
        {mode === 'program' ? (
          <ProgramControls programs={programs} program={program} week={week} scope={programScope} onGo={go} />
        ) : (
          <div className={styles.pickedHead}>
            <div className={styles.programText}>
              <span className={styles.cardEyebrow}>Compare</span>
              <b className={styles.programName}>Picked workouts</b>
            </div>
            <AddWorkout
              library={library.filter((w) => !pickedSet.has(w.id))}
              full={picked.length >= pickedMax}
              fullHint={`Up to ${pickedMax} workouts. Remove one to add another.`}
              onAdd={(id) => go(href({ w: [...picked, id].join(',') }))}
            />
          </div>
        )}
      </section>
      <div role="group" aria-label={mode === 'program' && program ? 'Analytics scope' : 'Planner sections'} className={cx(styles.seg, styles.tabs)}>
        {mode === 'program' && program ? (
          <>
            <Link
              href={href({ program: program.id, week: String(week) })}
              className={cx(styles.segItem, styles.tabItem)}
              aria-current={programScope === 'week' ? 'page' : undefined}
              data-ph-capture-attribute-label="planner_scope_week"
            >
              This Week
            </Link>
            <Link
              href={href({ program: program.id, week: String(week), scope: 'full' })}
              className={cx(styles.segItem, styles.tabItem)}
              aria-current={programScope === 'full' ? 'page' : undefined}
              data-ph-capture-attribute-label="planner_scope_full"
            >
              Full Program
            </Link>
          </>
        ) : null}
        <button type="button" className={cx(styles.segItem, styles.tabItem, styles.tabButton)} onClick={jumpToOverview} data-ph-capture-attribute-label="planner_analytics">
          Analytics
        </button>
      </div>
      <div className={styles.toolbar}>
        <span className={styles.count}>{plural(columns.filter((c) => c.workoutId !== null).length, 'workout')}</span>
        <div role="group" aria-label="Planner view" className={styles.seg}>
          <Link
            href={href(picked.length ? { w: picked.join(',') } : {})}
            className={styles.segItem}
            aria-current={mode === 'picked' ? 'page' : undefined}
            data-ph-capture-attribute-label="planner_mode_picked"
          >
            Picked
          </Link>
          <Link
            href={href(program ? { program: program.id, week: String(week) } : { mode: 'program' })}
            className={styles.segItem}
            aria-current={mode === 'program' ? 'page' : undefined}
            data-ph-capture-attribute-label="planner_mode_program"
          >
            Program
          </Link>
        </div>
        <div className={styles.toggles}>
          <OptionsMenu
            options={[
              { key: 'repeats', label: 'Mark repeats', on: markRepeats, toggle: () => setMarkRepeats((v) => !v) },
              { key: 'load', label: 'Show load', on: showLoad, toggle: () => setShowLoad((v) => !v) },
              { key: 'anatomy', label: 'Anatomy', on: anatomy, toggle: () => setAnatomy(!anatomy) },
              ...(mode === 'program' ? [{ key: 'rest', label: 'Show rest days', on: showRest, toggle: () => setShowRest((v) => !v) }] : []),
            ]}
          />
          {mode === 'picked' && picked.length > 0 ? (
            <Button variant="secondary" size="compact" onClick={() => go('/planner')}>
              Clear all
            </Button>
          ) : null}
          <Button size="compact" disabled={unsavedCount === 0 || savingAny} onClick={onSaveAll} data-ph-capture-attribute-label="planner_save_all">
            {savingAny ? 'Saving…' : 'Save Changes'}
          </Button>
          <span className={cx(styles.saveState, unsavedCount > 0 && styles.unsaved)}>{unsavedCount > 0 ? 'Unsaved' : 'Saved'}</span>
        </div>
      </div>
      <p role="status" className={styles.status}>
        {status}
      </p>

      {columns.length === 0 ? (
        <p className={styles.empty}>
          {mode === 'picked'
            ? 'Add workouts from the search box to see them side by side.'
            : programs.length === 0
              ? 'You have no programs yet.'
              : 'Pick a program to see one of its weeks, day by day.'}
        </p>
      ) : (
        <CardStrip label={mode === 'program' ? `Week ${week}` : 'Picked workouts'}>
          {columns.filter((c) => showRest || c.workoutId !== null).map((c) =>
            c.workoutId === null ? (
              <RestColumn
                key={c.key}
                day={c.day!}
                adding={adding === c.day}
                library={library}
                onStart={() => (swapTouches(pendingSwap, program?.id, week, c.day) ? setStatus('Save or discard the day swap first.') : setAdding(c.day))}
                onCancel={() => setAdding(null)}
                onAdd={(id) => void addToDay(c.day!, id)}
              />
            ) : (
              <WorkoutColumn
                key={c.key}
                column={c}
                doc={swapDoc !== null && pendingSwap?.kind === 'library' && pendingSwap.slotId === c.key && pendingSwap.week === week ? swapDoc : docOf(c.workoutId)}
                dirty={state.drafts[c.workoutId] !== undefined || swapTouches(pendingSwap, program?.id, week, c.day)}
                locked={isSaving(state, c.workoutId) || (swapDoc !== null && pendingSwap?.kind === 'library' && pendingSwap.slotId === c.key && pendingSwap.week === week)}
                daySwap={
                  mode === 'program' && program && c.day !== null
                    ? {
                        blocked:
                          pendingSwap !== null
                            ? 'Save or discard the day swap first.'
                            : state.drafts[c.workoutId] !== undefined || isSaving(state, c.workoutId)
                              ? 'Save or discard the changes to this workout first.'
                              : null,
                        onOpen: () => {
                          // A blocked pill says why in the status line (read out), not only in its tooltip.
                          const why = pendingSwap !== null ? 'Save or discard the day swap first.' : state.drafts[c.workoutId!] !== undefined ? 'Save or discard the changes to this workout first.' : null;
                          if (why) setStatus(why);
                          else openDayPick({ day: c.day!, slotId: c.key, workoutId: c.workoutId! });
                        },
                      }
                    : null
                }
                units={units}
                repeats={markRepeats ? repeats : null}
                showLoad={showLoad}
                editing={editing?.column === c.key ? editing : null}
                onEdit={(row) => {
                  if (isSaving(state, c.workoutId)) return;
                  setLastWorkout(c.workoutId);
                  setEditing({ column: c.key, workoutId: c.workoutId!, row });
                }}
                onStopEdit={() => setEditing(null)}
                onApply={(next) => dispatch({ type: 'edit', id: c.workoutId!, doc: next })}
                onSwap={(e) => setSwapping(e)}
                onMuscles={(e) => setMuscling(e)}
                others={fillTargets.filter((t) => t.id !== c.workoutId)}
                onMove={(row, toId) => moveRow(c.workoutId!, toId, row)}
                onDuplicate={() => void duplicateCard(c.workoutId!)}
                onRemove={() => go(picked.length > 1 ? href({ w: picked.filter((id) => id !== c.workoutId).join(',') }) : '/planner')}
              />
            ),
          )}
        </CardStrip>
      )}

      {columns.some((c) => c.workoutId) ? (
        <div className={styles.analytics}>
          <ProgramOverview analytics={analytics} scopeLabel={scopeLabel} />
          <MuscleCoverage analytics={analytics} scopeLabel={scopeLabel} onAddFor={setFillGroup} dayOf={dayOf} />
        </div>
      ) : null}

      {unsavedCount > 0 ? (
        <div className={styles.saveBar} role="region" aria-label="Unsaved changes">
          {pendingSwap ? (
            <div className={styles.saveRow}>
              <span className={styles.saveText}>
                <strong>{swapLabel(pendingSwap, week)}</strong> · <span className={styles.unsaved}>{swapState.saving ? 'Saving…' : 'Not saved yet'}</span>
                {pendingSwap.note ? <span className={styles.swapBarNote}>{pendingSwap.note}</span> : null}
              </span>
              <div className={styles.saveActions}>
                <Button
                  variant="secondary"
                  size="compact"
                  aria-label={`Discard day swap, ${swapLabel(pendingSwap, week)}`}
                  aria-disabled={swapState.saving || undefined}
                  onClick={() => {
                    if (swapState.saving) return;
                    dispatchSwap({ type: 'discard' });
                    setStatus('');
                  }}
                >
                  Discard
                </Button>
                <Button
                  size="compact"
                  aria-label={`Save day swap, ${swapLabel(pendingSwap, week)}`}
                  aria-busy={swapState.saving || undefined}
                  aria-disabled={swapState.saving || undefined}
                  onClick={() => void saveDaySwap()}
                  data-ph-capture-attribute-label="planner_day_swap_save"
                >
                  {swapState.saving ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </div>
          ) : null}
          {dirtyIds.map((id) => {
            const saving = isSaving(state, id);
            const name = docOf(id)?.name ?? '';
            return (
              <div key={id} className={styles.saveRow}>
                <span className={styles.saveText}>
                  <strong>{name}</strong> · <span className={styles.unsaved}>{saving ? 'Saving…' : 'Not saved yet'}</span>
                </span>
                <div className={styles.saveActions}>
                  <Button variant="secondary" size="compact" aria-label={`Discard changes to ${name}`} aria-disabled={saving || undefined} onClick={() => !saving && dispatch({ type: 'discard', id })}>
                    Discard
                  </Button>
                  <Button size="compact" aria-label={`Save ${name}`} aria-busy={saving || undefined} aria-disabled={saving || undefined} onClick={() => onSave(id)} data-ph-capture-attribute-label="planner_save">
                    {saving ? 'Saving…' : 'Save'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {muscling ? (
        <MusclesDialog
          exerciseName={muscling.row.name}
          initial={muscleTable[muscling.row.exerciseId] ?? { primary: [], secondary: [] }}
          onClose={() => setMuscling(null)}
          onSave={async (edit) => {
            const res = await saveExerciseMuscles(muscling.row.exerciseId, edit);
            if (!res.ok) return res.code;
            // Every workout shown reads the table, so Overview and Coverage change at once.
            setFetchedMuscles((cur) => ({ ...cur, [muscling.row.exerciseId]: { primary: res.primary, secondary: res.secondary } }));
            setMuscling(null);
            setEditing(null);
            return null;
          }}
        />
      ) : null}

      {swapping ? (
        <ExercisePicker
          title={`Swap ${swapping.row.name}`}
          workspaceId={workspaceId}
          multiple={false}
          exclude={[swapping.row.exerciseId]}
          onClose={() => setSwapping(null)}
          onPick={([pick]: ExercisePick[]) => {
            const base = docOf(swapping.workoutId);
            if (pick && base && !isSaving(state, swapping.workoutId)) {
              dispatch({ type: 'edit', id: swapping.workoutId, doc: replaceExercise(base, swapping.row.blockId, swapping.row.key, pick) });
              setEditing(null);
            }
            setSwapping(null);
          }}
        />
      ) : null}

      {dayPick && program ? (
        <DaySwapDialog
          day={dayPick.day}
          library={library.filter((w) => w.id !== dayPick.workoutId)}
          otherDays={programWeekDays(slots, week).flatMap((daySlots, i) =>
            i + 1 === dayPick.day ? [] : [{ day: i + 1, label: `Day ${i + 1} · ${daySlots.length ? daySlots.map((x) => x.workoutName).join(', ') : 'Rest'}` }],
          )}
          today={todayClients}
          busy={dayPickLoading}
          onPickLibrary={(id, note) => void pickLibraryForDay(dayPick, id, note)}
          onPickDay={(d, note) => pickDayForDay(dayPick, d, note)}
          onClose={() => !dayPickLoading && setDayPick(null)}
        />
      ) : null}

      {fillGroup && !fillPick ? (
        <ExercisePicker
          title={`Add an exercise for ${COVERAGE_GROUP_NAMES[fillGroup]}`}
          workspaceId={workspaceId}
          multiple={false}
          initialMuscles={[COVERAGE_GROUP_CHIP[fillGroup]]}
          onClose={() => setFillGroup(null)}
          onPick={([pick]: ExercisePick[]) => {
            if (!pick) return setFillGroup(null);
            const targets = fillTargets;
            if (targets.length === 1) addPicked(targets[0]!.id, pick);
            else setFillPick(pick);
          }}
        />
      ) : null}

      {fillPick ? (
        <AdaptiveDialog historyId="planner-fill" title={`Add ${fillPick.name} to which workout?`} onClose={() => { setFillPick(null); setFillGroup(null); }}>
          <div className={styles.choices}>
            {fillTargets.map((t, i) => (
              <button key={t.id} type="button" className={cx(styles.choice, i === 0 && styles.choiceDefault)} onClick={() => addPicked(t.id, fillPick)} data-testid={`fill-${t.id}`}>
                <span className={styles.choiceTitle}>{t.name}</span>
              </button>
            ))}
          </div>
        </AdaptiveDialog>
      ) : null}

      {prompt && program ? (
        <SavePrompt
          name={docOf(prompt)?.name ?? ''}
          programName={program.name}
          otherPrograms={otherPrograms[prompt] ?? 0}
          saving={isSaving(state, prompt)}
          onClose={() => {
            if (isSaving(state, prompt)) return;
            setAsking(null);
            setAskQueue([]);
          }}
          onChoose={(scope) => void save(prompt, scope).then(() => setAskQueue((q) => q.filter((id) => id !== prompt)))}
        />
      ) : null}
    </div>
  );
}

/** "Add a workout…": a search box over the Library with the matches listed under it. */
function AddWorkout({
  library,
  full = false,
  fullHint,
  label = 'Add a workout',
  autoFocus = false,
  onAdd,
  onCancel,
}: {
  library: { id: string; name: string }[];
  full?: boolean;
  fullHint?: string;
  label?: string;
  autoFocus?: boolean;
  onAdd: (id: string) => void;
  onCancel?: () => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(autoFocus);
  const listId = useId();
  const hintId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = library.filter((w) => w.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <div ref={wrapRef} className={styles.add}>
      <input
        ref={inputRef}
        type="search"
        className={styles.search}
        placeholder={`${label}…`}
        aria-label={label}
        aria-controls={listId}
        aria-describedby={full ? hintId : undefined}
        aria-disabled={full || undefined}
        readOnly={full}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(!full)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setOpen(false);
            onCancel?.();
          }
        }}
      />
      {full && fullHint ? (
        <span id={hintId} className={styles.hint}>
          {fullHint}
        </span>
      ) : null}
      {open && !full ? (
        <ul id={listId} className={styles.matches} aria-label="Workouts to add">
          {matches.length === 0 ? <li className={styles.noMatch}>No workouts match.</li> : null}
          {matches.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                className={styles.match}
                onClick={() => {
                  setQ('');
                  setOpen(false);
                  onAdd(w.id);
                }}
              >
                {w.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The Program header card: which program, ‹ Week N of M › with the progress bar, and back to the program page. */
function ProgramControls({ programs, program, week, scope, onGo }: { programs: PlannerProgram[]; program: PlannerProgram | null; week: number; scope: ProgramScope; onGo: (to: string) => void }) {
  const pickId = useId();
  const pct = program ? Number(((week / program.weeks) * 100).toFixed(1)) : 0;
  return (
    <div className={styles.programControls}>
      <div className={styles.programText}>
        <label htmlFor={pickId} className={styles.cardEyebrow}>
          Program
        </label>
        <select
          id={pickId}
          className={styles.select}
          value={program?.id ?? ''}
          onChange={(e) => onGo(e.target.value ? href({ program: e.target.value, week: '1' }) : href({ mode: 'program' }))}
        >
          <option value="">Pick a program…</option>
          {programs.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {program ? (
        <>
          <div className={styles.weekStep}>
            <Button
              variant="secondary"
              size="compact"
              aria-label="Previous week"
              aria-disabled={week <= 1 || undefined}
              onClick={() => week > 1 && onGo(href({ program: program.id, week: String(week - 1), ...scopeQuery(scope) }))}
            >
              ‹
            </Button>
            <span className={styles.weekText}>
              <b className={styles.weekLabel}>
                Week {week} of {program.weeks}
              </b>
            </span>
            <Button
              variant="secondary"
              size="compact"
              aria-label="Next week"
              aria-disabled={week >= program.weeks || undefined}
              onClick={() => week < program.weeks && onGo(href({ program: program.id, week: String(week + 1), ...scopeQuery(scope) }))}
            >
              ›
            </Button>
          </div>
          <ProgressRing percent={pct} size={56} label={`${pct}% complete`}>
            <span className={styles.ringPct}>{Math.round(pct)}%</span>
          </ProgressRing>
          <ButtonLink href={`/programs/${program.id}?week=${week}`} variant="quiet" size="compact" className={styles.backLink}>
            Back to program
          </ButtonLink>
        </>
      ) : null}
    </div>
  );
}

/** A rest day of the week: "+ Add workout" puts a Library workout on it (the program page's own add). */
function RestColumn({ day, adding, library, onStart, onCancel, onAdd }: { day: number; adding: boolean; library: { id: string; name: string }[]; onStart: () => void; onCancel: () => void; onAdd: (id: string) => void }) {
  // A rest day is a slim tab between the workout cards; adding a workout opens it to a full card.
  if (!adding) {
    return (
      <section className={cx(styles.column, styles.restColumn, styles.restTab)} aria-label="Rest">
        <button type="button" className={styles.restTabButton} aria-label={`Add a workout to Day ${day}`} onClick={onStart} data-ph-capture-attribute-label="planner_add_to_day">
          <span className={styles.restTabLabel}>Day {day} · Rest</span>
          <span className={styles.restTabPlus} aria-hidden="true">+</span>
        </button>
      </section>
    );
  }
  return (
    <section className={cx(styles.column, styles.restColumn)} aria-label="Rest">
      <header className={styles.columnHead}>
        <span className={styles.dayLabel}>Day {day}</span>
        <h2 className={styles.columnTitle}>Rest</h2>
      </header>
      <div className={styles.restBody}>
        <AddWorkout library={library} label={`Add a workout to Day ${day}`} autoFocus onAdd={onAdd} onCancel={onCancel} />
      </div>
    </section>
  );
}

function WorkoutColumn({
  column,
  doc,
  dirty,
  locked,
  units,
  repeats,
  showLoad,
  editing,
  onEdit,
  onStopEdit,
  onApply,
  onSwap,
  onMuscles,
  onRemove,
  others,
  onMove,
  onDuplicate,
  daySwap,
}: {
  column: Column;
  doc: WorkoutDoc | null;
  dirty: boolean;
  locked: boolean;
  units: UnitsLike;
  repeats: Set<string> | null;
  showLoad: boolean;
  editing: Editing | null;
  onEdit: (row: PlannerRow) => void;
  onStopEdit: () => void;
  onApply: (next: WorkoutDoc) => void;
  onSwap: (e: Editing) => void;
  onMuscles: (e: Editing) => void;
  onRemove: () => void;
  /** The other workouts on screen a row can move to. */
  others: { id: string; name: string }[];
  onMove: (row: PlannerRow, toId: string) => void;
  onDuplicate: () => void;
  /** Program days: the Swap pill, or why it can't be used now (null = it can). */
  daySwap: { blocked: string | null; onOpen: () => void } | null;
}) {
  const titleId = useId();
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [details, setDetails] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  if (!doc) return null;
  const col = plannerColumn(doc, units);
  const totalRows = col.sections.reduce((n, s) => n + s.rows.length, 0);
  // A long day shows its first rows; "+N more exercises" opens the rest (an exercise being edited is never hidden).
  const limit = showAll || editing ? Infinity : ROWS_SHOWN;
  const starts = col.sections.map((_, i) => col.sections.slice(0, i).reduce((n, x) => n + x.rows.length, 0));
  return (
    <section className={styles.column} aria-labelledby={titleId} aria-busy={locked || undefined}>
      <header className={styles.columnHead}>
        {column.day !== null ? (
          <div className={styles.dayRow}>
            <span className={styles.dayLabel}>Day {column.day}</span>
            {daySwap ? (
              <button
                type="button"
                className={styles.swapPill}
                aria-label={`Swap Day ${column.day} workout`}
                aria-disabled={daySwap.blocked !== null || locked || undefined}
                title={daySwap.blocked ?? undefined}
                onClick={() => !locked && daySwap.onOpen()}
                data-ph-capture-attribute-label="planner_day_swap"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 8h14l-3-3M20 16H6l3 3" />
                </svg>
                Swap
              </button>
            ) : null}
          </div>
        ) : null}
        {renaming !== null ? (
          <div className={styles.renameBox}>
            <input
              className={styles.renameInput}
              aria-label="Workout name"
              value={renaming}
              maxLength={100}
              autoFocus
              onChange={(e) => setRenaming(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setRenaming(null);
                if (e.key === 'Enter') {
                  onApply(renameDoc(doc, renaming));
                  setRenaming(null);
                }
              }}
              onBlur={() => {
                if (renaming !== null) onApply(renameDoc(doc, renaming));
                setRenaming(null);
              }}
            />
          </div>
        ) : (
          <h2 id={titleId} className={styles.columnTitle}>
            {doc.name}
          </h2>
        )}
        <span className={styles.meta}>
          {plural(col.exercises, 'exercise')} · {col.sets} {col.sets === '1' ? 'set' : 'sets'}
          {dirty ? <span className={styles.unsaved}> · Not saved</span> : null}
        </span>
        <ActionMenu
          label={`${doc.name} actions`}
          items={[
            { label: 'Rename', disabled: locked, onSelect: () => setRenaming(doc.name) },
            { label: dirty ? 'Duplicate workout (save or discard changes first)' : 'Duplicate workout', disabled: locked || dirty, onSelect: onDuplicate },
            ...(col.sections.some((s) => s.name)
              ? [closed.size > 0 ? { label: 'Expand all sections', onSelect: () => setClosed(new Set()) } : { label: 'Collapse all sections', onSelect: () => setClosed(new Set(col.sections.filter((s) => s.name).map((s) => s.key))) }]
              : []),
            ...(column.removable ? [{ label: 'Remove from view', onSelect: onRemove }] : []),
          ]}
        />
      </header>
      {col.sections.map((s, si) => {
        const first = starts[si]!;
        if (first >= limit) return null;
        const rows = s.rows.slice(0, Math.max(0, limit - first));
        return (
        <div key={s.key} role="group" aria-label={s.name ?? undefined}>
          {s.name ? (
            <button
              type="button"
              className={styles.sectionToggle}
              aria-expanded={!closed.has(s.key)}
              onClick={() => setClosed((cur) => new Set(cur.has(s.key) ? [...cur].filter((k) => k !== s.key) : [...cur, s.key]))}
            >
              <span>{s.name} · {s.rows.length}</span>
              <span aria-hidden="true">{closed.has(s.key) ? '▸' : '▾'}</span>
            </button>
          ) : null}
          <ul className={styles.rows} hidden={s.name !== null && closed.has(s.key)}>
            {rows.map((r) => {
              const repeated = repeats?.has(r.exerciseId) ?? false;
              if (editing?.row.key === r.key && !locked) {
                return (
                  <li key={r.key} className={styles.editRow}>
                    <RowEditor
                      row={r}
                      doc={doc}
                      units={units}
                      onApply={(next) => {
                        onApply(next);
                        onStopEdit();
                      }}
                      onCancel={onStopEdit}
                      onSwap={() => onSwap(editing)}
                      onMuscles={() => onMuscles(editing)}
                    />
                  </li>
                );
              }
              return (
                <li key={r.key} className={cx(styles.row, repeated && styles.repeat)}>
                  <div className={styles.rowLine}>
                  <button
                    type="button"
                    className={styles.rowButton}
                    aria-disabled={locked || undefined}
                    onClick={() => onEdit(r)}
                    aria-label={`${r.name}, ${r.prescription}${showLoad && r.load ? `, ${r.load}` : ''}${repeated ? ', also in another column' : ''}. Edit`}
                  >
                    <RowName name={r.name} repeated={repeated} />
                    <span className={styles.rowPrescription}>
                      <strong>{r.prescription}</strong>
                      {showLoad && r.load ? ` · ${r.load}` : ''}
                    </span>
                  </button>
                  <ActionMenu
                    label={`${r.name} actions`}
                    className={cx(styles.menuButton, styles.rowMenuButton)}
                    items={[
                      { label: 'Edit sets and reps', disabled: locked, onSelect: () => onEdit(r) },
                      { label: 'Duplicate', disabled: locked, onSelect: () => onApply(duplicateRow(doc, r.blockId, r.key, () => crypto.randomUUID())) },
                      { label: 'Move up', disabled: locked || shiftRow(doc, r.blockId, -1) === doc, onSelect: () => onApply(shiftRow(doc, r.blockId, -1)) },
                      { label: 'Move down', disabled: locked || shiftRow(doc, r.blockId, 1) === doc, onSelect: () => onApply(shiftRow(doc, r.blockId, 1)) },
                      ...others.map((o) => ({ label: `Move to ${o.name}`, disabled: locked, onSelect: () => onMove(r, o.id) })),
                      { label: details === r.key ? 'Hide details' : 'Details', onSelect: () => setDetails(details === r.key ? null : r.key) },
                      { label: 'Delete', danger: true, disabled: locked, onSelect: () => onApply(removeExercise(doc, r.blockId, r.key)) },
                    ]}
                  />
                  </div>
                  {details === r.key ? (
                    <p className={styles.rowDetails}>
                      {r.prescription}
                      {r.load ? ` · ${r.load}` : ''}
                      {r.group ? ` · ${r.group === 'superset' ? 'Superset' : 'Pick one'}` : ''}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
        );
      })}
      {totalRows > ROWS_SHOWN && !editing ? (
        <button type="button" className={styles.moreToggle} aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
          <span>{showAll ? 'Show fewer exercises' : `+${totalRows - ROWS_SHOWN} more ${totalRows - ROWS_SHOWN === 1 ? 'exercise' : 'exercises'}`}</span>
          <span aria-hidden="true">{showAll ? '▴' : '▾'}</span>
        </button>
      ) : null}
    </section>
  );
}

/**
 * The cards in one strip that scrolls sideways by itself (never the page): touch swipe, mouse drag-free wheel/trackpad,
 * keyboard (the region is focusable, arrow keys scroll) and prev/next buttons. Edge fades and a progress bar show there is more.
 */
function CardStrip({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true, progress: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      setEdge({ start: el.scrollLeft <= 1, end: el.scrollLeft >= max - 1, progress: max > 0 ? el.scrollLeft / max : 0 });
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, [children]);

  const scrollable = !(edge.start && edge.end);
  const step = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const card = el.firstElementChild as HTMLElement | null;
    const w = (card?.getBoundingClientRect().width ?? el.clientWidth / 2) + 10;
    el.scrollBy({ left: dir * w, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  return (
    <div className={styles.strip} data-start={edge.start || undefined} data-end={edge.end || undefined}>
      <div ref={ref} className={styles.columns} aria-label={label} role="region" tabIndex={0}>
        {children}
      </div>
      {scrollable ? (
        <div className={styles.stripNav}>
          <button type="button" className={styles.stripArrow} aria-label="Show previous workouts" disabled={edge.start} onClick={() => step(-1)}>
            <span aria-hidden="true">‹</span>
          </button>
          <div className={styles.stripBar} aria-hidden="true">
            <span className={styles.stripThumb} style={{ left: `${edge.progress * 70}%` }} />
          </div>
          <button type="button" className={styles.stripArrow} aria-label="Show next workouts" disabled={edge.end} onClick={() => step(1)}>
            <span aria-hidden="true">›</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** An exercise's name; a repeat's dot is glued to the last word, so it never wraps onto a line of its own. */
function RowName({ name, repeated }: { name: string; repeated: boolean }) {
  if (!repeated) return <span className={styles.rowName}>{name}</span>;
  const cut = name.lastIndexOf(' ');
  return (
    <span className={styles.rowName}>
      {cut > 0 ? `${name.slice(0, cut)} ` : ''}
      <span className={styles.noWrap}>
        {cut > 0 ? name.slice(cut + 1) : name}
        <span className={styles.repeatDot} aria-hidden="true" />
      </span>
    </span>
  );
}

/** The in-place edit of one exercise (mockup): the name with Swap and ×, then one row of sets × reps, load and ✓. */
function RowEditor({ row, doc, units, onApply, onCancel, onSwap, onMuscles }: { row: PlannerRow; doc: WorkoutDoc; units: UnitsLike; onApply: (next: WorkoutDoc) => void; onCancel: () => void; onSwap: () => void; onMuscles: () => void }) {
  const exercise = doc.blocks.find((b) => b.id === row.blockId)?.exercises.find((e) => e.id === row.key);
  const start = exercise ? setsAndRepsOf(exercise, units) : { sets: 1, reps: '', load: '', hasLoad: false };
  const [sets, setSets] = useState(String(start.sets));
  const [reps, setReps] = useState(start.reps);
  const [load, setLoad] = useState(start.load);
  const [tried, setTried] = useState(false);
  const errorId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const unit = weightUnitOf(units);
  useEffect(() => {
    // In view above the phone's tab bar and the save bar (scroll-margin in the CSS), then the first box.
    boxRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    firstRef.current?.focus({ preventScroll: true });
  }, []);
  const error = row.repsEditable ? setsAndRepsError(Number(sets), reps, start.hasLoad ? { text: load, units } : undefined) : null;
  function done() {
    setTried(true);
    if (!row.repsEditable) return onCancel();
    if (error !== null) return;
    onApply(setSetsAndReps(doc, row.blockId, row.key, { sets: Number(sets), reps, ...(start.hasLoad ? { load } : {}) }, () => crypto.randomUUID(), units));
  }
  const invalid = (what: string) => (tried && error?.startsWith(what) ? true : undefined);
  const described = tried && error ? errorId : undefined;
  return (
    <div
      ref={boxRef}
      role="group"
      aria-label={`Edit ${row.name}`}
      className={styles.editor}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCancel();
        }
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          done();
        }
      }}
    >
      <div className={styles.editorHead}>
        <span className={styles.rowName}>{row.name}</span>
        <button type="button" className={styles.textButton} onClick={onSwap} data-ph-capture-attribute-label="planner_swap">
          Swap exercise
        </button>
        <button type="button" className={styles.textButton} onClick={onMuscles} data-ph-capture-attribute-label="planner_muscles">
          Muscles…
        </button>
        <button type="button" className={styles.iconButton} aria-label="Cancel" onClick={onCancel}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className={styles.fields}>
        {row.repsEditable ? (
          <>
            <label className={styles.fieldBox}>
              <span className={styles.fieldLabel}>Sets</span>
              <input ref={firstRef} className={cx(styles.field, styles.fieldSets)} inputMode="numeric" value={sets} onChange={(e) => setSets(e.target.value.replace(/[^0-9]/g, ''))} aria-invalid={invalid('Sets')} aria-describedby={described} />
            </label>
            <span className={styles.times} aria-hidden="true">
              ×
            </span>
            <label className={styles.fieldBox}>
              <span className={styles.fieldLabel}>Reps</span>
              <input className={cx(styles.field, styles.fieldReps)} inputMode="text" value={reps} placeholder="8-10" onChange={(e) => setReps(e.target.value)} aria-invalid={invalid('Reps')} aria-describedby={described} />
            </label>
            {start.hasLoad ? (
              <label className={styles.fieldBox}>
                <span className={styles.fieldLabel}>{unit}</span>
                <input className={cx(styles.field, styles.fieldLoad)} aria-label={`Load (${unit})`} inputMode="decimal" value={load} placeholder="—" onChange={(e) => setLoad(e.target.value)} aria-invalid={invalid('Load')} aria-describedby={described} />
              </label>
            ) : null}
          </>
        ) : (
          <span className={styles.rowPrescription}>{row.prescription}</span>
        )}
        {row.repsEditable ? (
          <button type="button" className={cx(styles.iconButton, styles.okButton)} aria-label="Done" onClick={done}>
            <span aria-hidden="true">✓</span>
          </button>
        ) : null}
      </div>
      {tried && error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * On every Save in a program week: two equal cards, "Only this program" first (the default and focus), and "Also
 * update the Library workout" saying how many other programs it changes. Taps while saving do nothing.
 */
function SavePrompt({
  name,
  programName,
  otherPrograms,
  saving,
  onClose,
  onChoose,
}: {
  name: string;
  programName: string;
  otherPrograms: number;
  saving: boolean;
  onClose: () => void;
  onChoose: (scope: Scope) => void;
}) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    firstRef.current?.focus();
  }, []);
  const copy = isProgramCopy(name, programName) ? name : programCopyName(name, programName);
  const choose = (scope: Scope) => {
    if (!saving) onChoose(scope);
  };
  return (
    <AdaptiveDialog
      historyId="planner-save"
      title={`Save changes to “${name}”?`}
      onClose={onClose}
      busy={saving}
      footer={
        <Button variant="secondary" onClick={onClose} aria-disabled={saving || undefined}>
          Keep editing
        </Button>
      }
    >
      <div className={styles.choices} aria-busy={saving || undefined}>
        <button ref={firstRef} type="button" className={cx(styles.choice, styles.choiceDefault)} aria-disabled={saving || undefined} onClick={() => choose('program')} data-ph-capture-attribute-label="planner_save_program">
          <span className={styles.choiceTitle}>Only this program</span>
          <span className={styles.choiceSub}>
            The days in {programName} that use it get these changes, as “{copy}”. The Library workout stays as it is.
          </span>
        </button>
        <button type="button" className={styles.choice} aria-disabled={saving || undefined} onClick={() => choose('library')} data-ph-capture-attribute-label="planner_save_library">
          <span className={styles.choiceTitle}>Also update the Library workout</span>
          <span className={styles.choiceSub}>
            Changes “{name}” in your Library.{' '}
            {otherPrograms > 0 ? <strong>Also changes {plural(otherPrograms, 'other program')}.</strong> : 'No other program uses it.'}
          </span>
        </button>
      </div>
      {saving ? <p className={styles.hint}>Saving…</p> : null}
    </AdaptiveDialog>
  );
}
