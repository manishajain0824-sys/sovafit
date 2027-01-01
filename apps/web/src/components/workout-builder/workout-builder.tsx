'use client';

import type { ErrorCode } from '@caltracker/shared';
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useTransition, type ReactNode, type RefObject } from 'react';
import { useRouter } from 'next/navigation';
import {
  BUILDER_SETS,
  MAX_BLOCKS,
  MAX_CHOICE_OPTIONS,
  MIN_CHOICE_OPTIONS,
  WorkoutDoc,
  addChoice,
  addChoiceOption,
  addSection,
  addRound,
  addDrop,
  addSet,
  addStraightBlocks,
  blockMarks,
  blockCollapsedSummary,
  canJoinWithNext,
  MAX_SUPERSET_EXERCISES,
  exerciseCollapsedLine,
  exerciseRestOff,
  joinWithNext,
  keepRestOff,
  moveBlock,
  moveBlockToSection,
  moveSection,
  removeSection,
  rememberRests,
  restOffForNewExercises,
  restoreRests,
  setExerciseRest,
  splitSuperset,
  renameSection,
  removeSet,
  replaceExercise,
  sectionRuns,
  editSet,
  addSubstitute,
  addSubstituteDrop,
  addSubstituteSet,
  removeSubstitute,
  removeSubstituteSet,
  updateSubstitute,
  updateSubstituteSet,
  withSingleReps,
  toggleExerciseMeasurement,
  updateExerciseOptions,
  applyExercisePrefs,
  exercisesWithoutValues,
  fillEmptySets,
  filledToast,
  markClientPicks,
  showsClientPicks,
  supersetExerciseMark,
  withWeightBasis,
  applyReorder,
  reorderEntries,
  type UnitsLike,
} from '@caltracker/shared';
import type { BlankExercise, ExercisePick, ExercisePrefs, ExerciseTone, IsoDate, RestMemory } from '@caltracker/shared';
import { invalidateExerciseIndex } from '@/lib/exercise-index';
import { exercisePrefs, saveWorkout, type SaveIssue, type SaveWorkoutOutcome } from '@/app/(coach)/workouts/actions';
import { ReloadButton } from '@/components/reload-button';
import { SAVED_CHIP_MS } from '@/components/save-status';
import { Button, Chip, ErrorText, notAContact, PhoneActionBar, TextAreaField } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import { UndoToast } from '@/components/forms/undo-toast';
import { useMediaQuery } from '@/lib/use-media-query';
import { useRemovalUndo } from './removal-undo';
import { fingerprint, reloadAfterDeploy, reloadingForDeploy } from '@/lib/page-draft';
import { RestoredNote, useDraftOwner, usePageDraft } from '@/lib/use-page-draft';
import { takeFromSova } from '@/lib/sova/builder-handoff';
import { useWorkoutDraft } from '@/lib/use-workout-draft';
import { BlankExercisesDialog, BlankExercisesPanel } from './blank-exercises-prompt';
import { SectionHeader } from './section-header';
import { BlockEditor, restState, type BlockActions } from './block-editor';
import { ExercisePicker } from './exercise-picker';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';
import { backOrReplace } from '@/lib/history-back';
import { setFlash } from '@/lib/flash';
import { Icon } from './icons';
import { BuilderMoreMenu } from './builder-more-menu';
import { MoreSheet, PhoneExerciseEditor, PhoneRow, phoneCardHasErrors, type Card } from './phone-builder';
import { ReorderDialog, type ReorderItem } from './reorder-dialog';
import { SupersetBox, SupersetChip } from './superset-switch';
import { restoreTop } from './keep-in-place';
import { useKeyboardOffset } from './use-keyboard-offset';
import styles from './builder.module.css';

/** `date: null`: a workout shared with the client without a day ("Any time"). */
export type BuilderMode = 'library' | { clientName: string; date: IsoDate | null };

type Props = {
  initial: WorkoutDoc;
  units: UnitsLike;
  /** The coach's workspace (from requireCoach), for the exercise picker. */
  workspaceId: string;
  mode: BuilderMode;
  /**
   * Saves instead of saveWorkout (the program builder asks where an edit goes first). Resolving null means the coach
   * went back to editing: nothing was saved and nothing is shown.
   */
  saveWith?: (doc: WorkoutDoc) => Promise<SaveWorkoutOutcome | null>;
  /** The save button's words (default "Save workout"). */
  saveLabel?: string;
  /** Told when the workout gains or loses unsaved changes. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Inside a sheet that guards its own unsaved changes (a program day): no page-level leave guard. */
  embedded?: boolean;
  /** Called after each successful save. Without it, a new library workout moves to /workouts/[id]. */
  onSaved?: (id: string) => void;
  /** True when `initial` has never been saved (it shows no "Saved" status yet). */
  isNew?: boolean;
  /**
   * The page's own title: the builder adds a (visually hidden) h1 with the live name, and the editable name in its
   * top bar is the visible title (UI rules §8: the title shows once). Leave out inside a sheet with its own heading.
   */
  pageTitle?: boolean;
  /** The workspace's remembered measurements and Each side per exercise (loadExercisePrefs). */
  initialPrefs?: Record<string, ExercisePrefs>;
  /** Inside a sheet whose top bar has Save on every size: the bar's own Save stays in the page (the top bar presses it) but isn't shown. */
  hideWideSave?: boolean;
  /** A client's workout: their open flags, shown under the title (FlagReminder, board AS10). */
  reminder?: ReactNode;
  /**
   * A client's workout on its own page: where the coach goes when finished (the client's Training tab). The main
   * button is always there: "Save" while there are changes, else "Done" (goes back). On a phone it is the copper
   * button at the end of the bottom bar, above the keyboard, and its Save also goes back there once saved (saying
   * so); on iPad and desktop Save stays on the page (as in the Library) and then turns into Done.
   */
  doneHref?: string;
  /** Whose page `doneHref` is (a client's id): its "Saved …" message is left for that client's page only. */
  doneScope?: string;
};

type Picker =
  | { kind: 'straight' }
  | { kind: 'choice' }
  | { kind: 'addOption'; blockId: string }
  | { kind: 'swap'; blockId: string; exId: string; name: string }
  | { kind: 'substitute'; blockId: string; exId: string; name: string; exclude: string[] };

const makeId = () => crypto.randomUUID();
/** A card's line for an exercise left open on purpose: "Client picks · 3 sets" (board WB2). */
const withPicks = (e: WorkoutDoc['blocks'][number]['exercises'][number], line: string) => (showsClientPicks(e) ? `Client picks · ${line}` : line);
const NO_PREFS: Record<string, ExercisePrefs> = {};
/** The most exercises "+ Exercise" adds in one go (a workout holds up to 30 blocks). */
const STRAIGHT_PICK_MAX = 10;
/**
 * The builder's width from which it shows two panes (keep in step with @container builder-layout in the CSS): 1000 px,
 * so an iPad in landscape gets them too (the builder is 1024 px on a 1180 px iPad, 1054 px on a 1366 px one), while an
 * iPad in portrait (868 px) and a 1280 px laptop (968 px) keep the cards. Never inside a sheet (a program day, a
 * client's workout): the coach keeps one column there, on desktop too (head coach, 8 Dec).
 */
const WIDE_MIN = 1000;
/** Wide screens: how far below the right pane's top an exercise's card must start to count as the one being read. */
const PANE_SPY_PX = 48;

/**
 * Wide screens: scrolls the right pane (on its own) to an exercise's card. While that smooth scroll runs, `lock` is
 * set, so the pane's scroll handler doesn't pick the exercises it passes on the way.
 */
function scrollPaneTo(pane: HTMLElement | null, key: string, lock: RefObject<ReturnType<typeof setTimeout> | null>) {
  const card = pane?.querySelector<HTMLElement>(`[data-pane-card="${CSS.escape(key)}"]`);
  if (!pane || !card) return;
  if (lock.current) clearTimeout(lock.current);
  const unlock = () => {
    if (lock.current) clearTimeout(lock.current);
    lock.current = null;
    pane.removeEventListener('scrollend', unlock);
  };
  // Until the smooth scroll has finished (or 1.5 s, for browsers without scrollend).
  lock.current = setTimeout(unlock, 1500);
  pane.addEventListener('scrollend', unlock, { once: true });
  scrollWithin(pane, card, 'start', true);
}

