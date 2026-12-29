'use client';

import { planBarsForRange } from '@/lib/meal-plan-view';
import type { PlanSpan } from '@/lib/meal-plan-client';
import { onAnyDay, movableEntry, withUnsaved, withoutDeleted, type UnsavedChange, goneMeanwhile } from './calendar-merge';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { navigate } from '@/lib/client-shell-nav';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { DEFAULT_CALENDAR_VIEW, IsoDateSchema, calendarRange, lastAndNextWorkout, localDateOf, phoneCalendarDay, stepCalendar, switchAnchor, type UnitsLike } from '@caltracker/shared';
import { addedWorkoutVisible, errorMessage, type CalendarView, type ExercisePrefs, type IsoDate } from '@caltracker/shared';
import { doneSummary, calendarAddDomId, type CalendarItem } from '@/components/calendar/calendar-item';
import { formatShortDay } from '@/components/calendar/format';
import { storeCalendarView, useStoredCalendarView } from '@/components/calendar/stored-view';
import { startNavProgress } from '@/components/nav-progress';
import { ReloadButton } from '@/components/reload-button';
import { Button } from '@/components/ui';
import { BlankExercisesDialog } from '@/components/workout-builder/blank-exercises-prompt';
import { prepareAssignSource, type AssignBlank } from '../../assign/prepare-actions';
import { ActionRefusedError, STALE_DEPLOY_MESSAGE, isStaleDeployError } from '@/lib/action-errors';
import { useRememberUrl } from '@/lib/history-back';
import { useClientToday, useLocalToday } from '@/lib/local-today';
import { NO_HINTS, type PickerHints } from '@/lib/picker-hints';
import { WorkoutPicker } from '../../programs/[id]/workout-picker';
import { WorkoutSheet } from '../../programs/[id]/workout-sheet';
import { exercisePrefs as loadPrefs } from '../../workouts/actions';
import { clientWorkoutExists, deleteClientWorkout, giveAnyTimeADay, moveAddedWorkout, moveClientWorkout, removeAddedWorkout, saveLoggedToLibrary, saveToLibrary, scheduleWorkout, swapClientWorkout, takeBackAnyTime } from './actions';
import { SwapDialog, canSwap } from './swap-dialog';
import { LocalDate } from '../../workouts/local-date';
import { AssignToClientsDialog } from '@/components/assign/assign-to-clients';
import { AddWorkoutDialog } from './add-workout-dialog';
import { AssignDialog, type ExistingWorkout } from './assign-dialog';
import { OnNow } from './assignments-panel';
import { CalendarEmptyState } from './calendar-empty-state';
import { TrainingCalendar } from './training-calendar/training-calendar';
import type { ClientRef } from './client';
import { DeleteDialog, ItemMenu, LibraryNameDialog, MoveDialog } from './item-menu';
import { GiveDayDialog, TakeBackDialog } from './any-time-dialogs';
import { AddedWorkoutDialog, RemoveAddedDialog } from './added-dialogs';
import { WithoutADay } from './without-a-day';
import type { AddedWorkoutEntry } from '@/lib/added-data';
import type { AnyTimeEntry } from '@/lib/any-time-data';
import Link from 'next/link';
import { failureCode } from '@/lib/action-errors';
import { useSheetOnLoad } from '@/lib/use-sheet-on-load';
import { takeFlash } from '@/lib/flash';
import { replaceParam } from '@/lib/url-state';
import { cx } from '@/components/ui/cx';
import styles from '@/components/calendar/calendar.module.css';
import pageStyles from './client-page.module.css';

/** inLibrary: still exactly a library workout (its ⋯ menu says "In Library" instead of "Save to Library"). */
export type CalendarEntry = CalendarItem & {
  date: IsoDate;
  inLibrary?: boolean;
  /** A done one's finish time and length (from its log), for the Last workout card. */
  finishedAt?: string;
  durationS?: number;
  /** A done one's exercises with a done set (added and swapped included), for the Last workout card. */
  loggedExercises?: number;
};
export type AssignmentSummary = {
  id: string;
  /** The program it was copied from, or null once that program has been deleted. */
  programId: string | null;
  programName: string;
  startDate: IsoDate;
  endDate: IsoDate;
  /** Its workouts' dates from about today on (the browser decides exactly which are upcoming). */
  dates: IsoDate[];
};
/** A workout the client added and finished themselves (a completed log with no planned workout). */
export type ClientLogEntry = {
  id: string;
  name: string;
  finishedAt: string;
  durationS?: number;
  /** Done instead of a planned workout (Swap today's workout): "Swapped A for B" / "Built their own: B". */
  swap?: { title: string; note: string | null };
  /** Started from the client's Any time list (a workout shared without a day). */
  anyTime?: boolean;
  /** With anyTime: how many exercises it had, for its day's card. */
  exercises?: number;
};
export type PickerProgram = { id: string; name: string; weeks: number; slots: { week: number; day: number }[] };
type LibraryWorkout = { id: string; name: string };

/** One the client added to a coming day, as the calendar lists it: moved and shown like a workout, but never planned. */
const fromAdded = (a: AddedWorkoutEntry): CalendarEntry => ({
  id: a.id,
  name: a.name,
  date: a.date,
  programName: null,
  logId: null,
  addedByClient: true,
  added: { state: a.state, lines: a.lines },
  ...(a.preview ? { preview: a.preview } : {}),
});
const NO_ADDED: readonly AddedWorkoutEntry[] = [];

const noSubscribe = () => () => {};
/** The browser's time zone, or UTC on the server and during hydration (like useLocalToday). */
const useTimeZone = () => useSyncExternalStore(noSubscribe, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => 'UTC');

const SAVE_ERROR = "Couldn't save that change, so it was undone. Please try again.";
/** How long a tap on Today, ‹ ›, a view or another week waits for a save that doesn't answer. */
const HOLD_MS = 10_000;
const workoutsText = (n: number) => `${n} ${n === 1 ? 'workout' : 'workouts'}`;
/** What the toast's Undo takes back: an add (removes it) or a "Move to…" (moves it back to its old day). */
type Undoable = { kind: 'add'; entry: CalendarEntry } | { kind: 'move'; entry: CalendarEntry; from: IsoDate; to: IsoDate };

/** Refusals worth explaining to the coach; a plain save failure gets the generic undo message. */
const forCoach = (e: unknown): e is ActionRefusedError => e instanceof ActionRefusedError && !e.code.endsWith('_failed');

