'use client';

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PROGRAM_WEEKS_MAX, copySlotTo, copyWeek, errorMessage, type PlanCell, type UnitsLike } from '@caltracker/shared';
import { ReloadButton } from '@/components/reload-button';
import { Button, ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { STALE_DEPLOY_MESSAGE, failureMessage } from '@/lib/action-errors';
import { addProgramWorkout, copyProgramWeek, moveProgramWorkout, removeProgramWorkout, setProgramDayAlternates, updateProgram, type RemovedSlot } from '../actions';
import { dayAlternates, replaceDayAlternates, sameEveryWeek, type Alternate } from './alternates';
import { AutoProgressionPanel } from './auto-progression-panel';
import { CopyWeekDialog } from './copy-week-dialog';
import {
  DUPLICATE_NOTE,
  assignedNote,
  DAYS,
  cellLabel,
  cellsLabel,
  chipDomId,
  copyWeekButtonDomId,
  focusSoon,
  libraryItemDomId,
} from './grid-ids';
import { LibraryPanel } from './library-panel';
import { LiveSyncPanel } from './live-sync-panel';
import type { LiveSyncState } from '@/lib/live-sync';
import { MoveSlotDialog } from './move-slot-dialog';
import { ProgramDetails } from './program-details';
import { WorkoutPicker } from './workout-picker';
import { UNDO_SECONDS, removedMessage, restoreSlot, slotToRestore, undoFailedMessage } from './undo-remove';
import type { ExercisePrefs, WorkoutHints } from '@caltracker/shared';
import { SlotSummary } from './slot-summary';
import { usePhone } from './use-phone';
import { WorkoutSheet, type SheetSaved, type SheetTarget } from './workout-sheet';
import styles from '../programs.module.css';
import { replaceParam } from '@/lib/url-state';
import { programWorkoutSaved } from '@/lib/analytics/client';
import { useBackLayer } from '@/lib/open-layer';

export type Slot = { id: string; week: number; day: number; position: number; workoutId: string; workoutName: string };
export type LibraryWorkout = { id: string; name: string };
export type Program = { id: string; name: string; description: string | null; weeks: number };

/** What is being dragged: a library workout (adds a slot) or an existing slot (moves it). */
export type DragData = { kind: 'library'; workout: LibraryWorkout } | { kind: 'slot'; slot: Slot };
type DropData = { week: number; day: number };

const cellId = (week: number, day: number) => `cell-${week}-${day}`;
/** DOM ids, so focus can land somewhere sensible after a chip moves or disappears. */
const addButtonDomId = (week: number, day: number) => `program-add-${week}-${day}`;
/** ?week= as a week number (1 when missing or not a number; a week past the end shows the last one). */
const weekFromParam = (raw: string | null) => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
};
const weekTabDomId = (week: number) => `program-week-tab-${week}`;
/** A click this soon after a drag ended belongs to the drag, not a tap. */
const DRAG_CLICK_MS = 400;
/** The clock, for the drag-then-click check (only read in event handlers). */
const now = () => Date.now();
const SAVE_ERROR = "Couldn't save that change, so it was undone. Please try again.";
const LOCKED_MESSAGE = 'That week is still being copied. Try again in a moment.';

// Pointer first (exact for the mouse); the keyboard sensor has no pointer, so fall back to overlap.
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : rectIntersection(args);
};