/** Scrolls `container` (and only it, never the page) so `el` is at its top ('start') or just in sight ('nearest'). */
function scrollWithin(container: HTMLElement, el: HTMLElement, block: 'start' | 'nearest', smooth: boolean) {
  const c = container.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const pad = 8;
  let delta = 0;
  if (block === 'start') delta = r.top - c.top - pad;
  else if (r.top < c.top + pad) delta = r.top - c.top - pad;
  else if (r.bottom > c.bottom - pad) delta = Math.min(r.bottom - c.bottom + pad, r.top - c.top - pad);
  if (Math.abs(delta) < 1) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  container.scrollTo({ top: container.scrollTop + delta, behavior: smooth && !still ? 'smooth' : 'auto' });
}

/**
 * A new library workout moves to /workouts/[id] after its first save, which mounts a fresh builder. This remembers
 * that save (in this browser tab only) so the new page still shows "✓ Saved" for the rest of its few seconds.
 */
let lastNewSave: { id: string; at: number } | null = null;

/**
 * Turns schema issue paths (indexes into the saved doc) into keys by row id, so a message stays on its row even if
 * blocks move afterwards. Unknown paths go under 'general'.
 */
function issuesByKey(doc: WorkoutDoc, issues: readonly SaveIssue[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (key: string, message: string) => {
    const list = out.get(key) ?? [];
    if (!list.includes(message)) out.set(key, [...list, message]);
  };
  for (const { path, message } of issues) {
    const [top, bi, , ei, , si] = path;
    if (top === 'name' || top === 'notes') {
      add(top, message);
      continue;
    }
    if (top === 'sections') {
      const section = typeof bi === 'number' ? doc.sections[bi] : undefined;
      add(section ? `section:${section.id}` : 'general', message);
      continue;
    }
    const block = typeof bi === 'number' ? doc.blocks[bi] : undefined;
    if (top !== 'blocks' || !block) {
      add(top === 'blocks' ? 'blocks' : 'general', message);
      continue;
    }
    const ex = typeof ei === 'number' ? block.exercises[ei] : undefined;
    if (ex && path[4] === 'substitutes') {
      // ['blocks', bi, 'exercises', ei, 'substitutes', subIndex, 'sets', setIndex, ...]
      const sub = typeof path[5] === 'number' ? ex.substitutes[path[5]] : undefined;
      const subSet = sub && typeof path[7] === 'number' ? sub.sets[path[7]] : undefined;
      if (subSet) add(`set:${subSet.id}`, message);
      else if (sub) add(`substitute:${sub.id}`, message);
      else add(`exercise:${ex.id}`, message);
      continue;
    }
    if (ex && path[4] === 'tempo') {
      add(`tempo:${ex.id}`, message);
      continue;
    }
    const set = ex && typeof si === 'number' ? ex.sets[si] : undefined;
    if (set) add(`set:${set.id}`, message);
    else if (ex) add(`exercise:${ex.id}`, message);
    else add(`block:${block.id}`, message);
  }
  return out;
}

/** A block's name in "Move to…": the exercise, or the group's exercises. */
function blockTitle(block: WorkoutDoc['blocks'][number]): string {
  const names = block.exercises.map((e) => e.exerciseName);
  if (block.kind === 'superset') return `Superset: ${names.join(' + ')}`;
  if (block.kind === 'choice') return `Pick one: ${names.join(' or ')}`;
  return names[0] ?? '';
}

/** "A and B", "A, B and C": a superset's exercises for its box's name. */
function nameList(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The exercises whose Rest checkbox reads as off (every rest they show is 0), when the builder opens. */
function restOffIn(doc: WorkoutDoc): Set<string> {
  return new Set(doc.blocks.flatMap((b) => b.exercises.flatMap((e, ei) => (exerciseRestOff(b, ei) === true ? [e.id] : []))));
}

const formatDay = (date: IsoDate) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(`${date}T00:00:00Z`),
  );

export function WorkoutBuilder({
  initial,
  units,
  workspaceId,
  mode,
  onSaved,
  isNew = false,
  initialPrefs = NO_PREFS,
  saveWith,
  saveLabel = 'Save workout',
  onDirtyChange,
  embedded = false,
  hideWideSave = false,
  reminder,
  pageTitle = false,
  doneHref,
  doneScope = '',
}: Props) {
  const router = useRouter();
  // One rep count per set: an older range (10–12) shows, and saves, as its top number. Not an unsaved change by itself.
  const [doc, setDoc] = useState<WorkoutDoc>(() => withSingleReps(initial));
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(withSingleReps(initial)));
  const [everSaved, setEverSaved] = useState(!isNew);
  const [savedAt, setSavedAt] = useState<number | null>(() =>
    lastNewSave?.id === initial.id && Date.now() - lastNewSave.at < SAVED_CHIP_MS ? lastNewSave.at : null,
  );
  const [errors, setErrors] = useState<Map<string, string[]>>(new Map());
  const [formError, setFormError] = useState<ErrorCode | null>(null);
  // Why the database refused the save, when it is a known rule (shown under the general message).
  const [formReason, setFormReason] = useState<string | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  // iPad portrait folds every card to one line and opens one at a time (wider screens ignore this). A card is a
  // block, or one exercise of a superset (keyed by the exercise's id).
  const [openId, setOpenId] = useState<string | null>(null);
  // iPhone: the card open in the full-screen exercise editor.
  const [editing, setEditing] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const nameId = useId();
  // The large title shrinks once the page scrolls (the sentinel just above the top bar leaves the screen).
  const topSentinel = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = topSentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setCompact(entry ? !entry.isIntersecting : false));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // Exercises whose Rest checkbox is off. Not in the saved workout: it reads back from the rests (all 0).
  const [restOff, setRestOff] = useState<ReadonlySet<string>>(() => restOffIn(initial));
  /** Every edit goes through here, so an exercise whose Rest is off never gains a rest (a split or a new set). */
  const change = (fn: (d: WorkoutDoc) => WorkoutDoc, off: ReadonlySet<string> = restOff) => setDoc((d) => keepRestOff(fn(d), off));
  // True from a pick in "+ Exercise" or "+ Pick one" until the new block shows (a split also makes a block).
  const adding = useRef(false);
  const knownBlocks = useRef<Set<string>>(new Set(initial.blocks.map((b) => b.id)));
  const [pending, startTransition] = useTransition();
  const saveBarRef = useRef<HTMLDivElement>(null);
  useKeyboardOffset(saveBarRef);
  // The top bar's height as --bar-h, so the wide screens' exercise list sticks just under it.
  useEffect(() => {
    const bar = saveBarRef.current;
    const root = builderRef.current;
    if (!bar || !root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => root.style.setProperty('--bar-h', `${bar.getBoundingClientRect().height}px`));
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);
  const dirty = useMemo(() => JSON.stringify(doc) !== savedJson, [doc, savedJson]);
  // The workout as it is now, for a save that finishes after more typing (it then stays on the page).
  const latestDoc = useRef(doc);
  // The save under way came from the phone's bottom-bar Save on a client's workout (it closes the page once saved).
  const leaveAfterSave = useRef(false);
  useEffect(() => {
    latestDoc.current = doc;
  }, [doc]);
  // Unsaved changes survive a reload, a deploy's automatic one included (lib/page-draft.ts). Not inside a sheet (a
  // program day, a calendar day): it doesn't reopen after a reload, so there it keeps the reload message instead.
  const savedPrint = useMemo(() => (isNew && !everSaved ? 'new' : fingerprint(savedJson)), [isNew, everSaved, savedJson]);
  const draft = usePageDraft<WorkoutDoc>({
    scope: `workout:${isNew ? 'new' : initial.id}`,
    base: savedPrint,
    value: doc,
    dirty,
    parse: (raw) => (raw && typeof raw === 'object' && Array.isArray((raw as { blocks?: unknown }).blocks) ? (raw as WorkoutDoc) : null),
    onRestore: (d) => {
      setDoc(d);
      setRestOff(restOffIn(d));
    },
    enabled: !embedded,
  });
  // "Open in the builder" in Sova's chat: its draft opens here once, unsaved, under this page's own workout id.
  const owner = useDraftOwner();
  useEffect(() => {
    const sova = isNew && !embedded && owner ? takeFromSova(owner) : null;
    if (!sova) return;
    const d = withSingleReps({ ...sova, id: initial.id });
    knownBlocks.current = new Set(d.blocks.map((b) => b.id));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this tab's storage, which the server doesn't have
    setDoc(d);
    setRestOff(restOffIn(d));
  }, [isNew, embedded, owner, initial.id]);
  // A copy in this browser's storage (survives a closed tab and a save that keeps failing), offered back on reopen.
  // Also inside a sheet (a program day), where the page draft above is off.
  const localDraft = useWorkoutDraft<WorkoutDoc>({
    workoutId: initial.id,
    savedJson,
    dirty,
    doc,
    parse: (raw) => (raw && typeof raw === 'object' && Array.isArray((raw as { blocks?: unknown }).blocks) ? (raw as WorkoutDoc) : null),
    restored: draft.kept,
  });
  // The workspace's remembered choices per exercise: read with the page, then again after each save. A ref, not
  // state: the picker may hold an onPick from an earlier render.
  const prefs = useRef<Record<string, ExercisePrefs>>(initialPrefs);
  const [prefsVersion, setPrefsVersion] = useState(0);
  useEffect(() => {
    if (prefsVersion === 0) return;
    let live = true;
    void exercisePrefs()
      .then((p) => {
        if (live) prefs.current = p;
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [prefsVersion]);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  // A newly added exercise (or group) opens, so the coach can fill it in straight away, and scrolls into view.
  const builderRef = useRef<HTMLDivElement>(null);
  const scrollToId = useRef<string | null>(null);
  useEffect(() => {
    const added = doc.blocks.find((b) => !knownBlocks.current.has(b.id));
    knownBlocks.current = new Set(doc.blocks.map((b) => b.id));
    if (added && adding.current) {
      adding.current = false;
      scrollToId.current = added.id;
      setOpenId(added.id);
    }
  }, [doc.blocks]);
  useEffect(() => {
    const id = scrollToId.current;
    if (id === null || id !== openId) return;
    scrollToId.current = null;
    // Wide screens: the right pane shows it (the left row follows). Otherwise the card, or on an iPhone its row (the
    // other layout is hidden).
    if (!embedded && layoutRef.current && layoutRef.current.getBoundingClientRect().width >= WIDE_MIN) {
      scrollPaneTo(paneEditorRef.current, id, paneScrollLock);
      return;
    }
    const el = [...(builderRef.current?.querySelectorAll(`[data-card-id="${CSS.escape(id)}"]`) ?? [])].find(
      (x) => x.getClientRects().length > 0,
    );
    if (!el) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Phones and iPad portrait: the exercise's top just under the top Save bar (scroll-margin-top). Wider screens
    // only scroll when it is out of sight.
    const narrow = window.matchMedia('(max-width: 899.98px)').matches;
    el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: narrow ? 'start' : 'nearest' });
  }, [openId, embedded]);

  // A page of its own: Back, links and closing the tab ask before losing unsaved changes. Inside a sheet (a program
  // day) the sheet asks instead, so only closing the tab is guarded here.
  // Opened straight from a link with nothing behind it: Discard on Back goes to the list it belongs to.
  const guard = useUnsavedGuard(dirty && !embedded, { parentHref: mode === 'library' ? '/workouts' : undefined });
  useEffect(() => {
    if (!dirty || !embedded) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (reloadingForDeploy()) return;
      e.preventDefault();
      // Older browsers need returnValue set to show the prompt.
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, embedded]);

  // Board WB2: exercises with no values ask once before saving; blank sets under a filled one fill themselves.
  const [blankAsk, setBlankAsk] = useState<BlankExercise[] | null>(null);
  type FillUndo = { text: string; before: WorkoutDoc; after: WorkoutDoc; afterJson: string };
  const [fillToast, setFillToast] = useState<FillUndo | null>(null);
  // "Removed … · Undo" for the bin, the menu and the phone's Delete: in the phone's bottom bar on a phone, else in the corner.
  const phone = useMediaQuery('(max-width: 599.98px)');
  const removal = useRemovalUndo(doc, () => latestDoc.current, (fn) => change(fn), phone && !embedded);
  // An Undo pressed while that save is still running waits for it to finish (the save would put the fill back).
  const saving = useRef(false);
  const queuedUndo = useRef<FillUndo | null>(null);
  /** Puts the blanks back (unsaved again), unless the coach has changed the workout since. */
  const undoFill = (t: FillUndo) => setDoc((cur) => (cur === t.after || JSON.stringify(cur) === t.afterJson ? t.before : cur));

  /** Back to `doneHref` (the client's Training tab): the guard's history entry off first; `message` shows there. */
  function leave(message: string | null) {
    if (!doneHref) return;
    if (message) setFlash(doneScope, message);
    void guard.release().then(() => backOrReplace(router, doneHref));
  }

  /** A Save button: `closes` when it is the phone's Save on a client's workout (back to Training once saved). */
  function pressSave(closes: boolean) {
    leaveAfterSave.current = closes;
    save();
  }

  function save() {
    // Nothing to save: "Done" just goes back.
    if (doneHref && !dirty && !pending) {
      leave(null);
      return;
    }
    setFormError(null);
    setFormReason(null);
    // Weight per side follows the equipment (board WB4): dumbbells and kettlebells per dumbbell, the rest total.
    const based = withWeightBasis(doc);
    // Fields to fix (a name, a bad tempo, an empty section) come first; the question only once they are fine.
    if (!showIssues(based)) return;
    const blanks = exercisesWithoutValues(based);
    if (blanks.length > 0) {
      setBlankAsk(blanks);
      return;
    }
    saveDoc(based);
  }

  /** "Add values": the first blank exercise opens with set 1's first box focused. Nothing is saved. */
  function focusBlank(b: BlankExercise) {
    const block = doc.blocks.find((x) => x.id === b.blockId);
    const key = block?.kind === 'superset' ? b.id : b.blockId;
    setOpenId(key);
    if (window.matchMedia('(max-width: 599.98px)').matches) setEditing(key);
    const label = `${b.name} set 1`;
    // After the card (or the phone's exercise editor) has opened.
    setTimeout(() => {
      const row = [...document.querySelectorAll<HTMLElement>('[role="group"]')].find(
        (el) => el.getAttribute('aria-label') === label && el.getClientRects().length > 0,
      );
      row?.querySelector<HTMLInputElement>('input')?.focus();
    }, 150);
  }

  /** Shows the doc's field problems, as a save does; true when there are none. */
  function showIssues(d: WorkoutDoc): boolean {
    const parsed = WorkoutDoc.safeParse(d);
    if (parsed.success) return true;
    const issues = parsed.error.issues.map((i) => ({
      path: i.path.filter((p): p is string | number => typeof p !== 'symbol'),
      message: i.message,
    }));
    setErrors(issuesByKey(d, issues));
    setFormError('workout_fields_invalid');
    return false;
  }

  function saveDoc(start: WorkoutDoc) {
    // Undo takes back the fill only (a Client picks answer stays).
    const before = start;
    const { doc: next, filled, fromSet1 } = fillEmptySets(start);
    const parsed = WorkoutDoc.safeParse(next);
    if (!parsed.success) {
      showIssues(next);
      return;
    }
    // The editor shows what is saved: the filled sets (dashed, following set 1) and the marks.
    if (next !== doc) setDoc(next);
    if (filled > 0) removal.dismiss();
    setFillToast(filled > 0 ? { text: filledToast(filled, fromSet1), before, after: next, afterJson: JSON.stringify(parsed.data) } : null);
    const snapshot = next;
    const data = parsed.data;
    startTransition(async () => {
      saving.current = true;
      try {
        await runSave();
      } finally {
        saving.current = false;
        const q = queuedUndo.current;
        queuedUndo.current = null;
        if (q) undoFill(q);
      }
    });
    async function runSave() {
      let outcome: SaveWorkoutOutcome | null;
      try {
        outcome = await (saveWith ?? saveWorkout)(data);
      } catch (e) {
        const code = failureCode(e, 'save_offline');
        // After a deploy: reload once to pick up the new version; the draft brings these changes back.
        if (code === 'stale_deploy' && !embedded && reloadAfterDeploy()) return;
        setFormError(code);
        return;
      }
      if (outcome === null) return;
      // A saved workout changes the coach's "recently used" list.
      if (outcome.ok) {
        invalidateExerciseIndex();
        setPrefsVersion((v) => v + 1);
        localDraft.saved(outcome.id);
      }
      if (!outcome.ok) {
        setErrors(issuesByKey(snapshot, outcome.issues ?? []));
        setFormError(outcome.code);
        setFormReason('reason' in outcome && outcome.reason ? outcome.reason : null);
        return;
      }
      setErrors(new Map());
      // Keep any edits made while saving; they still count as unsaved.
      setSavedJson(JSON.stringify(data));
      setDoc((cur) => (cur === snapshot ? data : cur));
      setEverSaved(true);
      const at = Date.now();
      setSavedAt(at);
      if (onSaved) onSaved(outcome.id);
      else if (doneHref && leaveAfterSave.current) {
        // The phone's Save, saved: back to the client's Training tab, which says so. Not when it filled blank sets (the
        // "Filled N sets · Undo" toast stays here, and the button says Done), with an Undo waiting for this save, or
        // when the coach typed while it saved.
        const typed = latestDoc.current !== snapshot && JSON.stringify(latestDoc.current) !== JSON.stringify(data);
        if (filled === 0 && queuedUndo.current === null && !typed) leave(`Saved ${data.name}.`);
      } else if (mode === 'library' && isNew) {
        lastNewSave = { id: outcome.id, at };
        // Saved, so nothing to guard: take the guard's history entry off first, then swap the address.
        void guard.release().then(() => router.replace(`/workouts/${outcome.id}`));
      }
    }
  }


  function onPick(picked: ExercisePick[]) {
    const p = picker;
    setPicker(null);
    adding.current = p?.kind === 'straight' || p?.kind === 'choice';
    // Each exercise starts with the measurements and Each side this workspace last saved it with (not a substitute,
    // which keeps its own kind).
    const exs = p?.kind === 'substitute' ? picked : picked.map((x) => applyExercisePrefs(x, prefs.current[x.id]));
    const [ex] = exs;
    if (!p || !ex) return;
    const op = (d: WorkoutDoc): WorkoutDoc => {
      switch (p.kind) {
        case 'straight':
          // Several picks: each becomes its own straight block, in the order they were picked.
          return addStraightBlocks(d, exs, makeId, BUILDER_SETS);
        case 'choice':
          return exs.length >= MIN_CHOICE_OPTIONS ? addChoice(d, exs, makeId, BUILDER_SETS) : d;
        case 'addOption':
          return addChoiceOption(d, p.blockId, ex, makeId, BUILDER_SETS);
        case 'swap':
          return replaceExercise(d, p.blockId, p.exId, ex);
        case 'substitute':
          return addSubstitute(d, p.blockId, p.exId, ex, makeId);
      }
    };
    // #38: a new exercise starts with Rest off (the coach turns it on per exercise). A swap keeps its Rest, and a
    // substitute follows its exercise. The ids are new only once the op has run, so it runs here, on this doc.
    const next = op(doc);
    const off = restOffForNewExercises(doc, next, restOff);
    if (off !== restOff) setRestOff(off);
    setDoc(keepRestOff(next, off));
  }

  // The Superset chip just pressed: it moves (into or out of a superset's box), so it gets focus back once the list
  // has changed.
  const refocusLink = useRef<string | null>(null);
  // Where that chip was on screen when pressed: its cards are drawn afresh (new ids), and the chip is put back at the
  // same height, so the list (a program day's sheet) doesn't jump (coach report 2026-12-08). Before paint.
  const linkTop = useRef<number | null>(null);
  const chipNamed = (label: string) =>
    [...(builderRef.current?.querySelectorAll<HTMLElement>('[data-link-label]') ?? [])].find(
      (el) => el.dataset.linkLabel === label && el.getClientRects().length > 0,
    );
  useLayoutEffect(() => {
    const label = refocusLink.current;
    const top = linkTop.current;
    if (label === null) return;
    refocusLink.current = null;
    linkTop.current = null;
    const chip = chipNamed(label);
    if (!chip) return;
    if (top !== null) restoreTop<HTMLElement>(chip, top, (n) => getComputedStyle(n).overflowY, document.scrollingElement);
    // preventScroll: the chip is already where it was; focus must not scroll it again.
    if (document.activeElement !== chip && (document.activeElement === null || document.activeElement === document.body)) chip.focus({ preventScroll: true });
  }, [doc]);

  // The rests a Superset switch changed when it went on, so turning it off again gives them back (see restoreRests).
  const joinedRests = useRef<RestMemory>({});

  /**
   * A Superset switch. Exercises that move to another block get new ids, so the Rest checkboxes follow them by place
   * (a join or split never changes the order of the exercises).
   */
  function toggleLink(op: (d: WorkoutDoc) => WorkoutDoc, splitting: boolean) {
    let next = op(doc);
    // Nothing changed (blocked): drop the pending refocus, or a later unrelated change would steal focus.
    if (next === doc) {
      refocusLink.current = null;
      linkTop.current = null;
      return;
    }
    if (splitting) next = restoreRests(doc, next, joinedRests.current);
    else joinedRests.current = { ...joinedRests.current, ...rememberRests(doc, next) };
    const ids = (d: WorkoutDoc) => d.blocks.flatMap((b) => b.exercises.map((e) => e.id));
    const before = ids(doc);
    const after = ids(next);
    const off = new Set(after.filter((_, i) => restOff.has(before[i]!)));
    setRestOff(off);
    setDoc(keepRestOff(next, off));
  }

  const actionsFor = (blockId: string): BlockActions => ({
    onAddOption: () => setPicker({ kind: 'addOption', blockId }),
    onMoveToSection: (sectionId) => change((d) => moveBlockToSection(d, blockId, sectionId)),
    onRemoveBlock: () => {
      setFillToast(null);
      removal.removeBlock(blockId);
    },
    onSwap: (exId) => {
      const name = doc.blocks.find((b) => b.id === blockId)?.exercises.find((e) => e.id === exId)?.exerciseName ?? '';
      setPicker({ kind: 'swap', blockId, exId, name });
    },
    onRemoveExercise: (exId) => {
      setFillToast(null);
      removal.removeExercise(blockId, exId);
    },
    // No doc-op for exercise notes: it is a plain field with no rules to keep.
    onExerciseNote: (exId, note) =>
      change((d) => ({
        ...d,
        blocks: d.blocks.map((b) =>
          b.id !== blockId ? b : { ...b, exercises: b.exercises.map((e) => (e.id === exId ? { ...e, note } : e)) },
        ),
      })),
    onAddSet: (exId) => change((d) => addSet(d, blockId, exId, makeId)),
    onAddRound: () => change((d) => addRound(d, blockId, makeId)),
    onRemoveSet: (exId, setId) => change((d) => removeSet(d, blockId, exId, setId)),
    // Auto-fill (board WB1): set 1's values flow on to the later sets that still follow it.
    onUpdateSet: (exId, setId, patch) => change((d) => editSet(d, blockId, exId, setId, patch)),
    onAddDrop: (exId, setId) => change((d) => addDrop(d, blockId, exId, setId, makeId)),
    onToggleMeasurement: (exId, m) => change((d) => toggleExerciseMeasurement(d, blockId, exId, m)),
    onToggleRest: (exId, on) => {
      const next = new Set(restOff);
      if (on) next.delete(exId);
      else next.add(exId);
      setRestOff(next);
      change((d) => setExerciseRest(d, blockId, exId, on), next);
    },
    onExerciseOptions: (exId, patch) => change((d) => updateExerciseOptions(d, blockId, exId, patch)),
    onAddSubstitute: (exId) => {
      const ex = doc.blocks.find((b) => b.id === blockId)?.exercises.find((e) => e.id === exId);
      // The planned exercise and its substitutes can't be picked again (addSubstitute would refuse them).
      const exclude = ex ? [ex.exerciseId, ...ex.substitutes.map((s) => s.exerciseId)] : [];
      setPicker({ kind: 'substitute', blockId, exId, name: ex?.exerciseName ?? '', exclude });
    },
    substitute: (exId, subId) => ({
      onRemove: () => change((d) => removeSubstitute(d, blockId, exId, subId)),
      onNote: (note) => change((d) => updateSubstitute(d, blockId, exId, subId, { note })),
      onAddSet: () => change((d) => addSubstituteSet(d, blockId, exId, subId, makeId)),
      onRemoveSet: (setId) => change((d) => removeSubstituteSet(d, blockId, exId, subId, setId)),
      onUpdateSet: (setId, patch) => change((d) => updateSubstituteSet(d, blockId, exId, subId, setId, patch)),
      onAddDrop: (setId) => change((d) => addSubstituteDrop(d, blockId, exId, subId, setId, makeId)),
    }),
  });

  // Headings and cards in order. A section with no exercises yet still shows its heading, where it belongs. A
  // superset is one card per exercise (shown together in one box); between two cards of one section sits the Superset
  // chip (not next to a pick-one group). Badges come from blockMarks: 1, then a superset's 1, 2 in colour, then 3…
  const { items, cards, reorderItems, tones } = useMemo(() => {
    type Siblings = Array<{ id: string; index: number; title: string }>;
    type Item =
      | { kind: 'section'; section: { id: string; name: string }; empty: boolean }
      | { kind: 'card'; card: Card; index: number; siblings: Siblings };
    const out: Item[] = [];
    const flat: Card[] = [];
    // Each superset's box colour, by its place among the workout's supersets (blue, orange, teal, olive, then again),
    // so two supersets next to each other are easy to tell apart.
    const tones = new Map<string, ExerciseTone>(doc.blocks.filter((b) => b.kind === 'superset').map((b, i) => [b.id, supersetExerciseMark(i).tone]));
    const reorder = new Map<string, ReorderItem>(
      doc.blocks.map((b) => [
        b.id,
        { id: b.id, kind: b.kind, tag: b.kind === 'superset' ? 'Superset' : b.kind === 'choice' ? 'Pick one' : null, names: b.exercises.map((e) => e.exerciseName) },
      ]),
    );
    const shown = new Set<string>();
    const showEmptyThrough = (upTo: number) => {
      doc.sections.forEach((sec, i) => {
        if (i < upTo && !shown.has(sec.id) && !doc.blocks.some((b) => b.sectionId === sec.id)) {
          shown.add(sec.id);
          out.push({ kind: 'section', section: sec, empty: true });
        }
      });
    };
    // One badge per card (blockMarks): every block is one numbered step, a superset's exercises their number on their
    // exercise colour (1, 2… : no letters).
    const badgeList = blockMarks(doc.blocks).map((marks) => marks.map((m) => m.text));
    const badges = new Map(doc.blocks.map((b, i) => [b.id, badgeList[i]!]));
    const blockCards = (b: WorkoutDoc['blocks'][number]): Card[] => {
      if (b.kind === 'superset') {
        return b.exercises.map((e, ei) => ({
          key: e.id,
          block: b,
          member: ei,
          badge: badges.get(b.id)![ei]!,
          title: e.exerciseName,
          line: withPicks(e, exerciseCollapsedLine(e, units, { rest: restState(b, ei, restOff) === true })),
          link: null,
        }));
      }
      if (b.kind === 'choice') {
        const sum = blockCollapsedSummary(b, units);
        return [{ key: b.id, block: b, badge: badges.get(b.id)![0]!, title: b.exercises.map((e) => e.exerciseName).join(' or '), line: `${sum.title} · ${sum.line}`, link: null }];
      }
      const e = b.exercises[0]!;
      return [{ key: b.id, block: b, badge: badges.get(b.id)![0]!, title: e.exerciseName, line: withPicks(e, exerciseCollapsedLine(e, units, { rest: restState(b, 0, restOff) === true })), link: null }];
    };
    for (const run of sectionRuns(doc.blocks, doc.sections)) {
      if (run.section) {
        showEmptyThrough(doc.sections.findIndex((x) => x.id === run.section!.id));
        shown.add(run.section.id);
        out.push({ kind: 'section', section: run.section, empty: false });
      }
      const siblings = run.blockIndexes.map((bi) => ({ id: doc.blocks[bi]!.id, index: bi, title: blockTitle(doc.blocks[bi]!) }));
      const runCards = run.blockIndexes.flatMap((bi) => blockCards(doc.blocks[bi]!).map((card) => ({ card, index: bi })));
      runCards.forEach(({ card, index }, k) => {
        const next = runCards[k + 1]?.card;
        if (next && card.block.kind !== 'choice' && next.block.kind !== 'choice') {
          const together = next.block.id === card.block.id;
          const blockId = card.block.id;
          const label = `Superset ${card.title} with ${next.title}`;
          card.link = {
            on: together,
            label,
            blocked: together
              ? doc.blocks.length >= MAX_BLOCKS
                ? `A workout holds at most ${MAX_BLOCKS} exercises and groups.`
                : null
              : canJoinWithNext(doc, blockId)
                ? null
                : `Supersets hold up to ${MAX_SUPERSET_EXERCISES} exercises`,
            onToggle: () => {
              refocusLink.current = label;
              linkTop.current = chipNamed(label)?.getBoundingClientRect().top ?? null;
              toggleLink(together ? (d) => splitSuperset(d, blockId, next.member!, makeId) : (d) => joinWithNext(d, blockId, makeId), together);
            },
          };
        }
        flat.push(card);
        out.push({ kind: 'card', card, index, siblings });
      });
    }
    showEmptyThrough(doc.sections.length);
    return { items: out, cards: flat, reorderItems: reorder, tones };
    // `change` is new each render but only reads restOff, which is listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, units, restOff]);

  // A workout holds at most 30 blocks, so "+ Exercise" offers only the room that is left (and at most 10 at once).
  const room = MAX_BLOCKS - doc.blocks.length;
  const straightMax = Math.max(1, Math.min(STRAIGHT_PICK_MAX, room));
  const full = room <= 0;
  const fullNote = `A workout holds at most ${MAX_BLOCKS} exercises and groups. Remove one to add another.`;
  const sectionsFull = doc.sections.length >= 10;
  const addSectionNamed = (name: string) => change((d) => addSection(d, name, makeId));

  // An empty workout: one line in the list itself. "+ Exercise" is always in view (the top bar, or the bottom bar on a
  // phone), so the empty list doesn't repeat it.
  const emptyState = (
    <div className={styles.emptyState}>
      <p className={styles.caption}>No exercises yet.</p>
    </div>
  );

  const pickerTitle =
    picker?.kind === 'straight'
      ? 'Add exercises'
      : picker?.kind === 'swap'
        ? `Swap ${picker.name}`
        : picker?.kind === 'substitute'
          ? `Add a substitute for ${picker.name}`
          : picker?.kind === 'choice'
            ? 'Add a pick-one group'
            : picker?.kind === 'addOption'
              ? 'Add an option to the pick-one group'
              : '';

  // Wide screens: the card shown in the right pane. It is openId when that card still exists; otherwise (it was
  // removed, or a Superset switch gave its exercise a new id) the card now at the same place, so a removal selects a
  // neighbour and nothing selected means the first card.
  // Whether the two panes show (the builder has WIDE_MIN px or more, as the container query in builder.module.css).
  // Then only the panes render their exercises, else only the cards: no hidden second copy of an exercise's boxes.
  // Measured before the first paint, so the right pane is never empty for a frame.
  const layoutRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = layoutRef.current;
    if (!el) return;
    const measure = () => setWide(!embedded && el.getBoundingClientRect().width >= WIDE_MIN);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [embedded]);
  const [paneAt, setPaneAt] = useState(0);
  const openAt = cards.findIndex((c) => c.key === openId);
  const selectedAt = cards.length === 0 ? -1 : openAt >= 0 ? openAt : Math.min(paneAt, cards.length - 1);
  if (selectedAt >= 0 && selectedAt !== paneAt) setPaneAt(selectedAt);
  // On wide screens a selection by place becomes a selection by key, so a move (Move to top, Move to…, Reorder, a
  // section move) keeps the same exercise in the right pane.
  if (wide && openAt < 0 && selectedAt >= 0) setOpenId(cards[selectedAt]!.key);
  const selectedKey = selectedAt >= 0 ? cards[selectedAt]!.key : null;
  const paneEditorRef = useRef<HTMLElement>(null);
  const paneListRef = useRef<HTMLElement>(null);
  // While a click on a row scrolls the right pane, its own scrolling doesn't change the picked row.
  const paneScrollLock = useRef<ReturnType<typeof setTimeout> | null>(null);
  // After the picked exercise is deleted from the right pane, focus goes to the row picked in its place.
  const focusRowNext = useRef(false);
  useEffect(() => {
    if (!focusRowNext.current || selectedKey === null) return;
    focusRowNext.current = false;
    paneListRef.current?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(selectedKey)}"]`)?.focus();
  }, [selectedKey]);
  // The picked row stays in sight in the left pane as the right pane scrolls past its exercises.
  useEffect(() => {
    const list = paneListRef.current;
    if (!wide || !list || selectedKey === null) return;
    const row = list.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(selectedKey)}"]`);
    if (row) scrollWithin(list, row, 'nearest', false);
  }, [wide, selectedKey]);
  const paneActions = (blockId: string): BlockActions => {
    const a = actionsFor(blockId);
    return {
      ...a,
      onRemoveBlock: () => {
        focusRowNext.current = true;
        a.onRemoveBlock();
      },
      onRemoveExercise: (exId) => {
        focusRowNext.current = true;
        a.onRemoveExercise(exId);
      },
    };
  };
  /** Wide screens: the right pane scrolls (on its own) to the exercise's card. */
  const showInPane = (key: string) => scrollPaneTo(paneEditorRef.current, key, paneScrollLock);
  const selectCard = (key: string) => {
    setOpenId(key);
    showInPane(key);
  };
  /** The right pane scrolled by the coach: the exercise at its top is the picked one (its row lights up). */
  const onPaneScroll = () => {
    const pane = paneEditorRef.current;
    if (!pane || paneScrollLock.current) return;
    const top = pane.getBoundingClientRect().top + PANE_SPY_PX;
    let key: string | null = null;
    for (const el of pane.querySelectorAll<HTMLElement>('[data-pane-card]')) {
      if (el.getBoundingClientRect().top > top) break;
      key = el.dataset.paneCard ?? null;
    }
    // Scrolled to the very end: the last exercise, even when it is too short to reach the top.
    if (pane.scrollTop > 0 && pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2) key = cards[cards.length - 1]?.key ?? key;
    if (key !== null && key !== openId) setOpenId(key);
  };

  const editingAt = editing === null ? -1 : cards.findIndex((c) => c.key === editing);
  const editingItem = editingAt >= 0 ? items.find((it) => it.kind === 'card' && it.card.key === editing) : undefined;
  // Where "Removed … · Undo" shows: on a phone inside whatever is on top (the full-screen exercise window, a sheet's
  // bottom bar, the page's bottom bar), so it is never behind or over a bar; elsewhere in the corner.
  const slot = !phone ? 'corner' : editingItem?.kind === 'card' ? 'editor' : embedded ? 'embedded' : 'bar';

  const sectionHeader = (item: Extract<(typeof items)[number], { kind: 'section' }>) => (
    <SectionHeader
      key={`section-${item.section.id}`}
      section={item.section}
      index={doc.sections.findIndex((x) => x.id === item.section.id)}
      count={doc.sections.length}
      empty={item.empty}
      errors={errors.get(`section:${item.section.id}`) ?? []}
      onRename={(name) => change((d) => renameSection(d, item.section.id, name))}
      onMove={(delta) => change((d) => moveSection(d, item.section.id, delta))}
      onRemove={() => change((d) => removeSection(d, item.section.id))}
    />
  );
  const blockErrors = (errors.get('blocks') ?? []).map((m) => (
    <ErrorText key={m} code="workout_fields_invalid" safe={false}>
      {m}
    </ErrorText>
  ));

  type CardItem = Extract<(typeof items)[number], { kind: 'card' }>;
  /**
   * The list (iPad cards, the wide screens' rows, the phone's rows): headings, and each exercise drawn by `renderCard`.
   * A superset's exercises share one box in its colour, the "Superset" chip on the line between them; between two
   * separate exercises an outlined "Superset" chip joins them (approved Luis builder board, 29 Nov).
   */
  const renderList = (renderCard: (item: CardItem) => ReactNode, pane = false): ReactNode[] => {
    const out: ReactNode[] = [];
    // The right pane (wide screens) reads like the list: section names and superset boxes, but no switches (they are
    // in the list beside it).
    const chip = (link: Card['link']) => (pane || !link ? null : <SupersetChip link={link} />);
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      if (item.kind === 'section') {
        out.push(
          pane ? (
            <p key={`section-${item.section.id}`} className={styles.paneSection}>
              {item.section.name}
            </p>
          ) : (
            sectionHeader(item)
          ),
        );
        continue;
      }
      const block = item.card.block;
      if (block.kind !== 'superset') {
        out.push(
          <Fragment key={item.card.key}>
            {renderCard(item)}
            {chip(item.card.link)}
          </Fragment>,
        );
        continue;
      }
      const members: CardItem[] = [];
      for (let next = items[i]; next?.kind === 'card' && next.card.block.id === block.id; next = items[i + members.length]) members.push(next);
      i += members.length - 1;
      const last = members[members.length - 1]!;
      out.push(
        <Fragment key={`superset-${block.id}`}>
          <SupersetBox tone={tones.get(block.id) ?? 'exercise1'} label={`Superset: ${nameList(members.map((m) => m.card.title))}`}>
            {members.map((m, k) => (
              <Fragment key={m.card.key}>
                {renderCard(m)}
                {k < members.length - 1 ? (pane ? <div className={styles.paneDivider} aria-hidden="true" /> : chip(m.card.link)) : null}
              </Fragment>
            ))}
          </SupersetBox>
          {chip(last.card.link)}
        </Fragment>,
      );
    }
    return out;
  };

  // Save shows only while there is something to save (UI rules §8, no autosave). A program day's sheet keeps it.
  const showSave = embedded || dirty || pending || doneHref !== undefined;
  // A client's workout with nothing to save: the button says Done (and goes back to the Training tab).
  const doneOnly = doneHref !== undefined && !dirty && !pending;
  const TitleTag = pageTitle ? 'h1' : 'div';
  // A save that failed for a reason other than the fields (offline, server): "Couldn't save" and the button says Retry.
  const failed = dirty && !pending && formError !== null && formError !== 'workout_fields_invalid';
  /** `closes`: the phone's bottom-bar Save on a client's workout, which goes back to the Training tab once saved. */
  const saveButton = (label: string, className: string | undefined, variant?: 'secondary', closes = false) => (
    <Button
      {...(variant ? { variant } : {})}
      onClick={() => pressSave(closes)}
      pending={pending}
      className={className}
      aria-label={pending || doneOnly ? undefined : failed ? `Retry: ${saveLabel}` : saveLabel}
      data-ph-capture-attribute-label={doneOnly ? `${label}_done` : label}
    >
      {doneOnly ? (
        'Done'
      ) : pending ? (
        'Saving…'
      ) : failed ? (
        <span>Retry</span>
      ) : saveLabel === 'Save workout' ? (
        // The bar says just "Save" (the name stays "Save workout").
        <span>Save</span>
      ) : (
        saveLabel
      )}
    </Button>
  );

  return (
    // data-no-menu-button: on an iPhone the tab bar would sit on the builder's own bottom bar (More, + Exercise).
    <div ref={builderRef} className={styles.builder} data-no-menu-button="" data-workout-builder="">
      {reminder}
      {/* Inside a sheet (a program day, a client's new workout) the question shows here, never as a second pop-up. */}
      {blankAsk && embedded ? (
        <div className={styles.blankInline} ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
          <BlankExercisesPanel
            blanks={blankAsk}
            onAddValues={() => {
              setBlankAsk(null);
              focusBlank(blankAsk[0]!);
            }}
            onClientPicks={() => {
              setBlankAsk(null);
              saveDoc(markClientPicks(withWeightBasis(doc), blankAsk.map((x) => x.id)));
            }}
          />
        </div>
      ) : null}
      {mode !== 'library' ? (
        <p className={styles.modeBanner}>
          {mode.date ? `${mode.clientName}'s workout for ${formatDay(mode.date)}.` : `${mode.clientName}'s “Any time” workout.`} Changes here don&apos;t touch your library.
        </p>
      ) : null}

      {/* The layout container: wide screens (see .panes) put the name and notes side by side, then show the list and
          one exercise side by side. */}
      <div ref={layoutRef} className={styles.layout} {...(embedded ? { 'data-embedded': '' } : {})}>
      <div className={styles.details}>
        {notesOpen || (doc.notes ?? '') !== '' || errors.has('notes') ? (
          <TextAreaField
            label="Workout notes (optional)"
            maxLength={2000}
            rows={2}
            value={doc.notes ?? ''}
            // Opened with "+ Add notes": the cursor goes straight in.
            autoFocus={notesOpen && (doc.notes ?? '') === ''}
            onChange={(e) => change((d) => ({ ...d, notes: e.target.value === '' ? null : e.target.value }))}
          />
        ) : (
          // Empty notes fold to one short row, so the exercises start higher up (most of all on a phone).
          <button type="button" className={styles.addNotes} onClick={() => setNotesOpen(true)} data-ph-capture-attribute-label="workout_add_notes">
            + Add notes
          </button>
        )}
        {(errors.get('notes') ?? []).map((m) => (
          <ErrorText key={m} code="workout_fields_invalid" safe={false}>
          {m}
        </ErrorText>
        ))}
      </div>

      {/* iPad and smaller desktops: the cards, a superset's in one box, with a Superset chip between two exercises
          (not rendered when the two panes show). */}
      <div className={cx(styles.blocks, styles.wideList)}>
        {wide ? null : renderList((item) => (
              <BlockEditor
                key={item.card.key}
                block={item.card.block}
                {...(item.card.member !== undefined ? { member: item.card.member } : {})}
                badge={item.card.badge}
                sections={doc.sections}
                units={units}
                errors={errors}
                actions={actionsFor(item.card.block.id)}
                restOff={restOff}
                open={openId === item.card.key}
                onToggle={() => setOpenId((cur) => (cur === item.card.key ? null : item.card.key))}
                siblings={item.siblings}
                onMoveTo={(to) => change((d) => moveBlock(d, item.card.block.id, to))}
              />
        ))}
        {doc.blocks.length === 0 ? emptyState : null}
        {blockErrors}
      </div>

      {/* Wide screens: the exercises as rows on the left (a click picks one), the picked one's editor on the right. */}
      <div className={styles.panes}>
        <section ref={paneListRef} aria-label="Exercises" className={styles.paneList}>
          {renderList((item) => (
            <PhoneRow
              key={item.card.key}
              card={item.card}
              hasErrors={phoneCardHasErrors(item.card, errors)}
              selected={selectedKey === item.card.key}
              onOpen={() => selectCard(item.card.key)}
            />
          ))}
          {doc.blocks.length === 0 ? emptyState : null}
          {blockErrors}
        </section>
        {/* Every exercise's editor, one under the other: the coach scrolls through them (this pane scrolls on its own),
            or clicks a row on the left to jump to one. */}
        <section ref={paneEditorRef} aria-label="Exercise details" className={styles.paneEditor} onScroll={onPaneScroll}>
          {!wide ? null : cards.length > 0 ? (
            renderList(
              (item) => (
                <div key={item.card.key} className={styles.paneCard} data-pane-card={item.card.key}>
                  <BlockEditor
                    pane
                    block={item.card.block}
                    {...(item.card.member !== undefined ? { member: item.card.member } : {})}
                    badge={item.card.badge}
                    sections={doc.sections}
                    units={units}
                    errors={errors}
                    actions={paneActions(item.card.block.id)}
                    restOff={restOff}
                    siblings={item.siblings}
                    onMoveTo={(to) => change((d) => moveBlock(d, item.card.block.id, to))}
                  />
                </div>
              ),
              true,
            )
          ) : (
            <p className={styles.caption}>Add an exercise to start building this workout.</p>
          )}
        </section>
      </div>
      </div>

      {/* iPhone: one row per exercise (a superset's in one box), a Superset chip between two; a tap opens the exercise on
          its own screen. */}
      <div className={styles.phoneList}>
        {doc.blocks.length > 0 ? (
          <p className={styles.caption}>
            {cards.length} {cards.length === 1 ? 'exercise' : 'exercises'} · tap Superset to join two
          </p>
        ) : (
          emptyState
        )}
        {renderList((item) => (
          <PhoneRow key={item.card.key} card={item.card} hasErrors={phoneCardHasErrors(item.card, errors)} onOpen={() => setEditing(item.card.key)} />
        ))}
        {blockErrors}
      </div>

      {/* The top bar: on iPad and desktop the tools, "+ Exercise" and Save; on an iPhone the workout's name and Save
          (its tools sit in the bottom bar). */}
      {/* Above the top bar: when it scrolls out of sight the bar's title shrinks (the large title collapses). */}
      <div ref={topSentinel} className={styles.barSentinel} aria-hidden="true" />
      {/* The top bar: the workout's name is the title (editable, shown once), its save status, and on iPad and desktop
          the tools, "+ Exercise" and Save while there are unsaved changes. On an iPhone Save sits in the bottom bar. */}
      <div ref={saveBarRef} className={styles.saveBar} data-compact={compact ? '' : undefined}>
        {/* The name is the title: on its own page an h1 (named after the workout) holding the box itself. Only
            phrasing content inside, so the heading stays valid HTML; the error goes under it. */}
        <TitleTag className={styles.titleField} {...(pageTitle ? { 'aria-label': doc.name.trim() || 'New workout' } : {})}>
          <label>
            <span>Workout name</span>
            <input
              id={nameId}
              enterKeyHint="done"
              placeholder="New workout"
              maxLength={100}
              value={doc.name}
              // A workout's name, not a person's: no contact AutoFill (see notAContact), autocorrect or spell-check underlines.
              {...notAContact('workout-title')}
              autoCorrect="off"
              autoCapitalize="sentences"
              spellCheck={false}
              aria-invalid={errors.has('name') ? true : undefined}
              aria-describedby={errors.has('name') ? `${nameId}-error` : undefined}
              onChange={(e) => {
                const name = e.target.value;
                change((d) => ({ ...d, name }));
                // "Enter a name." goes as soon as the name is valid again, not at the next save.
                if (errors.has('name') && WorkoutDoc.in.shape.name.safeParse(name).success) {
                  setErrors((cur) => {
                    const next = new Map(cur);
                    next.delete('name');
                    return next;
                  });
                }
              }}
            />
          </label>
        </TitleTag>
        {errors.has('name') ? (
          <ErrorText id={`${nameId}-error`} code="field_format">
            {errors.get('name')![0]!}
          </ErrorText>
        ) : null}
        <BuilderStatus pending={pending} dirty={dirty} failed={failed} everSaved={everSaved} savedAt={savedAt} />
        {/* iPad and desktop: the name and status get the first row to themselves, the tools the next. */}
        <span className={styles.barBreak} aria-hidden="true" />
        <Button
          variant="big"
          className={cx(styles.addExercise, styles.barAdd)}
          disabled={full}
          onClick={() => setPicker({ kind: 'straight' })}
          data-undo-fallback=""
          data-ph-capture-attribute-label="workout_add_exercise"
          data-ph-safe=""
        >
          + Exercise
        </Button>
        {/* The round "..." beside "+ Exercise": Pick one, Section and Reorder. On a phone they are in the bottom bar's More sheet. */}
        <span className={styles.barTools}>
          <BuilderMoreMenu
            full={full}
            sectionsFull={sectionsFull}
            canReorder={doc.blocks.length + doc.sections.length >= 2}
            onPickOne={() => setPicker({ kind: 'choice' })}
            onReorder={() => setReordering(true)}
            onAddSection={addSectionNamed}
          />
        </span>
        {/* Done (nothing to save) is an outline here, beside the copper "+ Exercise"; on a phone it is the copper one. */}
        {showSave ? saveButton('workout_save', cx(styles.saveButton, hideWideSave && styles.saveHidden), doneOnly ? 'secondary' : undefined) : null}
        {(errors.get('general') ?? []).map((m) => (
          <ErrorText key={m} code="workout_fields_invalid" safe={false}>
          {m}
        </ErrorText>
        ))}
        {formError ? <ErrorText code={formError} /> : null}
        {formError && formReason ? (
          <ErrorText code={formError} safe={false}>
            {formReason}
          </ErrorText>
        ) : null}
        {formError === 'stale_deploy' ? <ReloadButton className={styles.smallButton} askFirst={embedded} /> : null}
        {localDraft.offer ? (
          <p role="status" className={styles.caption} data-testid="local-draft-offer" data-ph-safe="">
            {localDraft.offer.changedSince
              ? 'Unsaved changes from an earlier visit were found, but this workout was saved since. Restoring replaces what is on screen.'
              : 'Unsaved changes from an earlier visit were found.'}{' '}
            <button
              type="button"
              className={styles.smallButton}
              onClick={() =>
                localDraft.restore((d) => {
                  setDoc(d);
                  setRestOff(restOffIn(d));
                })
              }
              data-ph-capture-attribute-label="workout_draft_restore"
              data-ph-safe=""
            >
              Restore unsaved changes
            </button>{' '}
            <button type="button" className={styles.smallButton} onClick={localDraft.discard} data-ph-capture-attribute-label="workout_draft_discard" data-ph-safe="">
              Discard
            </button>
          </p>
        ) : null}
        <RestoredNote
          draft={draft}
          onDiscard={() => {
            setDoc(withSingleReps(initial));
            setRestOff(restOffIn(initial));
          }}
        />
        {full ? <p className={styles.caption}>{fullNote}</p> : null}
      </div>

      {/* iPhone's bottom bar: More, "+ Exercise" and (while there's something to save) Save in thumb reach. On its own
          page that's the kit's PhoneActionBar; inside a sheet (a program day, a client's workout) a plain bar at the
          bottom of the sheet, so nothing is pinned to the page behind it. A sheet's one Save is in its own top bar
          (head coach, 8 Dec: never two Saves on screen). */}
      {embedded ? (
        <div className={styles.phoneBar} data-embedded="">
        {slot === 'embedded' ? <div className={styles.barNotice}>{removal.toast}</div> : null}
        <button type="button" className={styles.moreButtonBig} aria-haspopup="dialog" onClick={() => setMoreOpen(true)} data-ph-capture-attribute-label="workout_more">
          <Icon name="dots" size={20} />
          More
        </button>
        <Button
          variant="big"
          className={styles.addExercise}
          disabled={full}
          onClick={() => setPicker({ kind: 'straight' })}
          data-undo-fallback=""
          data-ph-capture-attribute-label="workout_add_exercise_phone"
          data-ph-safe=""
        >
          + Exercise
        </Button>
        </div>
      ) : (
        <PhoneActionBar className={styles.phoneBar} label="Workout actions" notice={slot === 'bar' ? removal.toast : null}>
        <button type="button" className={styles.moreButtonBig} aria-haspopup="dialog" onClick={() => setMoreOpen(true)} data-ph-capture-attribute-label="workout_more">
          <Icon name="dots" size={20} />
          More
        </button>
        <Button
          // A client's workout: Save / Done is the one copper button.
          variant={doneHref ? 'secondary' : 'big'}
          className={styles.addExercise}
          disabled={full}
          onClick={() => setPicker({ kind: 'straight' })}
          data-undo-fallback=""
          data-ph-capture-attribute-label="workout_add_exercise_phone"
          data-ph-safe=""
        >
          + Exercise
        </Button>
          {showSave ? saveButton('workout_save_phone', styles.phoneSave, undefined, doneHref !== undefined) : null}
        </PhoneActionBar>
      )}

      {moreOpen ? (
        <MoreSheet
          canReorder={doc.blocks.length + doc.sections.length >= 2}
          full={full}
          sectionsFull={sectionsFull}
          onReorder={() => {
            setMoreOpen(false);
            setReordering(true);
          }}
          onPickOne={() => {
            setMoreOpen(false);
            setPicker({ kind: 'choice' });
          }}
          onAddSection={addSectionNamed}
          onClose={() => setMoreOpen(false)}
        />
      ) : null}

      {editingItem?.kind === 'card' ? (
        <PhoneExerciseEditor
          card={editingItem.card}
          place={editingAt}
          count={cards.length}
          onGo={(delta) => setEditing(cards[editingAt + delta]?.key ?? editing)}
          onClose={() => setEditing(null)}
          units={units}
          errors={errors}
          actions={actionsFor(editingItem.card.block.id)}
          restOff={restOff}
          notice={slot === 'editor' ? removal.toast : null}
          announcer={removal.announcer}
          places={editingItem.siblings.map((s) => ({
            key: s.id,
            label: s.title,
            current: s.id === editingItem.card.block.id,
            onSelect: () => change((d) => moveBlock(d, editingItem.card.block.id, s.index)),
          }))}
          sectionTargets={[
            ...(editingItem.card.block.sectionId !== null ? [{ id: 'none', name: 'No section' }] : []),
            ...doc.sections.filter((sec) => sec.id !== editingItem.card.block.sectionId),
          ].map((t) => ({
            key: t.id,
            label: t.name,
            onSelect: () => change((d) => moveBlockToSection(d, editingItem.card.block.id, t.id === 'none' ? null : t.id)),
          }))}
        />
      ) : null}

      {blankAsk && !embedded ? (
        <BlankExercisesDialog
          blanks={blankAsk}
          onCancel={() => setBlankAsk(null)}
          onAddValues={() => {
            setBlankAsk(null);
            focusBlank(blankAsk[0]!);
          }}
          onClientPicks={() => {
            setBlankAsk(null);
            saveDoc(markClientPicks(withWeightBasis(doc), blankAsk.map((x) => x.id)));
          }}
        />
      ) : null}

      {removal.announcer}
      {slot === 'corner' ? removal.toast : null}
      {fillToast ? (
        <UndoToast
          text={fillToast.text}
          onDone={() => setFillToast(null)}
          // Puts the blanks back (unsaved again), unless the coach has changed the workout since.
          onUndo={() => {
            const t = fillToast;
            setFillToast(null);
            if (saving.current) queuedUndo.current = t;
            else undoFill(t);
          }}
        />
      ) : null}

      {reordering ? (
        <ReorderDialog
          initial={reorderEntries(doc)}
          blocks={reorderItems}
          sections={doc.sections}
          onDone={(entries) => change((d) => applyReorder(d, entries))}
          onClose={() => setReordering(false)}
        />
      ) : null}

      {picker ? (
        <ExercisePicker
          title={pickerTitle}
          workspaceId={workspaceId}
          {...(picker.kind === 'substitute' ? { exclude: picker.exclude } : {})}
          multiple={picker.kind === 'straight' || picker.kind === 'choice'}
          {...(picker.kind === 'straight'
            ? {
                min: 1,
                max: straightMax,
                hint:
                  room < STRAIGHT_PICK_MAX
                    ? `Tap each exercise you want, in order. This workout has room for ${room} more (${MAX_BLOCKS} at most).`
                    : 'Tap each exercise you want. Each one is added on its own, in the order you pick them.',
                groupLabel: 'workout',
                footerNote: 'Each exercise is added with 1 set. Use + Set to add more; it copies the last one.',
              }
            : {})}
          {...(picker.kind === 'choice'
            ? {
                min: MIN_CHOICE_OPTIONS,
                max: MAX_CHOICE_OPTIONS,
                hint: 'Pick 2 to 5 exercises. The client does just one of them.',
                groupLabel: 'pick-one group',
                footerNote: 'Each option is added with 1 set. Use + Set to add more.',
              }
            : {})}
          onPick={onPick}
          onClose={() => setPicker(null)}
        />
      ) : null}
      {guard.prompt}
    </div>
  );
}