/**
 * One client's calendar, 1, 2 or 4 weeks or a month at a time (?view=&from=; without ?view= the coach's last pick in
 * this browser, else 1 week): assign a program, add single library workouts ("+ Add workout" or a day's "+"), and
 * move (drag or "Move to…"), edit or delete workouts. Single workouts go on today or later, so past days are not drag
 * targets. A workout not yet done can be edited on any day, past ones included (a missed one can also be moved to
 * today or later with "Move to another day"). A done one opens its log; its results are edited there ("Edit
 * results"), and its plan stays as it was so the log still matches it (the server refuses saving it too). Moves and
 * deletes show at once and are undone, with a message, if saving fails; the server re-sends the calendar after every
 * change. A past client's calendar is read-only: no assigning, adding, moving, editing or removing.
 */
export function ClientCalendar({
  client,
  coachId,
  view: viewParam,
  from,
  entries: planned,
  added = NO_ADDED,
  clientZone = null,
  clientLogs,
  assignments,
  library,
  programs,
  upcomingWorkouts,
  hints = NO_HINTS,
  openOnLoad = null,
  nearby = [],
  nearbyClientLogs = [],
  mealPlanSpans = [],
  anyTime = [],
  units,
  workspaceId,
}: {
  client: ClientRef;
  /** The coach's units and workspace, for "+ New workout"'s editor. */
  units: UnitsLike;
  workspaceId: string;
  /** The signed-in coach: the remembered view is theirs. */
  coachId: string;
  /** From ?view=, else the view remembered in a cookie, or null to use localStorage (or the default). */
  view: CalendarView | null;
  /** From ?from= (any day in the range to show), or null for the coach's today. */
  from: IsoDate | null;
  entries: CalendarEntry[];
  /** Workouts the client added to coming days and hasn't started. */
  added?: readonly AddedWorkoutEntry[];
  /** The client's own time zone: an added workout shows until its day is over for them, not for the coach. */
  clientZone?: string | null;
  /** Shown on the day they finished in the coach's zone, as "Added by client", linking to the log. */
  clientLogs: readonly ClientLogEntry[];
  assignments: AssignmentSummary[];
  library: LibraryWorkout[];
  programs: PickerProgram[];
  /** Every workout on the client's calendar from about a week back on (assign warns about days already taken). */
  upcomingWorkouts: readonly ExistingWorkout[];
  /** The coach's Recent and Most used workouts (pickers show them first) and last-assigned program (the default). */
  hints?: PickerHints;
  /** From ?add= (the Clients list's "+ Workout" and "+ Program"): open that dialog straight away. */
  openOnLoad?: 'workout' | 'program' | null;
  /** The workouts around today (whatever the days on screen), for the next workout. */
  nearby?: readonly CalendarEntry[];
  /** N4: the client's meal plan spans, for the thin plan bar over the days on screen. */
  mealPlanSpans?: readonly PlanSpan[];
  /** Workouts shared with the client without a day (the "Without a day" box). */
  anyTime?: readonly AnyTimeEntry[];
  /** The client's own latest workouts (whatever the days on screen): with none at all the page says how to start. */
  nearbyClientLogs?: readonly ClientLogEntry[];
}) {
  const today = useLocalToday();
  const theirToday = useClientToday(clientZone);
  const timeZone = useTimeZone();
  const readOnly = client.removedAt !== null;
  const pathname = usePathname();
  const router = useRouter();
  // So the log pages' "← calendar" can reopen this week and view where the browser can't step back to it.
  useRememberUrl();
  const storedView = useStoredCalendarView(coachId);
  const view = viewParam ?? storedView ?? DEFAULT_CALENDAR_VIEW;
  const range = calendarRange(view, from ?? today);
  const viewHref = (v: CalendarView, anchor: IsoDate) => `${pathname}?view=${v}&from=${anchor}`;
  const onScreen = (date: IsoDate) => (range.month ? date.startsWith(`${range.month}-`) : date >= range.start && date <= range.end);
  // Workouts deleted from this calendar (a failed delete takes its id back out), so Undo of an earlier move refuses them and a late refresh can't bring them back.
  const deleted = useRef(new Set<string>());
  // The same ids as state, so a refresh arriving during render can leave them out.
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(new Set());
  // What the client added shares the list, so moves, removals and their undo work the same. `added` tells them apart.
  const entries = useMemo(() => [...planned, ...added.map(fromAdded)], [planned, added]);
  const [items, setItems] = useState(entries);
  // The adds, moves and swaps made here since the server's last list. One still saving goes on top of the next list, which
  // may not have it yet. One already saved doesn't: the next list is taken as it comes.
  const [unsaved, setUnsaved] = useState<readonly UnsavedChange<CalendarEntry>[]>([]);
  const [shown, setShown] = useState(entries);
  if (shown !== entries) {
    // Fresh data from the server (after a save or navigation) replaces the local copy.
    // Minus anything deleted here: a refresh from an earlier save can land after the delete and still include it.
    setShown(entries);
    // With the changes still saving on top: that refresh doesn't have them yet.
    const saving = unsaved.filter((c) => !c.saved);
    setUnsaved(saving);
    setItems(withoutDeleted(withUnsaved(entries, saving), deletedIds));
  }
  const [assigning, setAssigning] = useState(false);
  const [adding, setAdding] = useState(false);
  // Drop ?add= from the address first, then open the dialog (it adds its own ?sheet= step on top of the clean
  // address), so a reload or Back doesn't open it again.
  useEffect(() => {
    if (!openOnLoad) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('add');
    window.history.replaceState(window.history.state, '', url);
    if (readOnly) return;
    // Opening only after the address is clean is the point here (the dialog's own history step copies the address).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (openOnLoad === 'program') setAssigning(true);
    else setAdding(true);
  }, [openOnLoad, readOnly]);
  const [picker, setPicker] = useState<{ date: IsoDate } | null>(null);
  // "+ New workout" from the Add window: the editor sheet for that day, once the workspace's remembered exercise
  // choices are in (new exercises start with them, as in the Library).
  const [building, setBuilding] = useState<{ date: IsoDate; prefs: Record<string, ExercisePrefs> } | null>(null);
  async function openBuilder(date: IsoDate) {
    const prefs = await loadPrefs().catch(() => ({}));
    setBuilding({ date, prefs });
  }
  const [moving, setMoving] = useState<CalendarEntry | null>(null);
  // Every workout this page knows about, by day, for the Move and Add windows' quick days ("free", "1 workout"):
  // the days on screen as they are now, and the server's list of upcoming ones for the days beyond.
  const dayWorkouts = useMemo(
    () => onAnyDay(items.map((i) => ({ id: i.id, date: i.date, name: i.name })), upcomingWorkouts, { start: range.start, end: range.end }),
    [items, upcomingWorkouts, range.start, range.end],
  );
  const [deleting, setDeleting] = useState<CalendarEntry | null>(null);
  const [copying, setCopying] = useState<CalendarEntry | null>(null);
  const [swapping, setSwapping] = useState<CalendarEntry | null>(null);
  // "Give it a day" and "Take back" on a workout shared without a day (the box under the selected day).
  const [giving, setGiving] = useState<AnyTimeEntry | null>(null);
  const [takingBack, setTakingBack] = useState<{ entry: AnyTimeEntry; times: number } | null>(null);
  // One the client added: opened to read, or asking before it is removed.
  const [openedAdded, setOpenedAdded] = useState<CalendarEntry | null>(null);
  const [removingAdded, setRemovingAdded] = useState<CalendarEntry | null>(null);
  // A refresh or shared link with ?sheet=<id> opens that pop-up again (UI rules §8.3), if what it was about is still
  // on screen.
  useSheetOnLoad((id) => {
    if (readOnly || openOnLoad) return false;
    if (id === 'assign-program') {
      setAssigning(true);
      return true;
    }
    if (id === 'add-workout') {
      setAdding(true);
      return true;
    }
    const find = (prefix: string) => (id.startsWith(prefix) ? items.find((i) => `${prefix}${i.id}` === id) : undefined);
    const toOpen = find('added-');
    if (toOpen?.added?.state === 'ready') {
      setOpenedAdded(toOpen);
      return true;
    }
    const toRemove = find('remove-added-');
    if (toRemove?.added) {
      setRemovingAdded(toRemove);
      return true;
    }
    const toMove = find('move-');
    if (toMove && !toMove.logId && toMove.added?.state !== 'deleted') {
      setMoving(toMove);
      return true;
    }
    const toDelete = find('delete-workout-');
    if (toDelete && !toDelete.added) {
      setDeleting(toDelete);
      return true;
    }
    const toSwap = find('swap-');
    if (toSwap && !toSwap.added && canSwap(toSwap)) {
      setSwapping(toSwap);
      return true;
    }
    const toCopy = find('assign-copy-');
    if (toCopy && !toCopy.added) {
      setCopying(toCopy);
      return true;
    }
    return false;
  });
  const [inFlight, setInFlight] = useState(0);
  const [savedOnce, setSavedOnce] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // What the toast can take back ("Added Legs to Mon 9 Nov. Undo", "Moved Legs to Tue 10 Nov. Undo"): null for any
  // other message.
  const [undoable, setUndoable] = useState<Undoable | null>(null);
  // Each workout's latest add or move save, by its id, so Undo (and the next change) waits for it to land first.
  const saves = useRef(new Map<string, Promise<void>>());
  // Workouts deleted from this calendar (a failed delete takes its id back out), so Undo of an earlier move refuses them.
  // Adds that got no clear answer, by "workout id|day": their id, reused if the coach picks the same again.
  const unclear = useRef(new Map<string, string>());
  // "Saved to Library · Open": a link to what was just saved.
  const [toastLink, setToastLink] = useState<{ href: string; label: string } | null>(null);
  const say = (message: string | null, undo: Undoable | null = null, link: { href: string; label: string } | null = null) => {
    setToast(message);
    setUndoable(undo);
    setToastLink(link);
  };
  // "Save to Library" whose name is already in the Library: the dialog asking for another name.
  const [naming, setNaming] = useState<{ entry: CalendarEntry; suggestion: string; asDone: boolean } | null>(null);
  const savedToLibrary = (saved: { id: string }) => say('Saved to Library', null, { href: `/workouts/${saved.id}`, label: 'Open' });
  // `asDone`: what the client did (from its log), not the plan.
  async function saveItemToLibrary(entry: CalendarEntry, asDone = false) {
    setInFlight((n) => n + 1);
    try {
      const outcome = asDone && entry.logId ? await saveLoggedToLibrary({ logId: entry.logId }) : await saveToLibrary({ workoutId: entry.id });
      if (outcome.ok) savedToLibrary(outcome);
      else if (outcome.code === 'library_name_taken' && outcome.suggestion) setNaming({ entry, suggestion: outcome.suggestion, asDone });
      else say(errorMessage(outcome.code));
    } catch (e) {
      const code = failureCode(e, 'library_save_failed');
      say(code === 'stale_deploy' ? STALE_DEPLOY_MESSAGE : errorMessage(code));
    } finally {
      setInFlight((n) => n - 1);
    }
  }

  // A message left by the page the coach came back from ("Saved Legs." after a workout's Save).
  useEffect(() => {
    const flash = takeFlash(client.id);
    // Shown once the page is in the browser (sessionStorage); a toast like any other.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (flash) say(flash);
  }, [client.id]);

  // A workout's ⋯ menu opened the dialog: focus goes back to that ⋯ once the dialog is gone (after the dialog's own
  // focus step). When the workout has left the selected day (deleted or moved), focus goes to the day's first ⋯, else to
  // its "+", else to "+ Add workout".
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const dialogOpen = moving !== null || deleting !== null || copying !== null || naming !== null || swapping !== null || giving !== null || takingBack !== null || openedAdded !== null || removingAdded !== null;
  useEffect(() => {
    if (dialogOpen || returnTo === null) return;
    const id = returnTo;
    requestAnimationFrame(() => {
      const shown = (el: Element | null | undefined): el is HTMLElement => el instanceof HTMLElement && el.getClientRects().length > 0;
      const target = [
        document.getElementById(id),
        document.querySelector('[data-selected-day] [id^="calendar-menu-"]'),
        document.querySelector(`[data-selected-day] [id^="${calendarAddDomId('')}"]`),
        ...document.querySelectorAll('[data-add-workout]'),
      ].find(shown);
      target?.focus();
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReturnTo(null);
  }, [dialogOpen, returnTo]);

  // Leaving while a move or delete is still saving would drop it: ask first.
  useEffect(() => {
    if (inFlight === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [inFlight]);

  useEffect(() => {
    // The reload prompt stays until the coach acts on it.
    if (!toast || toast === STALE_DEPLOY_MESSAGE) return;
    const timer = setTimeout(() => {
      setToast(null);
      setUndoable(null);
    }, 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  function optimistic(
    apply: (s: CalendarEntry[]) => CalendarEntry[],
    save: () => Promise<void>,
    undo: (s: CalendarEntry[], failure: unknown) => CalendarEntry[],
    /** What it changes on a workout, kept through a refresh until it is saved (a delete has `deleted` for that). */
    change?: { entry: CalendarEntry; show: (x: CalendarEntry) => CalendarEntry; add?: true },
  ) {
    const key = Symbol('change');
    setItems(apply);
    if (change) setUnsaved((all) => [...all, { key, id: change.entry.id, entry: change.entry, show: change.show, saved: false }]);
    setInFlight((n) => n + 1);
    save()
      .then(() => {
        setSavedOnce(true);
        setUnsaved((all) => all.map((c) => (c.key === key ? { ...c, saved: true } : c)));
      })
      .catch((e: unknown) => {
        setItems((s) => undo(s, e));
        // After a failed add there is no workout for its later changes either.
        setUnsaved((all) => all.filter((c) => c.key !== key && !(change?.add && c.id === change.entry.id)));
        if (isStaleDeployError(e)) say(STALE_DEPLOY_MESSAGE);
        else say(forCoach(e) ? errorMessage(e.code) : SAVE_ERROR);
      })
      .finally(() => setInFlight((n) => n - 1));
  }

  /**
   * `known` is the workout as last seen, for one that's no longer in the shown range (moved to another week, then
   * Undo): the server refresh only sends the days on screen, so it isn't in `items` any more.
   */
  function move(itemId: string, date: IsoDate, known?: CalendarEntry) {
    // A workout deleted here since can't be moved back, even when Undo still holds a copy of it.
    const entry = movableEntry(items, deleted.current, itemId, known);
    if (!entry || entry.date === date || date < today) return null;
    const from = entry.date;
    // After the workout's previous add or move has landed, so an Undo straight after a move can't overtake it.
    const before = saves.current.get(itemId) ?? Promise.resolve();
    optimistic(
      // One that isn't in the days on screen (Undo of a move off them) joins the list, so it shows at once; the server's refresh replaces the list.
      (s) => (s.some((x) => x.id === itemId) ? s.map((x) => (x.id === itemId ? { ...x, date } : x)) : [...s, { ...entry, date }]),
      () => {
        const save = before
          .catch(() => undefined)
          .then(async () => {
            // One the client added is its own row: never an update of a planned workout.
            const outcome = entry.added ? await moveAddedWorkout({ addedId: itemId, date, today }) : await moveClientWorkout({ workoutId: itemId, date, today });
            if (!outcome.ok) throw new ActionRefusedError(outcome.code);
          });
        saves.current.set(itemId, save);
        return save;
      },
      (s, e) => (goneMeanwhile(e) ? s.filter((x) => x.id !== itemId) : s.map((x) => (x.id === itemId ? { ...x, date: from } : x))),
      { entry: { ...entry, date }, show: (x) => ({ ...x, date }) },
    );
    return entry;
  }

  /** "Move to…": moves it and says so, with Undo while its old day can still take it (today or later). */
  function moveWithUndo(known: CalendarEntry, date: IsoDate) {
    const entry = move(known.id, date, known);
    if (!entry) return;
    say(`Moved ${entry.name} to ${formatShortDay(date)}.`, entry.date >= today ? { kind: 'move', entry, from: entry.date, to: date } : null);
  }

  /**
   * "Swap…": the library workout takes this one's place on its day at once (same card, new name), saved in one step
   * (swap_client_workout); a failed save puts the old one back with a message. The server's refresh brings the new
   * exercises. No Undo: the old workout's own changes are gone once it is replaced (Delete has none either).
   */
  function swap(entry: CalendarEntry, workout: LibraryWorkout) {
    const before = items.find((x) => x.id === entry.id) ?? entry;
    // After the workout's previous add or move has landed.
    const pending = saves.current.get(entry.id) ?? Promise.resolve();
    const swapped: CalendarEntry = { ...before, name: workout.name, inLibrary: before.programName === null };
    delete swapped.preview;
    optimistic(
      (s) => (s.some((x) => x.id === entry.id) ? s.map((x) => (x.id === entry.id ? swapped : x)) : [...s, swapped]),
      () => {
        const save = pending
          .catch(() => undefined)
          .then(async () => {
            const outcome = await swapClientWorkout({ workoutId: entry.id, libraryId: workout.id });
            if (!outcome.ok) throw new ActionRefusedError(outcome.code);
          });
        saves.current.set(entry.id, save);
        return save;
      },
      (s) => s.map((x) => (x.id === entry.id ? before : x)),
      // A list that already has the new workout also has its exercises: as it is.
      { entry: swapped, show: (x) => (x.name === workout.name ? x : { ...swapped, date: x.date }) },
    );
    say(`Swapped ${before.name} for ${workout.name} on ${formatShortDay(before.date)}.`);
  }

  function remove(entry: CalendarEntry) {
    deleted.current.add(entry.id);
    setDeletedIds(new Set(deleted.current));
    // As it is now (Undo's copy is from when it was added; it may have been moved since), so a failed delete puts it
    // back where it now is.
    const current = items.find((x) => x.id === entry.id) ?? entry;
    // An add still saving is removed once it has landed (a failed add has nothing to remove).
    const added = saves.current.get(entry.id) ?? Promise.resolve();
    optimistic(
      (s) => s.filter((x) => x.id !== entry.id),
      () =>
        added
          .catch(() => undefined)
          .then(async () => {
            if (!entry.added) return deleteClientWorkout(entry.id);
            const outcome = await removeAddedWorkout({ addedId: entry.id });
            if (!outcome.ok) throw new ActionRefusedError(outcome.code);
          })
          .catch((e: unknown) => {
            deleted.current.delete(entry.id);
            setDeletedIds(new Set(deleted.current));
            throw e;
          }),
      (s, e) => (goneMeanwhile(e) || s.some((x) => x.id === entry.id) ? s : [...s, current]),
    );
  }

  /**
   * Adds a library workout on a day at once (saved in the background), with Undo in the toast. When an add gets no
   * clear answer (the connection dropped), it may have landed anyway: the calendar asks the server, and keeps it if it
   * is there. If even that can't be told, the id is kept for that workout and day, so picking it again resends the
   * same id and the database adds it only once.
   */
  function scheduleNow(workout: LibraryWorkout, date: IsoDate, fillNote: string | null) {
    const key = `${workout.id}|${date}`;
    const newId = unclear.current.get(key) ?? crypto.randomUUID();
    const entry: CalendarEntry = { id: newId, name: workout.name, programName: null, logId: null, date };
    optimistic(
      (s) => (s.some((x) => x.id === newId) ? s : [...s, entry]),
      () => {
        const save = (async () => {
          let outcome: Awaited<ReturnType<typeof scheduleWorkout>>;
          try {
            outcome = await scheduleWorkout({ newId, workoutId: workout.id, clientId: client.id, date, today });
          } catch (e) {
            const landed = await clientWorkoutExists(newId).catch(() => null);
            if (landed) {
              unclear.current.delete(key);
              return; // It got through: keep it (the status says saved).
            }
            if (landed === null) unclear.current.set(key, newId);
            else unclear.current.delete(key);
            throw e;
          }
          unclear.current.delete(key);
          if (!outcome.ok) throw new ActionRefusedError(outcome.code);
        })();
        saves.current.set(newId, save);
        return save;
      },
      (s) => s.filter((x) => x.id !== newId),
      { entry, show: (x) => x, add: true },
    );
    say(`Added ${workout.name} to ${formatShortDay(date)}.${fillNote ? ` ${fillNote}.` : ''}`, { kind: 'add', entry });
  }

  // Board WB2: a library workout with exercises that have no values asks once first ("Add values" opens it in the
  // builder, "Client picks" marks them); blank sets under a filled one fill themselves.
  const [blankAsk, setBlankAsk] = useState<{ workout: LibraryWorkout; date: IsoDate; blanks: AssignBlank[] } | null>(null);
  async function schedule(workout: LibraryWorkout, date: IsoDate, clientPicks: readonly string[] | null = null) {
    // Part of the save: what the coach taps next waits for this too.
    setInFlight((n) => n + 1);
    try {
      let prep: Awaited<ReturnType<typeof prepareAssignSource>>;
      try {
        prep = await prepareAssignSource({ kind: 'workout', id: workout.id }, clientPicks);
      } catch (e) {
        if (isStaleDeployError(e)) say(STALE_DEPLOY_MESSAGE);
        else say(errorMessage('assign_offline'));
        return;
      }
      if (!prep.ok) {
        say(errorMessage(prep.code));
        return;
      }
      if (prep.ask) {
        setBlankAsk({ workout, date, blanks: prep.ask });
        return;
      }
      scheduleNow(workout, date, prep.note);
    } finally {
      setInFlight((n) => n - 1);
    }
  }

  // The last and next workout: from the days on screen as they are now (moves, adds and deletes show at once) and the
  // server's workouts around today. A workout the server sent for the days on screen but no longer in them was
  // deleted here.
  const { last, next } = useMemo(() => {
    const onServer = new Set(entries.map((e) => e.id));
    const byId = new Map<string, CalendarEntry>();
    // Not one deleted here while the server's refresh is on its way.
    for (const e of nearby) if (!onServer.has(e.id) && !deletedIds.has(e.id)) byId.set(e.id, e);
    // Not one the client added and hasn't started: it was never planned, so it is neither last nor next.
    for (const i of items) if (!i.added) byId.set(i.id, i);
    // Workouts the client added themselves count too (done, on the day they finished in the coach's zone).
    for (const l of [...nearbyClientLogs, ...clientLogs]) {
      byId.set(`log-${l.id}`, {
        id: `log-${l.id}`,
        name: l.swap?.title ?? l.name,
        programName: null,
        logId: l.id,
        addedByClient: true,
        ...(l.anyTime ? { anyTime: true } : {}),
        date: localDateOf(l.finishedAt, timeZone),
        finishedAt: l.finishedAt,
        ...(l.durationS !== undefined ? { durationS: l.durationS } : {}),
      });
    }
    // A planned workout the client swapped counts as dealt with: it is never the next one to do.
    const all = [...byId.values()].map((w) => ({ ...w, done: Boolean(w.logId) || Boolean(w.swapped) })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return lastAndNextWorkout(all, today);
  }, [entries, nearby, nearbyClientLogs, clientLogs, items, today, timeZone, deletedIds]);
  // No workouts at all (and a past client's read-only page): no next workout to offer.
  const hasWorkouts = !readOnly && (last !== null || next !== null);
  // "+ Add workout" is copper only when there is no workout to open or log: else an outline, beside the selected day's.
  const addVariant = hasWorkouts && next ? 'secondary' : 'create';

  const logHref = (logId: string) => `/clients/${client.id}/logs/${logId}`;
  const sessionHref = (workoutId: string) => `/clients/${client.id}/log/${workoutId}`;

  /** A selected day's workout's ⋯ menu. Options that open a dialog remember where focus goes back to. */
  const itemMenu = (item: CalendarItem, date: IsoDate) => {
    const buttonId = `calendar-menu-${item.id}`;
    const via = (open: () => void) => () => {
      setReturnTo(buttonId);
      open();
    };
    // One the client added to a coming day: only the coach's Move and Remove (nothing to move once its original is gone).
    if (item.added) {
      return (
        <ItemMenu
          item={item}
          buttonId={buttonId}
          moveLabel="Move"
          onMove={item.added.state === 'deleted' ? undefined : via(() => setMoving({ ...item, date }))}
          onRemove={via(() => setRemovingAdded({ ...item, date }))}
        />
      );
    }
    // A session from the client's Any time list: it has no planned workout of its own, so only its log's options.
    if (item.logId && item.anyTime) {
      return (
        <ItemMenu
          item={item}
          buttonId={buttonId}
          logHref={logHref(item.logId)}
          resultsHref={`${logHref(item.logId)}?edit=1`}
          onSaveDoneToLibrary={() => void saveItemToLibrary({ ...item, date }, true)}
        />
      );
    }
    return item.logId ? (
      // Done, on any day: open its log or edit its results there, or clear it from the calendar (the log
      // stays). Its plan isn't edited and it isn't moved: the log was done against it, on its day.
      <ItemMenu
        item={item}
        buttonId={buttonId}
        logHref={logHref(item.logId)}
        resultsHref={`${logHref(item.logId)}?edit=1`}
        onCopy={via(() => setCopying({ ...item, date }))}
        onSaveToLibrary={() => void saveItemToLibrary({ ...item, date })}
        inLibrary={(item as CalendarEntry).inLibrary === true}
        onSaveDoneToLibrary={() => void saveItemToLibrary({ ...item, date }, true)}
        onDelete={via(() => setDeleting({ ...item, date }))}
      />
    ) : (
      // Not done: edit it on any day. Today or later moves anywhere from today on; a missed one is
      // rescheduled to today or later.
      <ItemMenu
        item={item}
        buttonId={buttonId}
        // Today's or a missed one: the coach can log it with the client now (not a future day's).
        sessionHref={date <= today ? sessionHref(item.id) : undefined}
        editHref={`/clients/${client.id}/workouts/${item.id}`}
        onMove={via(() => setMoving({ ...item, date }))}
        {...(date >= today ? {} : { moveLabel: 'Move to another day' })}
        onSwap={canSwap(item) ? via(() => setSwapping({ ...item, date })) : undefined}
        onCopy={via(() => setCopying({ ...item, date }))}
        onSaveToLibrary={() => void saveItemToLibrary({ ...item, date })}
        inLibrary={(item as CalendarEntry).inLibrary === true}
        onDelete={via(() => setDeleting({ ...item, date }))}
      />
    );
  };
  const firstName = client.name.split(' ')[0] ?? client.name;
  /** A workout shared without a day: its ⋯ menu (Edit, Give it a day, Copy, Save to Library, Take back; Watch live while the client is doing it). */
  const anyTimeMenu = (entry: AnyTimeEntry, live: boolean, times: number) => {
    const buttonId = `any-time-menu-${entry.id}`;
    const via = (open: () => void) => () => {
      setReturnTo(buttonId);
      open();
    };
    const asEntry: CalendarEntry = { id: entry.id, name: entry.name, programName: null, date: today };
    return (
      <ItemMenu
        item={asEntry}
        buttonId={buttonId}
        // While it is going the client is logging it: Watch live (if the coach is the one logging, the row has Continue), and no editing it underneath them.
        {...(live ? (entry.live && !entry.live.mine ? { watchHref: logHref(entry.live.id) } : {}) : { sessionHref: sessionHref(entry.id), editHref: `/clients/${client.id}/workouts/${entry.id}` })}
        onGiveDay={live ? undefined : via(() => setGiving(entry))}
        copyLabel="Copy"
        onCopy={via(() => setCopying(asEntry))}
        onSaveToLibrary={() => void saveItemToLibrary(asEntry)}
        onTakeBack={via(() => setTakingBack({ entry, times }))}
        takeBackNote={live ? `When ${firstName} has finished` : undefined}
      />
    );
  };
  /** "Give it a day": plan a copy of it on that day; the item stays in the list. */
  async function giveDay(entry: AnyTimeEntry, date: IsoDate) {
    // As scheduleNow: a copy whose answer was lost keeps its id, so giving it the same day again never plans it twice.
    const key = `${entry.id}|${date}`;
    const newId = unclear.current.get(key) ?? crypto.randomUUID();
    setInFlight((n) => n + 1);
    try {
      let refused: string | null = null;
      try {
        const outcome = await giveAnyTimeADay({ itemId: entry.id, newId, date, today });
        if (!outcome.ok) refused = errorMessage(outcome.code);
      } catch (e) {
        const code = failureCode(e, 'any_time_save_failed');
        refused = code === 'stale_deploy' ? STALE_DEPLOY_MESSAGE : errorMessage(code);
      }
      // Only while it is still on that day: since the lost answer the coach may have seen it there and moved it.
      const landed = refused === null ? true : await clientWorkoutExists(newId, date).catch(() => null);
      if (landed === null) unclear.current.set(key, newId);
      else unclear.current.delete(key);
      if (!landed) {
        say(refused);
        return;
      }
      setSavedOnce(true);
      say(`Planned ${entry.name} for ${formatShortDay(date)}.`);
      // The calendar goes to that day, which now has it (drawn 24 Dec, part 3b).
      showDay(date);
    } finally {
      setInFlight((n) => n - 1);
    }
  }
  /** "Take back": off the client's list (planned days and what they did stay). A refusal (they started it meanwhile) is said plainly. */
  async function takeBack(entry: AnyTimeEntry) {
    setInFlight((n) => n + 1);
    try {
      const outcome = await takeBackAnyTime({ itemId: entry.id });
      if (outcome.ok) {
        setSavedOnce(true);
        say(`Took back ${entry.name}.`);
      } else say(errorMessage(outcome.code));
    } catch (e) {
      const code = failureCode(e, 'any_time_save_failed');
      say(code === 'stale_deploy' ? STALE_DEPLOY_MESSAGE : errorMessage(code));
    } finally {
      setInFlight((n) => n - 1);
    }
  }
  const days: Record<IsoDate, CalendarItem[]> = {};
  for (const { date, ...item } of items) if (!item.added || addedWorkoutVisible({ id: item.id, day: date, logId: null }, theirToday)) (days[date] ??= []).push(item);
  for (const log of clientLogs) {
    (days[localDateOf(log.finishedAt, timeZone)] ??= []).push({
      id: `log-${log.id}`,
      name: log.swap?.title ?? log.name,
      programName: null,
      logId: log.id,
      addedByClient: true,
      ...(log.anyTime ? { anyTime: true, doneSummary: doneSummary(log.exercises, log.durationS) } : {}),
      ...(log.swap ? { swapNote: log.swap.note ?? '' } : {}),
    });
  }
  const status = inFlight > 0 ? 'Saving…' : savedOnce ? 'All changes saved' : '';
  // Empty: nothing in the days on screen (planned, or added by the client) and no program still running.
  const empty =
    !readOnly &&
    !items.some((x) => onScreen(x.date)) &&
    !clientLogs.some((l) => onScreen(localDateOf(l.finishedAt, timeZone))) &&
    !assignments.some((a) => a.endDate >= today);
  // While a save is on its way the address waits: Next's router answers a save by loading the address again, and one
  // that changed meanwhile makes it reload the whole page (losing the message and its Undo). So does a pop-up the save
  // ended with ("Save to Library" asking for another name). A save that doesn't answer stops holding it after HOLD_MS.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (inFlight === 0) return;
    const timer = setTimeout(() => setStuck(true), HOLD_MS);
    return () => {
      clearTimeout(timer);
      setStuck(false);
    };
  }, [inFlight]);
  const held = (inFlight > 0 && !stuck) || dialogOpen || blankAsk !== null;
  // Where the coach asked to go meanwhile. Each tap starts from the one before, so two taps on › are two steps.
  const [waiting, setWaiting] = useState<{ view: CalendarView; from: IsoDate; day?: IsoDate } | null>(null);
  const aimView = waiting?.view ?? view;
  const aimRange = waiting ? calendarRange(waiting.view, waiting.from) : range;
  // The month view's padding days belong to other months: it steps from its own 1st.
  const aimFrom = aimRange.month ? `${aimRange.month}-01` : aimRange.start;
  const targets = {
    today: { view: aimView, from: today },
    prev: { view: aimView, from: stepCalendar(aimView, aimFrom, -1) },
    next: { view: aimView, from: stepCalendar(aimView, aimFrom, 1) },
    view: (v: CalendarView) => ({ view: v, from: switchAnchor(aimRange, today) }),
  };
  const hrefOf = (to: { view: CalendarView; from: IsoDate; day?: IsoDate }) => `${viewHref(to.view, to.from)}${to.day ? `&day=${to.day}` : ''}`;
  const hrefs = {
    today: hrefOf(targets.today),
    prev: hrefOf(targets.prev),
    next: hrefOf(targets.next),
    view: (v: CalendarView) => hrefOf(targets.view(v)),
  };
  // The picked day stays in the address (?day=), so a reload or Back shows it again.
  const addressDay = useSearchParams().get('day');
  const [picked, setPicked] = useState<IsoDate | null>(null);
  const place = `${view}|${range.start}|${addressDay ?? ''}`;
  const [pickedAt, setPickedAt] = useState(place);
  if (pickedAt !== place) {
    // The address caught up, or other days are shown: it says which day is picked again.
    setPickedAt(place);
    setPicked(null);
    // Back during a save goes where it says: a step still waiting from the days left behind must not undo it.
    setWaiting(null);
  }
  const selected = phoneCalendarDay(range, today, picked ?? IsoDateSchema.safeParse(addressDay).data ?? null);
  const waitingHref = waiting ? hrefOf(waiting) : null;
  useEffect(() => {
    if (held) return;
    if (picked) replaceParam('day', picked, '');
    if (!waitingHref) return;
    // What waited goes once, then the address is in charge again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWaiting(null);
    setPicked(null);
    navigate(router, waitingHref, { scroll: false });
  }, [picked, held, waitingHref, router]);
  const go = (to: { view: CalendarView; from: IsoDate; day?: IsoDate }) => {
    if (held) setWaiting(to);
    else navigate(router, hrefOf(to), { scroll: false });
  };
  const showDay = (date: IsoDate) => {
    if (date >= range.start && date <= range.end) {
      // The latest tap counts: staying on these days drops a step that was still waiting.
      setWaiting(null);
      setPicked(date);
    } else go({ view, from: date, day: date });
  };
  /** Today, ‹ › or a view tapped. */
  const onNavigate = (to: 'today' | 'prev' | 'next' | CalendarView) => {
    // Today shows today at once, whatever day was picked before.
    if (to === 'today') setPicked(held && today >= range.start && today <= range.end ? today : null);
    go(to === 'today' || to === 'prev' || to === 'next' ? targets[to] : targets.view(to));
  };
  const planBars = planBarsForRange(mealPlanSpans, range.start, range.end);

  return (
    <>
      {/* On a phone the bar above already names the client and tab: the heading is for screen readers only there,
          and the two buttons share one compact row, so the calendar starts on the first screen. A past client keeps
          the heading and its "removed" date: there are no buttons to make room for. */}
      <header className={cx(styles.titleRow, pageStyles.trainingHead)}>
        <div className={cx(styles.titleBlock, !readOnly && pageStyles.trainingTitle)}>
          <h2 className={styles.title}>Training</h2>
          {readOnly ? (
            <p className={styles.caption}>
              Past client · removed <LocalDate iso={client.removedAt!} />
            </p>
          ) : (
            <p className={styles.caption}>Assign a program to plan weeks at once, or add a single workout to any day.</p>
          )}
        </div>
        {readOnly ? null : (
          <div className={cx(styles.titleActions, pageStyles.trainingActions)}>
            <Button variant="secondary" className={pageStyles.trainingButton} onClick={() => setAssigning(true)} data-ph-capture-attribute-label="assign_open" data-ph-safe="">
              Assign program
            </Button>
            <Button variant={addVariant} className={addVariant === 'secondary' ? pageStyles.trainingButton : undefined} onClick={() => setAdding(true)} data-add-workout="">+ Add workout</Button>
          </div>
        )}
      </header>

      <OnNow assignments={assignments} today={today} readOnly={readOnly} mealPlans={planBars} onMessage={(m) => say(m)} />

      {/* Only with no workouts anywhere near: with one last week or next week it would say the opposite. */}
      {empty && !hasWorkouts ? (
        <CalendarEmptyState
          firstName={client.firstName}
          onAssign={() => setAssigning(true)}
          onAdd={() => setAdding(true)}
        />
      ) : null}

      <TrainingCalendar
        clientId={client.id}
        view={view}
        range={range}
        days={days}
        today={today}
        selected={selected}
        readOnly={readOnly}
        next={next}
        info={null}
        status={status}
        hrefs={hrefs}
        onPickView={(v) => storeCalendarView(coachId, v)}
        // A sideways swipe steps like ‹ and ›, keeping the page where it is.
        onStep={(step) => go(step < 0 ? targets.prev : targets.next)}
        onNavigate={onNavigate}
        onShowDay={showDay}
        onDropItem={move}
        onAddToDay={(date) => setPicker({ date })}
        menuOf={itemMenu}
        onOpenAdded={(item, date) => setOpenedAdded({ ...item, date })}
        below={anyTime.length > 0 ? <WithoutADay entries={anyTime} clientId={client.id} firstName={firstName} today={today} timeZone={timeZone} readOnly={readOnly} menuOf={anyTimeMenu} /> : null}
      />

      {assigning ? (
        <AssignDialog
          clientId={client.id}
          clientName={client.name}
          programs={programs}
          defaultProgramId={hints.lastProgramId}
          existing={upcomingWorkouts}
          today={today}
          onAssigned={(programName, count, fillNote) => {
            setAssigning(false);
            say(`Assigned ${programName}: ${workoutsText(count)} added.${fillNote ? ` ${fillNote}.` : ''}`);
          }}
          onAddWorkout={() => {
            setAssigning(false);
            setAdding(true);
          }}
          onClose={() => setAssigning(false)}
        />
      ) : null}

      {adding ? (
        <AddWorkoutDialog
          library={library}
          hints={hints}
          today={today}
          dayWorkouts={dayWorkouts}
          onPick={(workout, date) => {
            setAdding(false);
            void schedule(workout, date);
          }}
          onNew={(date) => {
            setAdding(false);
            void openBuilder(date);
          }}
          onClose={() => setAdding(false)}
        />
      ) : null}

      {building ? (
        <WorkoutSheet
          target={{ kind: 'client', clientId: client.id, clientName: client.name, date: building.date, today }}
          units={units}
          workspaceId={workspaceId}
          exercisePrefs={building.prefs}
          onSaved={(saved) => {
            setBuilding(null);
            if (saved.kind !== 'client') return;
            setSavedOnce(true);
            say(`Added ${saved.name} to ${formatShortDay(saved.date)}${saved.library ? ' and saved it to your Library' : ''}.`);
            // Show the day it went on, if it's outside the days on screen.
            if (!onScreen(saved.date)) showDay(saved.date);
          }}
          onClose={() => setBuilding(null)}
        />
      ) : null}

      {blankAsk ? (
        <BlankExercisesDialog
          blanks={blankAsk.blanks}
          onCancel={() => setBlankAsk(null)}
          onAddValues={() => {
            const id = blankAsk.workout.id;
            setBlankAsk(null);
            startNavProgress(`/workouts/${id}`);
            router.push(`/workouts/${id}`);
          }}
          onClientPicks={() => {
            const ask = blankAsk;
            setBlankAsk(null);
            void schedule(ask.workout, ask.date, ask.blanks.map((b) => b.id));
          }}
        />
      ) : null}

      {picker ? (
        <WorkoutPicker
          cellLabel={formatShortDay(picker.date)}
          library={library}
          hints={hints}
          onPick={(w) => {
            void schedule(w, picker.date);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      ) : null}

      {moving ? (
        <MoveDialog
          entry={moving}
          clientName={client.name}
          today={today}
          dayWorkouts={dayWorkouts}
          onMove={(date) => {
            moveWithUndo(moving, date);
            setMoving(null);
          }}
          onClose={() => setMoving(null)}
        />
      ) : null}

      {swapping ? (
        <SwapDialog
          entry={swapping}
          clientName={client.name}
          library={library}
          hints={hints}
          onPick={(w) => {
            swap(swapping, w);
            setSwapping(null);
          }}
          onClose={() => setSwapping(null)}
        />
      ) : null}

      {copying ? (
        // Copy to…: the workout as it is (done ones too, as a fresh plan) onto another day, for this client or others.
        <AssignToClientsDialog
          source={{ kind: 'copy', id: copying.id, name: copying.name, date: copying.date }}
          preselect={[client.id]}
          onDone={(message) => {
            setCopying(null);
            say(message);
          }}
          onClose={() => setCopying(null)}
        />
      ) : null}

      {giving ? (
        <GiveDayDialog
          itemId={giving.id}
          name={giving.name}
          clientName={client.name}
          firstName={firstName}
          today={today}
          dayWorkouts={dayWorkouts}
          returnFocusId={`any-time-menu-${giving.id}`}
          onGive={(date) => {
            void giveDay(giving, date);
            setGiving(null);
          }}
          onClose={() => setGiving(null)}
        />
      ) : null}

      {takingBack ? (
        <TakeBackDialog
          itemId={takingBack.entry.id}
          name={takingBack.entry.name}
          firstName={firstName}
          times={takingBack.times}
          returnFocusId={`any-time-menu-${takingBack.entry.id}`}
          onTakeBack={() => {
            void takeBack(takingBack.entry);
            setTakingBack(null);
          }}
          onClose={() => setTakingBack(null)}
        />
      ) : null}

      {openedAdded ? <AddedWorkoutDialog entry={openedAdded} onClose={() => setOpenedAdded(null)} /> : null}

      {removingAdded ? (
        <RemoveAddedDialog
          entry={removingAdded}
          alone={(days[removingAdded.date] ?? []).length <= 1}
          onRemove={() => {
            remove(removingAdded);
            setRemovingAdded(null);
          }}
          onClose={() => setRemovingAdded(null)}
        />
      ) : null}

      {naming ? (
        <LibraryNameDialog
          entry={naming.entry}
          suggestion={naming.suggestion}
          asDone={naming.asDone}
          onSaved={savedToLibrary}
          onClose={() => setNaming(null)}
        />
      ) : null}

      {deleting ? (
        <DeleteDialog
          entry={deleting}
          clientName={client.name}
          onDelete={() => {
            remove(deleting);
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        />
      ) : null}

      {/* data-overlay-edge: an open ⋯ menu keeps clear of the toast (menu-placement.ts). */}
      <div className={styles.toastRegion} aria-live="assertive" data-overlay-edge="bottom">
        {toast ? (
          <div className={styles.toast}>
            <span>{toast}</span>
            {toast === STALE_DEPLOY_MESSAGE ? <ReloadButton className={styles.smallButton} /> : null}
            {toastLink ? (
              <Link href={toastLink.href} className={styles.smallButton}>
                {toastLink.label}
              </Link>
            ) : null}
            {undoable ? (
              <button
                type="button"
                className={styles.smallButton}
                onClick={() => {
                  if (undoable.kind === 'add') {
                    remove(undoable.entry);
                    say(`Removed ${undoable.entry.name}.`);
                  } else {
                    // move() gives null when it can't (the workout was deleted since, or its old day has passed).
                    const day = formatShortDay(undoable.from);
                    if (move(undoable.entry.id, undoable.from, { ...undoable.entry, date: undoable.to })) say(`Moved ${undoable.entry.name} back to ${day}.`);
                    else say(`Couldn't move ${undoable.entry.name} back to ${day}.`);
                  }
                }}
              >
                Undo
              </button>
            ) : null}
            <button type="button" className={styles.smallButton} onClick={() => say(null)}>
              Dismiss
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}