const dragName = (data: unknown) => {
  const d = data as DragData | undefined;
  return d?.kind === 'library' ? d.workout.name : d?.kind === 'slot' ? d.slot.workoutName : 'workout';
};
const dropName = (data: unknown) => {
  const d = data as DropData | undefined;
  return d ? cellLabel(d.week, d.day) : 'nowhere';
};
const announcements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${dragName(active.data.current)}.`,
  onDragOver: ({ active, over }) =>
    over ? `${dragName(active.data.current)} is over ${dropName(over.data.current)}.` : `${dragName(active.data.current)} is not over a day.`,
  onDragEnd: ({ active, over }) =>
    over ? `Dropped ${dragName(active.data.current)} on ${dropName(over.data.current)}.` : `${dragName(active.data.current)} was put back.`,
  onDragCancel: ({ active }) => `Cancelled. ${dragName(active.data.current)} was put back.`,
};

const nextPosition = (slots: Slot[], week: number, day: number, ignoreId?: string) =>
  slots.reduce((max, s) => (s.week === week && s.day === day && s.id !== ignoreId ? Math.max(max, s.position + 1) : max), 0);

/**
 * The program builder: rows are weeks, columns are "Day 1" to "Day 7" counted from the start date the program is
 * assigned with. On a phone it is one week at a time instead (week tabs), with the seven days listed down the page, and
 * the program's settings fold away below the plan. Drag library workouts onto days and chips between days (a long press
 * on a touch screen, so a swipe still scrolls), or tap: a Library workout asks which day, each day has a "+" button and
 * each chip a menu (Copy to…, Move to…, Remove). Slot changes show at once and are undone, with a message, if saving
 * fails.
 */
export function ProgramGrid({
  program,
  initialSlots,
  initialAlternates = [],
  library,
  justCopied = false,
  liveSync,
  autoProgression,
  hints,
  units,
  workspaceId,
  exercisePrefs,
}: {
  program: Program;
  /** The program's Auto progression switch, as loaded. */
  autoProgression: boolean;
  /** The coach's units, for the summary card and the workout editor. */
  units: UnitsLike;
  /** The coach's workspace (from requireCoach), for the editor's exercise picker. */
  workspaceId: string;
  /** The workspace's remembered measurements and Each side per exercise, for the workout editor. */
  exercisePrefs: Record<string, ExercisePrefs>;
  initialSlots: Slot[];
  /** Workout swap: the program's alternate workouts per day, as loaded. */
  initialAlternates?: Alternate[];
  library: LibraryWorkout[];
  /** The program's Live Sync switch and status, as loaded. */
  liveSync: LiveSyncState;
  /** Opened right after "Duplicate" (?copied=1): say once what the copy shares with the original. */
  justCopied?: boolean;
  /** The coach's Recent and Most used workouts, at the top of the day "+" picker. */
  hints?: WorkoutHints;
}) {
  const [slots, setSlots] = useState(initialSlots);
  // The latest slots, for Undo, which runs after the removal has finished saving.
  const slotsRef = useRef(slots);
  useEffect(() => {
    slotsRef.current = slots;
  }, [slots]);
  const [alternates, setAlternates] = useState(initialAlternates);
  const [weeks, setWeeks] = useState(program.weeks);
  const [picker, setPicker] = useState<DropData | null>(null);
  const [moving, setMoving] = useState<Slot | null>(null);
  const [copyingSlot, setCopyingSlot] = useState<Slot | null>(null);
  const [adding, setAdding] = useState<LibraryWorkout | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The week shown on a phone (week tabs), kept in the address (?week=) so Back from a workout or a reload keeps it.
  const tab = weekFromParam(useSearchParams().get('week'));
  const setTab = (next: number | ((current: number) => number)) => {
    const value = typeof next === 'function' ? next(weekFromParam(new URLSearchParams(window.location.search).get('week'))) : next;
    replaceParam('week', String(value), '1');
  };
  const phone = usePhone();
  const lastDragEnd = useRef(0);
  const justDragged = () => now() - lastDragEnd.current < DRAG_CLICK_MS;
  const [viewing, setViewing] = useState<Slot | null>(null);
  const [sheet, setSheetState] = useState<SheetTarget | null>(null);
  // Opening the editor clears any message, so an old one isn't left behind the sheet.
  const setSheet = (target: SheetTarget | null) => {
    if (target) setToast(null);
    setSheetState(target);
  };
  const router = useRouter();
  const [copying, setCopying] = useState<number | null>(null);
  // Weeks a copy is still saving (a week may appear once per copy in flight).
  const [locked, setLocked] = useState<number[]>([]);
  const [dragging, setDragging] = useState<DragData | null>(null);
  const [inFlight, setInFlight] = useState(0);
  const [savedOnce, setSavedOnce] = useState(false);
  // Each saved change bumps this, so the Live Sync status line asks for the new sync time.
  const [saves, setSaves] = useState(0);
  const [live, setLive] = useState(liveSync.on);
  const markSaved = () => {
    setSavedOnce(true);
    setSaves((n) => n + 1);
  };
  const [toast, setToast] = useState<string | null>(justCopied ? `Copied. ${DUPLICATE_NOTE}` : null);
  // The bar that offers Undo for 5 seconds after a removal: the slot it shows, and the removal's save, which gives the
  // row the database really deleted (null: nothing to put back).
  const [undoBar, setUndoBar] = useState<{ slot: Slot; saving: Promise<Slot | null> } | null>(null);
  // The bar waits while the pointer or focus is on it, then goes 3 seconds after (the same as the form's UndoToast).
  // Kept apart, so the pointer leaving doesn't close the bar while the keyboard is still on Undo (and the other way round).
  const [barHovered, setBarHovered] = useState(false);
  const [barFocused, setBarFocused] = useState(false);
  const barHeld = barHovered || barFocused;
  const [barLeft, setBarLeft] = useState(false);
  const [addingWeek, setAddingWeek] = useState(false);
  // The details as last saved, so "+ Add week" doesn't save half-typed edits.
  const savedDetails = useRef({ name: program.name, description: program.description });
  const [savedName, setSavedName] = useState(program.name);
  const dndId = useId();

  const sensors = useSensors(
    // Mouse: a drag starts after 4 px, so a plain click still taps. Touch: a long press picks a workout up, so a swipe
    // that starts on a chip or a Library workout scrolls the page (same as the client calendar).
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  useEffect(() => {
    // Drop ?copied=1, so a reload doesn't say it again.
    const url = new URL(window.location.href);
    if (url.searchParams.has('copied')) {
      url.searchParams.delete('copied');
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);

  useEffect(() => {
    // The reload prompt stays until the coach acts on it.
    if (!toast || toast === STALE_DEPLOY_MESSAGE) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!undoBar || barHeld) return;
    const timer = setTimeout(() => setUndoBar(null), (barLeft ? 3 : UNDO_SECONDS) * 1000);
    return () => clearTimeout(timer);
  }, [undoBar, barHeld, barLeft]);

  // Any message replaces the Undo bar.
  if (toast && undoBar) setUndoBar(null);

  /** Show the change now; save it; undo it and say so if saving fails. Resolves true once saved, false if it was undone. */
  function optimistic(
    apply: (s: Slot[]) => Slot[],
    save: () => Promise<unknown>,
    undo: (s: Slot[]) => Slot[],
    failText = SAVE_ERROR,
  ): Promise<boolean> {
    setSlots(apply);
    setInFlight((n) => n + 1);
    return save()
      .then(() => {
        markSaved();
        return true;
      })
      .catch((e: unknown) => {
        setSlots(undo);
        setToast(failureMessage(e, failText));
        return false;
      })
      .finally(() => setInFlight((n) => n - 1));
  }

  /**
   * Workout swap: a day's alternates become `workouts` (or that day's in every week): shown at once, saved in one call,
   * and undone with a message if saving fails.
   */
  function saveAlternates(week: number, day: number, workouts: LibraryWorkout[], everyWeek: boolean) {
    const before = alternates;
    setAlternates((list) => replaceDayAlternates(list, { week, day, everyWeek, weeks, workouts }));
    setInFlight((n) => n + 1);
    setProgramDayAlternates({ programId: program.id, week, day, workoutIds: workouts.map((w) => w.id), everyWeek })
      .then(markSaved)
      .catch((e: unknown) => {
        setAlternates(before);
        setToast(failureMessage(e, SAVE_ERROR));
      })
      .finally(() => setInFlight((n) => n - 1));
  }

  function addSlot(workout: LibraryWorkout, week: number, day: number) {
    if (isLocked(week)) return;
    const slot: Slot = {
      id: crypto.randomUUID(),
      week,
      day,
      position: nextPosition(slots, week, day),
      workoutId: workout.id,
      workoutName: workout.name,
    };
    void optimistic(
      (s) => [...s, slot],
      () =>
        addProgramWorkout({ id: slot.id, programId: program.id, week, day, workoutId: workout.id }).then(() => {
          // A new program counts as built once its first workout is saved.
          programWorkoutSaved(program.id);
        }),
      (s) => s.filter((x) => x.id !== slot.id),
    );
  }

  function moveSlot(slot: Slot, week: number, day: number) {
    if (slot.week === week && slot.day === day) return;
    if (isLocked(slot.week, week)) return;
    const position = nextPosition(slots, week, day, slot.id);
    const before = { week: slot.week, day: slot.day, position: slot.position };
    void optimistic(
      (s) => s.map((x) => (x.id === slot.id ? { ...x, week, day, position } : x)),
      () => moveProgramWorkout({ id: slot.id, week, day, position }),
      (s) => s.map((x) => (x.id === slot.id ? { ...x, ...before } : x)),
    );
  }

  /**
   * "Copy to…": the same workout on each picked day, as new slots (like a week copy, they share the workout, so no new
   * workout is made). Shown at once; any day that fails to save is taken off again, with a message.
   */
  function copySlot(slot: Slot, cells: PlanCell[]) {
    if (isLocked(...cells.map((c) => c.week))) return;
    const { added, targets } = copySlotTo(slots, slot, cells, weeks, () => crypto.randomUUID());
    if (added.length === 0) return;
    setSlots((s) => [...s, ...added]);
    setInFlight((n) => n + 1);
    void Promise.allSettled(
      added.map((a) => addProgramWorkout({ id: a.id, programId: program.id, week: a.week, day: a.day, workoutId: a.workoutId })),
    )
      .then((results) => {
        const failedIds = new Set(added.filter((_, i) => results[i]?.status === 'rejected').map((a) => a.id));
        if (failedIds.size === 0) {
          markSaved();
          setToast(`Copied “${slot.workoutName}” to ${cellsLabel(targets)}. ${assignedNote(live)}`);
          return;
        }
        setSlots((s) => s.filter((x) => !failedIds.has(x.id)));
        const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (failedIds.size === added.length) {
          setToast(failureMessage(rejected?.reason, `Couldn't copy “${slot.workoutName}”, so nothing changed. Please try again.`));
          return;
        }
        markSaved();
        const failed = added.filter((a) => failedIds.has(a.id));
        setToast(`Couldn't copy “${slot.workoutName}” to ${cellsLabel(failed)}. The other days were saved. Please try those again.`);
      })
      .finally(() => setInFlight((n) => n - 1));
  }

  function removeSlot(slot: Slot) {
    if (isLocked(slot.week)) return;
    const result: { row: RemovedSlot | null } = { row: null };
    const saving = optimistic(
      (s) => s.filter((x) => x.id !== slot.id),
      () =>
        removeProgramWorkout(slot.id).then((row) => {
          result.row = row;
        }),
      (s) => (s.some((x) => x.id === slot.id) ? s : [...s, slot]),
    ).then((saved) => (saved ? slotToRestore(slot, result.row) : null));
    // The bar shows at once from the page's copy; once saved, its words and the place Undo restores to follow the row
    // the database deleted. Nothing deleted (already gone elsewhere) or not saved: no bar.
    setToast(null);
    setBarHovered(false);
    setBarFocused(false);
    setBarLeft(false);
    setUndoBar({ slot, saving });
    void saving.then((restore) => {
      setUndoBar((u) => (u?.slot.id === slot.id ? (restore ? { ...u, slot: restore } : null) : u));
    });
  }

  /** Undo: wait for the removal to finish saving, then add the same slot back in its week, day and place. */
  function undoRemove() {
    const bar = undoBar;
    if (!bar) return;
    setUndoBar(null);
    void bar.saving.then((restore) => {
      // Null: nothing to put back (not saved, so already back, or already gone elsewhere). A chip with this id means
      // Undo already ran.
      if (!restore || slotsRef.current.some((x) => x.id === restore.id) || isLocked(restore.week)) return;
      void optimistic(
        (s) => restoreSlot(s, restore),
        () =>
          addProgramWorkout({ id: restore.id, programId: program.id, week: restore.week, day: restore.day, workoutId: restore.workoutId, position: restore.position }),
        (s) => s.filter((x) => x.id !== restore.id),
        undoFailedMessage(restore.workoutName),
      );
    });
  }

  /**
   * Copy a week onto other weeks (replacing them): shown at once and saved in one call with the ids shown here, so
   * the grid and the database agree. While it saves, the weeks involved are locked (no adds, moves or removals), so
   * nothing in them can be lost when the saved slots come back. Undone, with a message, if saving fails.
   */
  function copyWeekTo(from: number, toWeeks: number[]) {
    const plan = copyWeek(slots, { from, to: toWeeks, weeks }, () => crypto.randomUUID());
    if (plan.weeks.length === 0 || plan.added.length === 0) return;
    const addedIds = new Set(plan.added.map((s) => s.id));
    const names = new Map(plan.added.map((s) => [s.workoutId, s.workoutName]));
    const without = (s: Slot[]) => s.filter((x) => !addedIds.has(x.id));
    const undo = () => setSlots((s) => [...without(s), ...plan.removed.filter((r) => !s.some((x) => x.id === r.id))]);
    const lock = [from, ...plan.weeks];
    setSlots((s) => [...s.filter((x) => !plan.weeks.includes(x.week)), ...plan.added]);
    setLocked((l) => [...l, ...lock]);
    setInFlight((n) => n + 1);
    const done = plan.weeks.length === 1 ? `week ${plan.weeks[0]}` : `weeks ${plan.weeks[0]} to ${plan.weeks[plan.weeks.length - 1]}`;
    copyProgramWeek({ programId: program.id, fromWeek: from, toWeeks: plan.weeks, ids: plan.added.map((s) => s.id) })
      .then((outcome) => {
        if (!outcome.ok) {
          undo();
          setToast(errorMessage(outcome.code));
          return;
        }
        // Same ids as shown; take the saved days and order in case the source week differed from this page.
        const saved = outcome.slots.map((x) => ({ ...x, workoutName: names.get(x.workoutId) ?? '' }));
        setSlots((s) => [...without(s), ...saved]);
        markSaved();
        setToast(`Copied week ${from} to ${done}. ${assignedNote(live)}`);
      })
      .catch((e: unknown) => {
        undo();
        setToast(failureMessage(e, "Couldn't copy the week, so nothing changed. Please try again."));
      })
      .finally(() => {
        setInFlight((n) => n - 1);
        setLocked((l) => {
          const next = [...l];
          for (const w of lock) next.splice(next.indexOf(w), 1);
          return next;
        });
      });
  }

  /** True (and says so) when a week is locked by a copy that is still saving. */
  function isLocked(...weeksTouched: number[]): boolean {
    if (!weeksTouched.some((w) => locked.includes(w))) return false;
    setToast(LOCKED_MESSAGE);
    return true;
  }

  function onDragStart(e: DragStartEvent) {
    setDragging((e.active.data.current as DragData | undefined) ?? null);
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    lastDragEnd.current = now();
    const data = e.active.data.current as DragData | undefined;
    const target = e.over?.data.current as DropData | undefined;
    if (!data || !target) return;
    if (data.kind === 'library') addSlot(data.workout, target.week, target.day);
    else moveSlot(data.slot, target.week, target.day);
  }

  /** After the editor sheet saves: show the result on the plan, and refresh the page's library list. */
  function onSheetSaved(saved: SheetSaved) {
    setSheet(null);
    if (saved.kind === 'new') {
      addSlot({ id: saved.id, name: saved.name }, saved.week, saved.day);
      setToast(`“${saved.name}” is on ${cellLabel(saved.week, saved.day)} and in your Workouts.`);
    } else if (saved.kind === 'everywhere') {
      setSlots((s) => s.map((x) => (x.workoutId === saved.id ? { ...x, workoutName: saved.name } : x)));
      markSaved();
    } else if (saved.kind === 'copy') {
      setSlots((s) => s.map((x) => (x.id === saved.slotId ? { ...x, workoutId: saved.id, workoutName: saved.name } : x)));
      markSaved();
      setToast(`Saved a copy, “${saved.name}”, on this day only.`);
    }
    router.refresh();
  }

  async function addWeek() {
    if (weeks >= PROGRAM_WEEKS_MAX) return;
    const next = weeks + 1;
    setWeeks(next);
    setTab(next);
    setAddingWeek(true);
    try {
      const outcome = await updateProgram(program.id, { ...savedDetails.current, weeks: next });
      if (!outcome.ok) throw new Error(outcome.code);
      markSaved();
    } catch (e) {
      setWeeks(next - 1);
      setTab((t) => Math.min(t, next - 1));
      setToast(failureMessage(e, "Couldn't add a week, so it was undone. Please try again."));
    } finally {
      setAddingWeek(false);
    }
  }

  const sorted = [...slots].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const inCell = (week: number, day: number) => sorted.filter((s) => s.week === week && s.day === day);
  const weekNumbers = Array.from({ length: weeks }, (_, i) => i + 1);
  const status = inFlight > 0 ? 'Saving…' : savedOnce ? 'All changes saved' : '';
  const shownWeek = Math.min(tab, weeks);
  const settingsId = `${dndId}-settings`;
  const dayProps = (w: number, d: number) => ({
    week: w,
    day: d,
    slots: inCell(w, d),
    alternates: dayAlternates(alternates, w, d),
    onAdd: () => setPicker({ week: w, day: d }),
    onOpen: setViewing,
    onMove: setMoving,
    onCopy: setCopyingSlot,
    onRemove: removeSlot,
  });

  // Keep the shown week's tab in view in the sideways-scrolling tab row (only sideways: the page itself stays put).
  useEffect(() => {
    if (!phone) return;
    const el = document.getElementById(weekTabDomId(shownWeek));
    const row = el?.parentElement;
    if (!el || !row) return;
    row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2 });
  }, [phone, shownWeek]);

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const to = e.key === 'Home' ? 1 : e.key === 'End' ? weeks : step ? ((shownWeek - 1 + step + weeks) % weeks) + 1 : null;
    if (to === null) return;
    e.preventDefault();
    setTab(to);
    focusSoon(weekTabDomId(to));
  }

  const addWeekLabel = phone ? '+ Week' : '+ Add week';
  const addWeekButton = (
    <Button variant="secondary" size={phone ? 'compact' : 'regular'} onClick={() => void addWeek()} pending={addingWeek} disabled={weeks >= PROGRAM_WEEKS_MAX} data-ph-capture-attribute-label="program_add_week">
      {addWeekLabel}
    </Button>
  );

  return (
    <div className={styles.builder}>
      {/* The plan comes first; these fold away below it on every size (CSS order). */}
      <section className={styles.settings} data-open={settingsOpen} aria-label="Program settings">
        <button
          type="button"
          className={styles.settingsToggle}
          aria-expanded={settingsOpen}
          aria-controls={settingsId}
          onClick={(e) => {
            const toggle = e.currentTarget;
            const opening = !settingsOpen;
            setSettingsOpen(opening);
            // They open below the plan, often at the bottom of the screen: bring them into view.
            if (opening) requestAnimationFrame(() => toggle.scrollIntoView({ block: 'start' }));
          }}
        >
          Program settings <span aria-hidden="true">{settingsOpen ? '▴' : '▾'}</span>
        </button>
        <div id={settingsId} className={styles.settingsBody}>
          <AutoProgressionPanel key={`ap-${program.id}`} programId={program.id} initial={autoProgression} />
          <LiveSyncPanel programId={program.id} initial={liveSync} refreshKey={saves} onChange={setLive} />
          <ProgramDetails
            program={program}
            weeks={weeks}
            onSaved={(details, newWeeks, removed, expected) => {
              savedDetails.current = details;
              setSavedName(details.name);
              setWeeks(newWeeks);
              setSlots((s) => s.filter((x) => x.week <= newWeeks));
              markSaved();
              if (removed !== expected) {
                setToast(`${removed === 1 ? '1 workout was' : `${removed} workouts were`} removed from the weeks you cut.`);
              }
            }}
          />
        </div>
      </section>

      <p role="status" className={styles.status}>
        {status}
      </p>

      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={collision}
        accessibility={{ announcements }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setDragging(null);
          lastDragEnd.current = now();
        }}
      >
        <div className={styles.workspace}>
          <section className={styles.gridSection} aria-labelledby={`${dndId}-grid`}>
            <h2 id={`${dndId}-grid`} className={styles.sectionHeading}>Weekly plan</h2>
            <p className={styles.caption}>Day 1 is the start date you pick when you assign the program.</p>
            {phone ? (
              <>
                <div className={styles.weekBar}>
                  <div role="tablist" aria-label="Program week" className={styles.weekTabs} onKeyDown={onTabKey}>
                    {weekNumbers.map((w) => (
                      <button
                        key={w}
                        type="button"
                        role="tab"
                        id={weekTabDomId(w)}
                        aria-selected={w === shownWeek}
                        aria-controls={`${dndId}-week`}
                        tabIndex={w === shownWeek ? 0 : -1}
                        className={styles.weekTab}
                        onClick={() => setTab(w)}
                      >
                        Week {w}
                      </button>
                    ))}
                  </div>
                  <div className={styles.weekActions}>
                    {addWeekButton}
                    <Button
                      variant="secondary"
                      size="compact"
                      id={copyWeekButtonDomId(shownWeek)}
                      aria-label={`Copy week ${shownWeek}`}
                      data-ph-capture-attribute-label="program_copy_week"
                      onClick={() => setCopying(shownWeek)}
                    >
                      Copy week
                    </Button>
                    <ButtonLink
                      variant="secondary"
                      size="compact"
                      href={`/planner?program=${program.id}&week=${shownWeek}`}
                      aria-label={`Open week ${shownWeek} in Planner`}
                      data-ph-capture-attribute-label="program_open_planner"
                    >
                      Planner ›
                    </ButtonLink>
                  </div>
                </div>
                <div role="tabpanel" id={`${dndId}-week`} aria-labelledby={weekTabDomId(shownWeek)} className={styles.dayList}>
                  {DAYS.map((d) => (
                    <DayCell key={`${shownWeek}-${d}`} layout="list" {...dayProps(shownWeek, d)} />
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className={styles.gridScroll}>
                  <table className={styles.grid} aria-label="Program weeks">
                    <thead>
                      <tr>
                        <th scope="col" className={styles.weekHead}>
                          <span className={styles.visuallyHidden}>Week</span>
                        </th>
                        {DAYS.map((d) => (
                          <th key={d} scope="col">Day {d}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {weekNumbers.map((w) => (
                        <tr key={w}>
                          <th scope="row" className={styles.weekHead}>
                            Week {w}
                            <div>
                              <button
                                type="button"
                                id={copyWeekButtonDomId(w)}
                                className={styles.smallButton}
                                aria-label={`Copy week ${w}`}
                                data-ph-capture-attribute-label="program_copy_week"
                                onClick={() => setCopying(w)}
                              >
                                Copy week
                              </button>
                              <Link
                                href={`/planner?program=${program.id}&week=${w}`}
                                className={cx(styles.smallButton, styles.plannerLink)}
                                aria-label={`Open week ${w} in Planner`}
                                data-ph-capture-attribute-label="program_open_planner"
                              >
                                Planner ›
                              </Link>
                            </div>
                          </th>
                          {DAYS.map((d) => (
                            <td key={d}>
                              <DayCell layout="grid" {...dayProps(w, d)} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className={styles.addWeekRow}>{addWeekButton}</div>
              </>
            )}
          </section>

          <LibraryPanel library={library} onPick={setAdding} justDragged={justDragged} />
        </div>

        <DragOverlay dropAnimation={null}>
          {dragging ? (
            <span className={styles.overlayChip}>
              {dragging.kind === 'library' ? dragging.workout.name : dragging.slot.workoutName}
            </span>
          ) : null}
        </DragOverlay>
      </DndContext>

      {picker ? (
        <WorkoutPicker
          cellLabel={cellLabel(picker.week, picker.day)}
          library={library}
          hints={hints}
          forProgram
          onNew={() => {
            setSheet({ kind: 'new', week: picker.week, day: picker.day });
            setPicker(null);
          }}
          onPick={(w) => {
            addSlot(w, picker.week, picker.day);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      ) : null}

      {copying !== null ? (
        <CopyWeekDialog
          week={copying}
          weeks={weeks}
          slots={slots}
          saving={inFlight > 0}
          live={live}
          onCopy={(toWeeks) => {
            copyWeekTo(copying, toWeeks);
            setCopying(null);
          }}
          onClose={() => setCopying(null)}
        />
      ) : null}

      {viewing ? (
        <SlotSummary
          slot={viewing}
          alternates={dayAlternates(alternates, viewing.week, viewing.day)}
          everyWeek={sameEveryWeek(alternates, viewing.week, viewing.day, weeks)}
          weeks={weeks}
          library={library}
          onAlternates={(workouts, everyWeek) => saveAlternates(viewing.week, viewing.day, workouts, everyWeek)}
          units={units}
          onEdit={(workout) => {
            setSheet({ kind: 'edit', slot: viewing, workout });
            setViewing(null);
          }}
          onMove={() => {
            setMoving(viewing);
            setViewing(null);
          }}
          onCopy={() => {
            setCopyingSlot(viewing);
            setViewing(null);
          }}
          onRemove={() => {
            removeSlot(viewing);
            setViewing(null);
            focusSoon(addButtonDomId(viewing.week, viewing.day));
          }}
          onClose={() => setViewing(null)}
        />
      ) : null}

      {sheet ? (
        <WorkoutSheet
          programName={savedName}
          target={sheet}
          units={units}
          workspaceId={workspaceId}
          exercisePrefs={exercisePrefs}
          onSaved={onSheetSaved}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {moving ? (
        <MoveSlotDialog
          mode="move"
          name={moving.workoutName}
          from={moving}
          initial={moving}
          weeks={weeks}
          // The menu that opened this is gone, and the chip remounts in its new day: focus the chip there.
          returnFocusTo={chipDomId(moving.id)}
          onMove={(week, day) => {
            moveSlot(moving, week, day);
            if (phone) setTab(week);
            setMoving(null);
          }}
          onClose={() => setMoving(null)}
        />
      ) : null}

      {copyingSlot ? (
        <MoveSlotDialog
          mode="copy"
          name={copyingSlot.workoutName}
          from={copyingSlot}
          initial={copyingSlot}
          weeks={weeks}
          returnFocusTo={chipDomId(copyingSlot.id)}
          onCopy={(cells) => {
            copySlot(copyingSlot, cells);
            setCopyingSlot(null);
          }}
          onClose={() => setCopyingSlot(null)}
        />
      ) : null}

      {adding ? (
        <MoveSlotDialog
          mode="add"
          name={adding.name}
          initial={{ week: phone ? shownWeek : 1, day: 1 }}
          weeks={weeks}
          returnFocusTo={libraryItemDomId(adding.id)}
          onMove={(week, day) => {
            addSlot(adding, week, day);
            if (phone) setTab(week);
            setToast(`Added “${adding.name}” to ${cellLabel(week, day)}.`);
            setAdding(null);
          }}
          onClose={() => setAdding(null)}
        />
      ) : null}

      {undoBar ? (
        <div className={styles.undoRegion} role="status">
          <div
            className={styles.undoBar}
            onPointerEnter={() => setBarHovered(true)}
            onPointerLeave={() => {
              setBarHovered(false);
              setBarLeft(true);
            }}
            onFocus={() => setBarFocused(true)}
            onBlur={() => {
              setBarFocused(false);
              setBarLeft(true);
            }}
          >
            <span>{removedMessage(undoBar.slot.workoutName, undoBar.slot.week, undoBar.slot.day)}</span>
            <button type="button" className={styles.undoButton} onClick={undoRemove}>
              Undo
            </button>
          </div>
        </div>
      ) : null}

      <div className={styles.toastRegion} aria-live="assertive">
        {toast ? (
          <div className={styles.toast}>
            <span>{toast}</span>
            {toast === STALE_DEPLOY_MESSAGE ? <ReloadButton className={styles.smallButton} /> : null}
            <button type="button" className={styles.smallButton} onClick={() => setToast(null)}>
              Dismiss
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- One day ---------- */

function DayCell({
  layout,
  week,
  day,
  slots,
  alternates = [],
  onAdd,
  onOpen,
  onMove,
  onCopy,
  onRemove,
}: {
  /** grid: a cell of the weeks x days table; list: one row of the phone's day list ("Day 3" and its "+" on top). */
  layout: 'grid' | 'list';
  week: number;
  day: number;
  slots: Slot[];
  /** Workout swap: the day's alternates, shown as dashed "OR" pills under its workouts (tap a workout to change them). */
  alternates?: Alternate[];
  onAdd: () => void;
  onOpen: (slot: Slot) => void;
  onMove: (slot: Slot) => void;
  onCopy: (slot: Slot) => void;
  onRemove: (slot: Slot) => void;
}) {
  const data: DropData = { week, day };
  const { setNodeRef, isOver } = useDroppable({ id: cellId(week, day), data });
  const addButton = (
    <button
      type="button"
      id={addButtonDomId(week, day)}
      className={styles.addButton}
      aria-label={`Add a workout to week ${week}, day ${day}`}
      data-ph-capture-attribute-label="program_add_workout"
      onClick={onAdd}
    >
      +
    </button>
  );
  const chips =
    slots.length > 0 ? (
      <ul className={styles.chips}>
        {slots.map((s) => (
          <SlotChip
            key={s.id}
            slot={s}
            onOpen={() => onOpen(s)}
            onMove={() => onMove(s)}
            onCopy={() => onCopy(s)}
            onRemove={() => {
              onRemove(s);
              focusSoon(addButtonDomId(week, day));
            }}
          />
        ))}
        {alternates.map((a) => (
          <li key={`alt-${a.workoutId}`} className={styles.altPill} data-testid="program-alternate">
            <span className={styles.altOr}>OR</span>
            {a.workoutName}
          </li>
        ))}
      </ul>
    ) : null;
  if (layout === 'list') {
    return (
      <div ref={setNodeRef} role="group" aria-label={cellLabel(week, day)} className={cx(styles.dayRow, isOver && styles.cellOver)}>
        <div className={styles.dayRowHead}>
          <span className={styles.dayRowName} aria-hidden="true">Day {day}</span>
          {addButton}
        </div>
        {chips ?? <span className={styles.rest}>Rest</span>}
      </div>
    );
  }
  return (
    <div ref={setNodeRef} role="group" aria-label={cellLabel(week, day)} className={cx(styles.cell, isOver && styles.cellOver)}>
      {chips}
      {addButton}
    </div>
  );
}

function SlotChip({
  slot,
  onOpen,
  onMove,
  onCopy,
  onRemove,
}: {
  slot: Slot;
  onOpen: () => void;
  onMove: () => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const data: DragData = { kind: 'slot', slot };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `slot-${slot.id}`, data });
  const [open, setOpen] = useState(false);
  // Back (and iOS swipe-back) closes the menu, not the page.
  useBackLayer(open, () => setOpen(false));
  const menuId = useId();
  const wrapRef = useRef<HTMLLIElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([]);
  // Where the pointer went down, so a click that ends a drag doesn't also open the summary.
  const downAt = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    itemsRef.current[0]?.focus();
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  function onMenuKey(e: KeyboardEvent<HTMLUListElement>) {
    const items = itemsRef.current.filter((x): x is HTMLButtonElement => x !== null);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <li ref={wrapRef} className={cx(styles.chip, isDragging && styles.dragging)}>
      <button
        type="button"
        id={chipDomId(slot.id)}
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        // Tap (a click without a drag) opens the summary. Enter opens it from the keyboard; Space still picks the chip
        // up to move it. A keyboard click (detail 0, from Space) is the drag's, not a tap.
        onPointerDown={(e) => {
          downAt.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          const from = downAt.current;
          const moved = from ? Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4 : false;
          if (e.detail > 0 && !moved) onOpen();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onOpen();
            return;
          }
          listeners?.onKeyDown?.(e);
        }}
        className={styles.chipHandle}
        title={slot.workoutName}
      >
        <span className={styles.chipName}>
          {slot.workoutName}
        </span>
      </button>
      <button
        type="button"
        ref={buttonRef}
        className={styles.chipMenuButton}
        aria-label={`Options for ${slot.workoutName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open ? (
        <ul id={menuId} role="menu" aria-label={`Options for ${slot.workoutName}`} className={styles.menu} onKeyDown={onMenuKey}>
          {(
            [
              ['Copy to…', onCopy],
              ['Move to…', onMove],
              ['Remove', onRemove],
            ] as const
          ).map(([label, run], i) => (
            <li key={label} role="none">
              <button
                type="button"
                role="menuitem"
                ref={(el) => {
                  itemsRef.current[i] = el;
                }}
                className={cx(styles.menuItem, label === 'Remove' && styles.dangerText)}
                onClick={() => {
                  setOpen(false);
                  run();
                }}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