/**
 * The builder's save status, read out politely (UI rules §8): "Saving…", "Not saved" after a failed save (the
 * error under it says why, "Couldn't save…", and the Save button says Retry), "Unsaved changes", "✓ Saved" for a few seconds after a save, then a quiet "All changes saved". A new
 * workout that was never saved shows nothing until it changes.
 */
function BuilderStatus({
  pending,
  dirty,
  failed,
  everSaved,
  savedAt,
}: {
  pending: boolean;
  dirty: boolean;
  failed: boolean;
  everSaved: boolean;
  savedAt: number | null;
}) {
  const [expired, setExpired] = useState<number | null>(null);
  useEffect(() => {
    if (savedAt === null) return;
    const timer = setTimeout(() => setExpired(savedAt), Math.max(0, SAVED_CHIP_MS - (Date.now() - savedAt)));
    return () => clearTimeout(timer);
  }, [savedAt]);
  const fresh = savedAt !== null && expired !== savedAt;
  return (
    <p role="status" aria-live="polite" className={styles.saveStatus}>
      {pending ? (
        <span className={styles.statusQuiet}>Saving…</span>
      ) : failed ? (
        <span className={styles.statusFailed}>
          <span aria-hidden="true">⚠</span> Not saved
        </span>
      ) : dirty ? (
        <Chip tone="warning">Unsaved changes</Chip>
      ) : fresh ? (
        <span className={styles.statusSaved}>
          <span aria-hidden="true">✓</span> Saved
        </span>
      ) : everSaved ? (
        <span className={styles.statusQuiet}>All changes saved</span>
      ) : null}
    </p>
  );
}
