import { randomUUID } from 'expo-crypto';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Image,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  findNodeHandle,
  useWindowDimensions,
  type HostInstance,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import {
  ADD_EXERCISE_LIMIT,
  addExerciseLine,
  addLogExerciseToSuperset,
  addToSupersetLine,
  canAddToSuperset,
  SUPERSET_FULL,
  canAddLogExercise,
  addLogExercise,
  addLoggerDrop,
  fillAddedWeights,
  fillFromPast,
  isBodyweightLoad,
  loggerSetValues,
  targetFieldsFor,
  addLogSet,
  chooseSubstitute,
  completeSetWith,
  completedSetCount,
  localToday,
  composeFinishNotes,
  readFinishNotes,
  removeLogExercise,
  setEachSide,
  splitFromSuperset,
  supersetWithNewExercise,
  supersetWith,
  supersetWithNext,
  removeLogSets,
  resolveSetValues,
  MAX_LOG_SETS,
  restoreFits,
  restoreLogSets,
  setRemoval,
  setExerciseNote,
  setLogNotes,
  swapLogExercise,
  updateActual,
  workoutEquipment,
  type ExercisePick,
  type Feeling,
  type LogExerciseDoc,
  type ActualPatch,
  type WorkoutDoc,
  type WorkoutLogDoc,
  type ProgressionHistory,
  type RemovedSets,
  jumpStop,
  workoutSetProgress,
  type Stop,
  type UnitsLike,
  weightUnitOf,
} from '@caltracker/shared';
import { ActionMenu, type MenuItem } from '@/components/log/action-menu';
import { CoachLoggingBanner } from '@/components/log/coach-logging-banner';
import { CoachWatchFrame, WindowInsets } from '@/components/log/coach-watch-bar';
import { ExerciseInfoSheet } from '@/components/log/exercise-info-sheet';
import { ExercisePicker } from '@/components/log/exercise-picker';
import { OptionPage, StraightPage, SupersetPage, type PageHandlers } from '@/components/log/log-pages';
import { FinishSheet, InfoSheet, SubstituteSheet } from '@/components/log/log-sheets';
import { NoteSheet } from '@/components/log/note-sheet';
import { UndoToast } from '@/components/food/undo-toast';
import { ExerciseDot } from '@/components/ui/exercise-dot';
import { SectionStart, WorkoutOverview } from '@/components/log/section-start';
import type { TableHandlers } from '@/components/log/set-table';
import { FieldNav, FieldNavContext, KEYBOARD_BAR_HEIGHT, KeyboardBar, RowSwipeContext, type RowSwipeHost } from '@/components/log/set-table';
import { SyncPill } from '@/components/log/sync-pill';
import { Button, Card, Screen } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { useCoachLogging, useServerCopy } from '@/lib/coach-logging';
import { LogLayoutProvider, useLogLayout } from '@/lib/log-layout';
import { coachWatchSource, followCoach, latestTickedSetId, logControls, revealAfterCoachFinish } from '@/lib/coach-watch';
import { ignoreTick, repeatTap, tickWithTap, type LastDone } from '@/lib/done-guard';
import { tickLine } from '@/lib/superset-table';
import { fetchLog, readCachedDetail, type LastResults } from '@/lib/log-api';
import { within } from '@/lib/active-log-logic';
import {
  MISSING_LOG_LOOKUP_MS,
  actOnMissingLog,
  endedHere,
  missingLogStep,
  shouldLookUpMissingLog,
  type MissingLogLookup,
} from '@/lib/missing-log';
import { lastResultsFor, progressionFor } from '@/lib/prefill-cache';
import { fetchWorkoutDetail } from '@/lib/workouts-api';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { coachFirstName } from '@/lib/workouts-plan';
import {
  addDropSet,
  addRound,
  setMenu as setMenuOf,
  setRows,
  buildPage,
  buildSections,
  deletedSetMessage,
  elapsedLabel,
  finishModel,
  hasTypedValues,
  headerLines,
  historyDate,
  historyLines,
  markAll,
  markAllPlan,
  nextAction,
  notTickedTitle,
  openSetsOnPage,
  prefillSets,
  type Progression,
  type MarkAllUndo,
  newlyTicked,
  placeOfSet,
  stackMarkAllUndo,
  undoMarkAllStack,
  pickingFirst,
  placeAfterChange,
  startGroups,
  startPlace,
  stepPlace,
  substituteCards,
  substituteOf,
  type ExerciseModel,
  type FlowPage,
  type FlowPlace,
  type FlowSection,
  type PageModel,
  type RowModel,
} from '@/lib/log-flow-model';
import { tapHaptic } from '@/lib/log-notifications';
import { NothingToResume, useActiveLog } from '@/lib/use-active-log';
import { PAST_FAILED } from '@/lib/use-start-workout';
import { useLoggerV2 } from '@/lib/logger-v2-flag';
import { offsetAfterKeyboard } from '@/lib/logger-v2-scroll';
import { LoggerV2Pages, type V2Jump } from '@/components/log-v2/logger-v2-pages';
import { placeOfBlock } from '@/components/log-v2/step-body';
import { HistorySheet } from '@/components/log-v2/history-sheet';
import { fetchPastSessions } from '@/lib/past-sessions-api';
import { inAmrapBlock } from '@/components/log-v2/amrap-logic';
import { PAST_SESSIONS, nothingToFillNote, pastNotes, sessionsToShow, sheetPages, type PastSession } from '@/lib/past-sessions';
import { useDelayedFlag } from '@/lib/use-delayed-flag';
import { useExerciseDetails } from '@/lib/use-exercise-details';
import { useUnitPrefs } from '@/lib/use-units';
import { palette, pressedOpacity, white } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { Divider } from '@/components/ui/divider';
import { heroCtaStyle, painterSpinnerColor } from '@/components/ui/painter-logger';
import { stickerImage } from '@/lib/sticker-assets';
import { useLargeText } from '@/lib/use-large-text';

type Screen = { mode: 'overview' } | { mode: 'start'; section: number } | { mode: 'pages'; section: number; page: number };
/** Add: after `afterBlockId` ("+ Exercise" on a page), or at the end (null: the overview and section start). */
/** + Exercise: after a page (`afterBlockId`), or into a superset (`intoBlockId`); or Swap. */
type Picker =
  | { mode: 'add'; afterBlockId: string | null }
  | { mode: 'into'; intoBlockId: string }
  | { mode: 'pair'; blockId: string }
  | { mode: 'swap'; ex: LogExerciseDoc };
type Info = { title: string; subtitle?: string; lines: string[]; testID: string };

/** Where each workout was left on this phone, so leaving and coming back (Resume) opens the same place. */
const lastScreen = new Map<string, Screen>();

/** "Not synced yet" shows only once changes have waited this long to upload. */
const SYNC_PILL_AFTER_MS = 4000;

const nowIso = () => new Date().toISOString();

const TAG_INFO: Record<'warmup' | 'drop' | 'failure', Info> = {
  warmup: {
    title: 'W · Warm-up set',
    lines: ['A lighter set to get ready. It counts towards your total weight lifted.'],
    testID: 'tag-info',
  },
  drop: {
    title: '↓ Drop set',
    lines: [
      'Straight after the set above, lower the weight and keep going. No rest in between.',
      'To failure: do as many reps as you can with good form, then type them in.',
    ],
    testID: 'tag-info',
  },
  failure: {
    title: 'F · To failure',
    lines: [
      'Keep going until you can’t do another rep with good form.',
      'Type the reps you got, then tick it.',
    ],
    testID: 'tag-info',
  },
};

/** How long "Set 2 deleted · Undo" stays up (logger-changes board: ~8 s, longer while touched or with VoiceOver). */
const DELETE_UNDO_MS = 8000;

/** The last set delete, for its Undo toast. A newer delete replaces it. */
type DeletedUndo = { id: number; message: string; removed: RemovedSets[] };

/** The words of a workout that is open somewhere else, not here (mockup L "ended"). */
const NOT_OPEN_HERE = 'This workout isn’t open on this phone any more.';

/**
 * The logging screen for a workout this phone holds no open copy of (missing-log.ts; owner, 26 Dec 2026: it used to
 * stop at "This workout isn't open on this phone any more."). Asks the server what became of it: finished opens its
 * summary, still going elsewhere is taken over as Continue does (when the client just opened this screen for it),
 * discarded or unknown leaves. What stays on screen: "no signal", in the words Continue uses, with Try again; and a
 * workout another phone took from this open screen, in the words it always had.
 */
function MissingLog({ id, back, local, hadCopyHere }: { id: string | undefined; back: () => void; local: WorkoutLogDoc | null; hadCopyHere: boolean }) {
  const router = useRouter();
  const { text, space, scheme } = useTheme();
  const { finishedLog, pending, takeOver } = useActiveLog();
  const ended = endedHere(id, { local, finishedLog, pending });
  const [lookup, setLookup] = useState<MissingLogLookup>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // Under another screen it neither asks nor navigates; back on it, it asks afresh (the answer may be hours old).
  const focused = useIsFocused();
  useEffect(() => {
    if (ended || !id || !focused) return;
    let alive = true;
    setLookup({ kind: 'loading' });
    // within: a request that hangs on poor signal ends as "no signal" (null) instead of a spinner with no way out.
    void within(
      fetchLog(id).then((found): MissingLogLookup => ({ kind: 'found', status: found?.status ?? null })),
      MISSING_LOG_LOOKUP_MS,
    ).then((answer) => alive && setLookup(answer ?? { kind: 'failed' }));
    return () => {
      alive = false;
    };
  }, [id, ended, attempt, focused]);

  const step = id ? missingLogStep({ ended, hadCopyHere, focused }, lookup) : focused ? 'leave' : 'wait';
  // One navigation per answer (the effect runs again when its callbacks change).
  const acted = useRef<string | null>(null);
  useEffect(() => {
    if (step === 'wait' || step === 'offline' || step === 'elsewhere') {
      acted.current = null;
      return;
    }
    if (acted.current === step) return;
    acted.current = step;
    return actOnMissingLog(step, id, {
      back,
      toSummary: () => id && router.replace({ pathname: '/log/[id]/summary', params: { id } }),
      // dismissTo: back to that workout's logging screen when it is already open under this one (one per workout),
      // else it takes this screen's place.
      toLogger: (other) => router.dismissTo({ pathname: '/log/[id]', params: { id: other } }),
      takeOver,
      finishedBy: (e) => (e instanceof NothingToResume ? e.finishedId : null),
      failed: () => setLookup({ kind: 'failed' }),
      notOpened: () => setLookup({ kind: 'held' }),
    });
  }, [step, id, back, router, takeOver]);

  if (step !== 'offline' && step !== 'elsewhere') {
    return (
      <Screen>
        <ActivityIndicator color={painterSpinnerColor(scheme)} accessibilityLabel="Loading" />
      </Screen>
    );
  }
  return (
    <Screen>
      <Card variant="l1">
        <View style={[styles.endRow, { gap: space[3] }]}>
          <Image
            source={stickerImage('corgi', 'sm') ?? undefined}
            style={styles.endArt}
            resizeMode="contain"
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Text style={[text('sectionHeading'), styles.flexText]}>{step === 'offline' ? PAST_FAILED : NOT_OPEN_HERE}</Text>
        </View>
        {step === 'offline' ? <Button title="Try again" testID="missing-log-retry" onPress={() => setAttempt((n) => n + 1)} /> : null}
        <Button variant="secondary" title="Back to Today" testID="back" onPress={back} />
      </Card>
    </Screen>
  );
}

export default function LogScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Single active logger: while the coach logs this workout, the client sees the same pages read only, following the
  // coach's saves live, under a slim bar (with "Continue on my phone" once the coach has stopped for 20 minutes). The
  // pages come from the phone's open copy, or, when the coach started it on his iPad (no copy here), from the server's
  // copy, read again on every change (approved LG5 board). Once finished (or unreadable) the full banner shows.
  const coach = useCoachLogging(id);
  const router = useRouter();
  const { text, space, scheme } = useTheme();
  const { log: active, ready } = useActiveLog();
  const units = useUnitPrefs();
  const local = active && active.id === id ? active : null;
  const wantsServer = coach.byCoach && coach.status === 'in_progress' && !(local && local.status === 'in_progress');
  const server = useServerCopy(id, wantsServer && !local, coach.version);
  const source = coachWatchSource(coach, local, server, id);
  const log = source === 'server' && server.kind === 'ok' ? server.log : local;

  const back = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/today')), [router]);
  // Whether this screen ever had the workout open (it then never takes it back from another phone by itself), and
  // whether its own Finish or Discard is leaving right now (they navigate themselves): missing-log.ts.
  const hadCopy = useRef(false);
  if (local) hadCopy.current = true;
  // State, not a ref: a Finish that fails after the workout went away has to redraw to look it up.
  const [leaving, setLeaving] = useState(false);
  const view = source === 'local' || source === 'server' ? 'watch' : source;
  // Watching when the coach finishes: straight to the sticker reveal, then the summary ("Logged by Luca").
  const watched = useRef(false);
  useEffect(() => {
    // Handed back or reclaimed: the client logs again, so a later finish is theirs (their own reveal).
    if (view === 'watch') watched.current = true;
    else if (view === 'own') watched.current = false;
  }, [view]);
  const revealNow = revealAfterCoachFinish(watched.current || view === 'watch', coach);
  useEffect(() => {
    if (!revealNow || !id) return;
    watched.current = false;
    router.replace({ pathname: '/log/[id]/reveal', params: { id, coach: '1' } });
  }, [revealNow, id, router]);
  if (view === 'banner') return <CoachLoggingBanner coach={coach} onBack={back} />;

  if (!ready || units === null || view === 'loading') {
    return (
      <Screen>
        <ActivityIndicator color={painterSpinnerColor(scheme)} accessibilityLabel="Loading" />
      </Screen>
    );
  }

  // No open copy on this phone (a reminder or lock-screen card tapped after the workout ended; left open for 3 hours
  // and finished by the app itself; finished on another phone): never a dead end. A screen whose own Finish or Discard
  // is leaving shows what it always did for that moment (its handler navigates).
  const open = log && log.status === 'in_progress' ? log : null;
  if (!open) {
    if (shouldLookUpMissingLog({ leavingHere: leaving })) {
      return <MissingLog id={id} back={back} local={local} hadCopyHere={hadCopy.current} />;
    }
    return (
      <Screen>
        <Card variant={log ? 'hero' : 'l1'}>
          {/* Mockup L "ended": the kit's sticker art beside the words (ram = finished, corgi = not on this phone); decorative. */}
          <View style={[styles.endRow, { gap: space[3] }]}>
            <Image
              source={stickerImage(log ? 'ram' : 'corgi', 'sm') ?? undefined}
              style={styles.endArt}
              resizeMode="contain"
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text style={[text('sectionHeading'), styles.flexText]}>{log ? 'This workout is finished.' : NOT_OPEN_HERE}</Text>
          </View>
          <Button variant="secondary" title="Back to Today" testID="back" onPress={back} />
        </Card>
      </Screen>
    );
  }

  const watching = view === 'watch';
  const stale = source === 'server' && server.kind === 'ok' && server.stale;
  return (
    <LogLayoutProvider>
      <CoachWatchFrame coach={watching ? { ...coach, live: coach.live && !stale } : null}>
        <OpenLog log={open} units={units} back={back} readOnly={watching} setLeaving={setLeaving} />
      </CoachWatchFrame>
    </LogLayoutProvider>
  );
}

/** How long a sheet takes to close before an alert can show over the screen (iOS). */
const SHEET_CLOSE_MS = 400;

/**
 * Where a fresh open lands: straight on the first set to do (Start goes to the first set, approved Today board); the
 * overview is one tap away in the header. An empty workout (unplanned, before its first exercise) opens its add page.
 */
function firstScreen(log: WorkoutLogDoc, sections: FlowSection[], readOnly: boolean): Screen {
  // Watching the coach: straight to the exercise with his newest tick (approved LG5 board, owner's decision).
  const latest = readOnly ? latestTickedSetId(log) : null;
  const coachAt = latest ? placeOfSet(log, sections, latest) : null;
  if (coachAt) return { mode: 'pages', ...coachAt };
  const remembered = lastScreen.get(log.id);
  if (remembered) return remembered;
  const at = startPlace(log, sections);
  return at ? { mode: 'pages', ...at } : { mode: 'start', section: 0 };
}

/** The coach's notes on the planned workout: its own and each exercise's, by the plan's exercise id. */
type PlanNotes = { workout: string | null; exercises: Record<string, string> };
const NO_PLAN_NOTES: PlanNotes = { workout: null, exercises: {} };

function planNotesOf(doc: WorkoutDoc): PlanNotes {
  const exercises: Record<string, string> = {};
  for (const b of doc.blocks) for (const e of b.exercises) if (e.note?.trim()) exercises[e.id] = e.note.trim();
  return { workout: doc.notes ?? null, exercises };
}

/** The coach's notes on the planned workout (the log doesn't keep them): the copy saved on the phone, then the server's. */
function usePlanNote(workoutId: string | null): PlanNotes {
  const [note, setNote] = useState<PlanNotes>(NO_PLAN_NOTES);
  useEffect(() => {
    if (!workoutId) return;
    let alive = true;
    void (async () => {
      const saved = await readCachedDetail(localToday(), workoutId).catch(() => null);
      if (alive && saved) setNote(planNotesOf(saved.doc));
      const fresh = await fetchWorkoutDetail(workoutId).catch(() => null);
      if (alive && fresh) setNote(planNotesOf(fresh.doc));
    })();
    return () => {
      alive = false;
    };
  }, [workoutId]);
  return note;
}

function OpenLog({
  log,
  units,
  back,
  readOnly,
  setLeaving,
}: {
  log: WorkoutLogDoc;
  units: UnitsLike;
  back: () => void;
  readOnly: boolean;
  /** This screen's own Finish or Discard is under way (true) or didn't go through (false): see missing-log.ts. */
  setLeaving: (on: boolean) => void;
}) {
  const router = useRouter();
  const { syncStatus, op: edit, tick: toggle, markDone: tickAll, undoTicks, finish, discard } = useActiveLog();
  // Read only (the coach logs it): every edit stops here too, not only in the hidden controls. The store refuses
  // them anyway (heldRef); this keeps a tap that lands mid-take-over from doing anything.
  const can = logControls(readOnly);
  const canRef = useRef(can);
  canRef.current = can;
  const op = useCallback((fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => (canRef.current.type ? edit(fn) : Promise.resolve()), [edit]);
  const tick = useCallback((setId: string) => (canRef.current.tick ? toggle(setId) : Promise.resolve(null)), [toggle]);
  const markDone = useCallback(
    (fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => (canRef.current.tick ? tickAll(fn) : Promise.resolve(false)),
    [tickAll],
  );
  const recentSetId = useMemo(() => (readOnly ? latestTickedSetId(log) : null), [readOnly, log]);
  // The new logger (Luis's direction) when its switch is on (lib/logger-v2-flag.ts); off, everything below is as before.
  const v2 = useLoggerV2();
  const v2Ref = useRef(v2);
  v2Ref.current = v2;
  // Logger v2's overview: the step on screen (its row says "Now"; a jump slides from it) and a jump asked for there.
  const v2Step = useRef<Stop | null>(null);
  const [v2Jump, setV2Jump] = useState<V2Jump | null>(null);
  const coachName = coachFirstName(useCoachProfile()?.name);
  const planNote = usePlanNote(log.workoutId);
  // The coach's note on each exercise of the plan, by the log's exercise (the iPad note card).
  const exerciseNotes = useMemo(() => {
    const out: Record<string, string> = {};
    for (const b of log.blocks)
      for (const e of b.exercises) {
        const n = e.plannedWorkoutExerciseId ? planNote.exercises[e.plannedWorkoutExerciseId] : undefined;
        if (n) out[e.id] = n;
      }
    return out;
  }, [log.blocks, planNote.exercises]);
  // The number boxes in page order, for ‹ › on the keyboard bar (one per logging screen).
  const fieldNav = useMemo(() => new FieldNav(), []);
  // The keypad covers the Undo bar: its wait pauses meanwhile.
  const keyboardUp = useSyncExternalStore(fieldNav.subscribeKeyboard, fieldNav.keyboard) !== null;
  const sections = useMemo(() => buildSections(log), [log]);
  const [screen, setScreenState] = useState<Screen>(() => firstScreen(log, sections, readOnly));
  const setScreen = useCallback(
    (next: Screen) => {
      Keyboard.dismiss();
      lastScreen.set(log.id, next);
      setScreenState(next);
      // Any screen change drops an overview jump; the jump itself sets it again right after (PR #153 review).
      setV2Jump(null);
    },
    [log.id],
  );

  const [picker, setPicker] = useState<Picker | null>(null);
  const [noteFor, setNoteFor] = useState<LogExerciseDoc | null>(null);
  const [infoFor, setInfoFor] = useState<{ name: string; exerciseId: string } | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  /**
   * A set's menu (its ···: Add drop set, Delete set), "Delete set" → which set, from the ⋯ menu, or a
   * superset's "Drop set for which exercise?".
   */
  const [setMenu, setSetMenu] = useState<{ title: string; subtitle?: string; items: MenuItem[] } | null>(null);
  const [subFor, setSubFor] = useState<LogExerciseDoc | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  // Opened from the lock-screen card: caltracker://log/<id>?set=<setId> (that set's page, to change its numbers) or
  // ?finish=1 (All sets done → Finish: the finish sheet). Handled once, then cleared, so the same tap works again.
  const deepLink = useLocalSearchParams<{ set?: string; finish?: string }>();
  useEffect(() => {
    if (readOnly) return;
    if (deepLink.finish === '1') {
      setFinishOpen(true);
      router.setParams({ finish: undefined });
      return;
    }
    if (deepLink.set) {
      const at = placeOfSet(log, sections, deepLink.set);
      if (at) setScreen({ mode: 'pages', ...at });
      router.setParams({ set: undefined });
    }
    // log and sections are read when a link arrives, not followed.
  }, [deepLink.set, deepLink.finish, readOnly]);
  const [last, setLast] = useState<LastResults>({});
  // The exercise set whose last results loaded: until then (or after a failure, offline) the iPad note card shows no
  // last-time line rather than a false "first time".
  const [lastLoadedKey, setLastLoadedKey] = useState<string | null>(null);
  const [history, setHistory] = useState<ProgressionHistory>({});
  const lastTick = useRef<LastDone>(null);
  // Add set / Add round / Drop set: a fast double tap adds one, not two.
  const lastAdd = useRef<LastDone>(null);
  // Superset table sets skipped from a round menu this session: the round's ✓ leaves them open until typed in.
  const skippedSets = useRef<Set<string>>(new Set());
  // The coach took over while something was open: close what edits (photos, info and history may stay open).
  useEffect(() => {
    if (!readOnly) return;
    Keyboard.dismiss();
    setPicker(null);
    setNoteFor(null);
    setSetMenu(null);
    setSubFor(null);
    setFinishOpen(false);
  }, [readOnly]);
  /** A block just added: open its page once the sections include it. */
  const jumpTo = useRef<string | null>(null);

  // ---- Keep the same page on screen when the log changes underneath (a removed exercise, an added one) ----
  const shape = sections.map((s) => `${s.key}:${s.pages.map((p) => p.key).join(',')}`).join('|');
  const prevSections = useRef(sections);
  useEffect(() => {
    const prev = prevSections.current;
    prevSections.current = sections;
    const target = jumpTo.current;
    if (target) {
      for (let s = 0; s < sections.length; s += 1) {
        const p = sections[s].pages.findIndex((x) => x.blockIndex >= 0 && log.blocks[x.blockIndex]?.id === target);
        if (p >= 0) {
          jumpTo.current = null;
          setScreen({ mode: 'pages', section: s, page: p });
          return;
        }
      }
    }
    if (screen.mode === 'overview') return;
    const before = prev[screen.section];
    const pageKey = screen.mode === 'pages' ? (before?.pages[screen.page]?.key ?? null) : null;
    const at = placeAfterChange(sections, { sectionKey: before?.key ?? '', pageKey, at: { section: screen.section, page: screen.mode === 'pages' ? screen.page : 0 } });
    if (screen.mode === 'start') {
      // An exercise was added to the empty workout: straight to its page.
      if (sections[at.section]?.pages.length) setScreen({ mode: 'pages', section: at.section, page: 0 });
      else if (at.section !== screen.section) setScreen({ mode: 'start', section: at.section });
    } else if (sections[at.section].pages.length === 0) {
      setScreen({ mode: 'start', section: at.section });
    } else if (at.section !== screen.section || at.page !== screen.page) {
      setScreen({ mode: 'pages', ...at });
    }
    // shape stands for sections here: only a change in the pages themselves moves the screen.
  }, [shape]);

  // ---- Watching the coach: follow his newest tick (approved LG5 board, owner's decision) ----
  // Each new tick moves the pages to its exercise, wherever the client had swiped to; nothing moves between ticks.
  const followed = useRef<string | null>(readOnly ? latestTickedSetId(log) : null);
  useEffect(() => {
    if (!readOnly) {
      followed.current = null;
      return;
    }
    const next = followCoach(log, followed.current);
    if (next === null) return;
    followed.current = next;
    const at = placeOfSet(log, sections, next);
    if (at && (screen.mode !== 'pages' || screen.section !== at.section || screen.page !== at.page)) setScreen({ mode: 'pages', ...at });
    // log and sections change together; screen is read, not followed.
  }, [readOnly, log, sections]);

  // ---- Data: exercise details (photos, equipment) and last time ----
  const exerciseIds = useMemo(
    () => [
      ...new Set(
        log.blocks.flatMap((b) =>
          b.exercises.flatMap((e) => [
            e.exerciseId,
            ...(e.swappedFromExerciseId ? [e.swappedFromExerciseId] : []),
            // The coach's substitutes too, so their photos and last time are ready when the client switches.
            ...e.substituteOptions.map((o) => o.exerciseId),
          ]),
        ),
      ),
    ],
    [log.blocks],
  );
  const exerciseKey = [...exerciseIds].sort().join(',');
  const details = useExerciseDetails(exerciseIds);
  useEffect(() => {
    if (!exerciseKey) return;
    let alive = true;
    // Shared with the lock-screen card, so its ✓ saves the same pre-fill (prefill-cache.ts).
    lastResultsFor(log.id, exerciseKey)
      .then((r) => {
        if (!alive) return;
        setLast(r);
        setLastLoadedKey(exerciseKey);
      })
      .catch(() => undefined); // only a hint: no history beats an error
    return () => {
      alive = false;
    };
  }, [exerciseKey, log.id]);
  // Auto progression (only for a planned workout whose program has it on): the suggested weight becomes the pre-fill.
  const workoutId = log.workoutId;
  useEffect(() => {
    if (!exerciseKey || !workoutId) return;
    let alive = true;
    progressionFor(log.id, workoutId, exerciseKey)
      .then((h) => alive && setHistory(h))
      .catch(() => undefined); // only a hint, like last time
    return () => {
      alive = false;
    };
  }, [exerciseKey, workoutId, log.id]);
  const equipment = useMemo(() => workoutEquipment(exerciseIds.map((x) => details[x]?.equipment)), [exerciseIds, details]);

  const blockOf = useCallback((logExerciseId: string) => log.blocks.find((b) => b.exercises.some((e) => e.id === logExerciseId)) ?? null, [log.blocks]);

  /** On a pick-one option, the edit picks that option first (or switches to it while nothing is ticked). */
  const withPick = useCallback(
    (logExerciseId: string) => (l: WorkoutLogDoc) => {
      const block = l.blocks.find((b) => b.exercises.some((e) => e.id === logExerciseId));
      return block?.kind === 'choice' ? pickingFirst(l, block.id, logExerciseId, nowIso()) : l;
    },
    [],
  );

  // ---- Edits ----
  // The handlers stay the same object across edits (they read the latest log and last time from refs), so a set
  // row redraws only when its own numbers change.
  const logRef = useRef(log);
  logRef.current = log;
  /** A ✓ on screen: ticks and buzzes with the press. Nothing while the coach logs it. */
  const tickNow = useCallback(
    (edit: (l: WorkoutLogDoc) => WorkoutLogDoc) => {
      if (canRef.current.tick) void tickWithTap({ shown: logRef.current, edit, count: completedSetCount, save: markDone, tap: tapHaptic });
    },
    [markDone],
  );
  const lastRef = useRef(last);
  lastRef.current = last;
  const progressionRef = useRef<Progression>({ history, units });
  progressionRef.current = { history, units };
  const docOf = useCallback(
    (logExerciseId: string) => logRef.current.blocks.flatMap((b) => b.exercises).find((e) => e.id === logExerciseId) ?? null,
    [],
  );

  /** Logger v2, after a bulk tick: bodyweight sets saved without their added weight take its pre-fill. Off: as is. */
  const withAddedWeights = useCallback(
    (before: WorkoutLogDoc, after: WorkoutLogDoc): WorkoutLogDoc =>
      v2Ref.current && after !== before
        ? fillAddedWeights(after, newlyTicked(before, after), (doc) => prefillSets(doc, lastRef.current, progressionRef.current), weightUnitOf(progressionRef.current.units))
        : after,
    [],
  );

  /**
   * Add drop set: a ↓ Drop row after the set, its weight at 75% of the set above (rounded down to the plate step),
   * and the cursor in its reps.
   */
  const addDropNow = useCallback(
    (exId: string, setId: string) => {
      if (repeatTap(lastAdd, `drop:${exId}`, Date.now())) return;
      const dropId = randomUUID();
      fieldNav.focusWhenReady(`${dropId}:reps`);
      void op((l) => {
        const picked = withPick(exId)(l);
        const doc = picked.blocks.flatMap((b) => b.exercises).find((e) => e.id === exId);
        if (!doc) return l;
        // Logger v2: a bodyweight exercise's drop works from its added weight (shared addLoggerDrop; the same as
        // addDropSet for every other exercise).
        const add = v2Ref.current ? addLoggerDrop : addDropSet;
        return add(picked, exId, setId, dropId, weightUnitOf(progressionRef.current.units), prefillSets(doc, lastRef.current, progressionRef.current), nowIso());
      });
    },
    [fieldNav, op, withPick],
  );

  /** "Both / All exercises · one drop each" in a superset: a drop after each set, the cursor in the first one's reps. */
  const addDropsNow = useCallback(
    (targets: ReadonlyArray<{ exId: string; setId: string }>) => {
      if (repeatTap(lastAdd, `drops:${targets.map((t) => t.exId).join(',')}`, Date.now())) return;
      const ids = targets.map(() => randomUUID());
      if (ids[0]) fieldNav.focusWhenReady(`${ids[0]}:reps`);
      void op((l) =>
        targets.reduce((acc, t, i) => {
          const doc = acc.blocks.flatMap((b) => b.exercises).find((e) => e.id === t.exId);
          return doc ? addDropSet(acc, t.exId, t.setId, ids[i], weightUnitOf(progressionRef.current.units), prefillSets(doc, lastRef.current, progressionRef.current), nowIso()) : acc;
        }, l),
      );
    },
    [fieldNav, op],
  );

  /**
   * Delete set (swipe, ···, VoiceOver's action, the ⋯ menu): no "Are you sure?" any more; the set (with
   * its drops) goes at once and "Set 2 deleted · 140 lb × 6 · Undo" puts it back in its place, numbers and tick
   * included (logger-changes board). A newer delete replaces the toast.
   */
  const [deleted, setDeleted] = useState<DeletedUndo | null>(null);
  const deletedSeq = useRef(0);
  const deleteNow = useCallback(
    (exId: string, setId: string) => {
      if (!canRef.current.type) return;
      // The Undo snapshot is taken from the stored doc as the edit runs (not the screen's copy).
      let made: Omit<DeletedUndo, 'id'> | null = null;
      void op((l) => {
        const doc = l.blocks.flatMap((b) => b.exercises).find((e) => e.id === exId);
        const removal = doc ? setRemoval(doc, setId) : null;
        if (!doc || !removal) return l;
        const row = setRows(doc, progressionRef.current.units, prefillSets(doc, lastRef.current, progressionRef.current)).find((r) => r.setId === setId);
        const superset = l.blocks.find((b) => b.exercises.some((e) => e.id === exId))?.kind === 'superset';
        const drops = removal.sets.filter((x) => x.setType === 'drop').length - (row?.tagKind === 'drop' ? 1 : 0);
        made = { message: row ? deletedSetMessage(row, drops, superset ? doc.exerciseName : null) : 'Set deleted', removed: [removal] };
        return removeLogSets(l, [removal], nowIso());
      }).then(() => {
        if (!made) return;
        deletedSeq.current += 1;
        // One toast at a time: a delete replaces Mark all's Undo.
        undoRef.current = null;
        setUndo(null);
        setDeleted({ id: deletedSeq.current, ...made });
      });
    },
    [op],
  );
  const undoDeleteNow = () => {
    const d = deleted;
    setDeleted(null);
    if (!d || !canRef.current.type) return;
    // VoiceOver: back onto the set that came back.
    const first = d.removed[0]?.sets[0]?.id;
    if (first) fieldNav.a11yFocusWhenReady(first);
    // restoreLogSets leaves the log unchanged when the set can't come back: the exercise is full (say so), or anything
    // else (the set a drop belonged to is gone, the exercise was removed…).
    let refused: string | null = null;
    void op((l) => {
      const fits = restoreFits(l, d.removed);
      if (!fits.ok) {
        const name = l.blocks.flatMap((b) => b.exercises).find((e) => e.id === fits.logExerciseId)?.exerciseName ?? 'This exercise';
        refused = `Can’t undo: ${name} already has ${MAX_LOG_SETS} sets, the most an exercise can hold. Delete one first.`;
        return l;
      }
      const next = restoreLogSets(l, d.removed, nowIso());
      if (next === l) refused = 'This set can’t come back.';
      return next;
    }).then(() => {
      if (refused) setInfo({ title: 'Can’t undo', lines: [refused], testID: 'undo-full-info' });
    });
  };

  const tableFor = useMemo(() => {
    const cache = new Map<string, TableHandlers>();
    return (ex: ExerciseModel): TableHandlers => {
      const exId = ex.logExerciseId;
      const known = cache.get(exId);
      if (known) return known;
      const pickFirst = withPick(exId);
      const made: TableHandlers = {
        onType: (row: RowModel, patch) => {
          skippedSets.current.delete(row.setId);
          void op((l) => updateActual(pickFirst(l), row.setId, patch));
        },
        onTick: (row) => {
          const now = Date.now();
          if (ignoreTick(lastTick.current, row.setId, now)) return;
          lastTick.current = { setId: row.setId, at: now };
          Keyboard.dismiss();
          if (row.done) {
            void tick(row.setId);
            return;
          }
          // The numbers are worked out from the stored doc as the edit runs, like the boxes show them.
          tickNow((l) => {
            const picked = pickFirst(l);
            const doc = picked.blocks.flatMap((b) => b.exercises).find((e) => e.id === exId);
            if (!doc) return l;
            // Logger v2: a bodyweight exercise's added weight pre-fills too (loggerSetValues; the same as resolveSetValues
            // for every other exercise).
            const values = v2Ref.current ? loggerSetValues : resolveSetValues;
            return completeSetWith(picked, row.setId, values(doc, row.setId, prefillSets(doc, lastRef.current, progressionRef.current), weightUnitOf(progressionRef.current.units)), nowIso());
          });
        },
        onDelete: (row) => deleteNow(exId, row.setId),
        onAddDrop: (row) => addDropNow(exId, row.setId),
        onRowMenu: (row) => {
          Keyboard.dismiss();
          tapHaptic();
          const name = docOf(exId)?.exerciseName;
          // Add drop set above Delete set (approved SS3 board).
          // Delete set stays in the menu on the last set, off, with its reason.
          const items: MenuItem[] = setMenuOf(row).map((m) =>
            m.key === 'add-drop'
              ? { title: m.title, testID: 'menu-row-add-drop', onPress: () => addDropNow(exId, row.setId) }
              : { title: m.title, testID: 'menu-delete-set', destructive: true, disabled: m.disabled, detail: m.reason, onPress: () => deleteNow(exId, row.setId) },
          );
          // "Per side" (coach, 8 Dec): marks the whole exercise Each side, like the coach's option; it says On or Off.
          // Logger v2 only (the classic screen keeps its menu); cardio has no sides.
          const doc = docOf(exId);
          if (v2Ref.current && doc && doc.trackingType !== 'cardio') {
            const on = doc.eachSide === true;
            items.splice(items.length - 1, 0, {
              title: 'Per side',
              testID: 'menu-per-side',
              detail: on ? 'On' : 'Off',
              onPress: () => void op((l) => setEachSide(l, exId, !on, nowIso())),
            });
          }
          if (items.length > 0) setSetMenu({ title: name ? `${row.name} · ${name}` : row.name, items });
        },
        onTag: (row) => {
          if (row.tagKind !== 'normal') setInfo(TAG_INFO[row.tagKind]);
        },
      };
      cache.set(exId, made);
      return made;
    };
  }, [withPick, op, tick, tickNow, docOf, addDropNow, deleteNow]);

  /** Last time's sheet (showHistory below, which reads the latest last results). */
  const showHistoryRef = useRef<(ex: LogExerciseDoc) => void>(() => undefined);
  const openNoteRef = useRef<(ex: LogExerciseDoc) => void>(() => undefined);
  const handlers: PageHandlers = useMemo(
    () => ({
      table: tableFor,
      onAddSet: (ex) => repeatTap(lastAdd, `add:${ex.logExerciseId}`, Date.now()) ? undefined : void op((l) => addLogSet(withPick(ex.logExerciseId)(l), ex.logExerciseId, randomUUID, nowIso())),
      onAddRound: (m) => repeatTap(lastAdd, `round:${m.blockId}`, Date.now()) ? undefined : void op((l) => addRound(l, m.blockId, randomUUID, nowIso())),
      onDrop: (ex, afterSetId) => addDropNow(ex.logExerciseId, afterSetId),
      onSupersetDrop: (m) => {
        Keyboard.dismiss();
        const d = m.drop;
        if (d.kind !== 'ready') return;
        const items: MenuItem[] = d.choices.map((c) => ({
          title: c.name,
          testID: `menu-drop-${c.exerciseIndex}`,
          leading: <ExerciseDot index={c.exerciseIndex} dim={!c.enabled} accessible={false} />,
          detail: c.detail,
          disabled: !c.enabled,
          onPress: () => c.afterSetId && addDropNow(c.logExerciseId, c.afterSetId),
        }));
        if (d.all) {
          const targets = d.choices.flatMap((c) => (c.afterSetId ? [{ exId: c.logExerciseId, setId: c.afterSetId }] : []));
          items.push({ title: d.all.title, testID: 'menu-drop-all', detail: d.all.detail, onPress: () => addDropsNow(targets) });
        }
        setSetMenu({ title: d.title, subtitle: d.subtitle, items });
      },
      onInfo: (ex) => setInfoFor({ name: ex.name, exerciseId: ex.exerciseId }),
      onMessage: (ex) => {
        const doc = docOf(ex.logExerciseId);
        if (doc) openNoteRef.current(doc);
      },
      // ⇄: the coach's substitute when there is one still to choose, else any exercise from the library.
      onSwap: (ex) => {
        const doc = docOf(ex.logExerciseId);
        if (!doc) return;
        const sub = substituteOf(doc);
        if (sub && !sub.locked) setSubFor(doc);
        else setPicker({ mode: 'swap', ex: doc });
      },
      onSubstitute: (ex) => {
        Keyboard.dismiss();
        const doc = docOf(ex.logExerciseId);
        if (doc && substituteOf(doc)?.locked === false) setSubFor(doc);
      },
      onLastTime: (ex) => {
        Keyboard.dismiss();
        const doc = docOf(ex.logExerciseId);
        if (doc) showHistoryRef.current(doc);
      },
      onChoose: (blockId, logExerciseId) => {
        Keyboard.dismiss();
        void op((l) => pickingFirst(l, blockId, logExerciseId, nowIso()));
      },
      // The superset table's ✓: one edit for the whole line, so the round is ticked (or unticked) at once.
      onTickLine: (entries, done) => {
        const key = entries.map((e) => e.row.setId).join(',');
        const now = Date.now();
        if (ignoreTick(lastTick.current, key, now)) return;
        lastTick.current = { setId: key, at: now };
        Keyboard.dismiss();
        const sets = entries.map((e) => ({ logExerciseId: e.ex.logExerciseId, setId: e.row.setId }));
        const ctx = () => ({ last: lastRef.current, progression: progressionRef.current, nowIso: nowIso() });
        if (done) {
          if (canRef.current.tick) void op((l) => tickLine(l, sets, true, ctx()));
          return;
        }
        tickNow((l) => tickLine(l, sets, false, ctx(), skippedSets.current));
      },
      // The line's menu: each exercise's Add drop set and Delete set (off on its last set, saying why).
      onLineMenu: (title, entries) => {
        Keyboard.dismiss();
        tapHaptic();
        const sets = entries.map((e) => ({ logExerciseId: e.ex.logExerciseId, setId: e.row.setId }));
        // "Skip <exercise> this round" (design review): the others are ticked, its set stays open, recorded as not
        // done (never with made-up numbers). Only while the round has another exercise to tick.
        const skips: MenuItem[] =
          entries.length < 2
            ? []
            : entries
                .filter(({ row }) => !row.done)
                .map(({ ex, row }) => ({
                  title: `Skip ${ex.name} this round`,
                  testID: `menu-line-skip-${ex.exerciseIndex}`,
                  leading: <ExerciseDot index={ex.exerciseIndex} accessible={false} />,
                  onPress: () => {
                    skippedSets.current.add(row.setId);
                    const ctx = { last: lastRef.current, progression: progressionRef.current, nowIso: nowIso() };
                    void markDone((l) => tickLine(l, sets, false, ctx, skippedSets.current)).then((ticked) => ticked && tapHaptic());
                  },
                }));
        // "Note for Luca": the superset cards have no Note chip, so the round menu offers it too (which exercise next).
        const noteFor = (ex: (typeof entries)[number]['ex']) => {
          const doc = docOf(ex.logExerciseId);
          if (doc) setTimeout(() => setNoteFor(doc), SHEET_CLOSE_MS);
        };
        const noteTitle = `Note for ${coachName ?? 'your coach'}`;
        const note: MenuItem[] = !canRef.current.message
          ? []
          : [
              {
                title: entries.length === 1 ? `${noteTitle} · ${entries[0].ex.name}` : `${noteTitle}…`,
                testID: 'menu-line-note',
                onPress: () => {
                  if (entries.length === 1) return noteFor(entries[0].ex);
                  setTimeout(
                    () =>
                      setSetMenu({
                        title: `${noteTitle} about…`,
                        items: entries.map(({ ex }) => ({
                          title: ex.name,
                          testID: `menu-note-${ex.exerciseIndex}`,
                          leading: <ExerciseDot index={ex.exerciseIndex} accessible={false} />,
                          onPress: () => noteFor(ex),
                        })),
                      }),
                    SHEET_CLOSE_MS,
                  );
                },
              },
            ];
        const items: MenuItem[] = entries.flatMap(({ ex, row }) =>
          setMenuOf(row).map((m) => {
            const leading = <ExerciseDot index={ex.exerciseIndex} dim={m.disabled} accessible={false} />;
            return m.key === 'add-drop'
              ? { title: `${m.title} · ${ex.name}`, testID: `menu-line-drop-${ex.exerciseIndex}`, leading, onPress: () => addDropNow(ex.logExerciseId, row.setId) }
              : {
                  title: `${m.title} · ${ex.name}`,
                  testID: `menu-line-delete-${ex.exerciseIndex}`,
                  leading,
                  destructive: true,
                  disabled: m.disabled,
                  detail: m.reason,
                  onPress: () => deleteNow(ex.logExerciseId, row.setId),
                };
          }),
        );
        const all = [...skips, ...items, ...note];
        if (all.length > 0) setSetMenu({ title, items: all });
      },
    }),
    [tableFor, op, withPick, docOf, addDropNow, addDropsNow, markDone, tickNow, deleteNow, coachName],
  );

  /** Last time's sheet for an exercise (the Last time chip, or "Last: …" on a superset): the date and each set. */
  const showHistory = (ex: LogExerciseDoc) => {
    const lines = historyLines(ex, last[ex.exerciseId]?.sets ?? [], units);
    const when = last[ex.exerciseId]?.finishedAt;
    // "Last time" as the title and the exercise as a smaller line under it (a long name wrapped the big title).
    setInfo({
      title: 'Last time',
      subtitle: ex.exerciseName,
      lines: lines.length > 0 ? [...(when ? [historyDate(when)] : []), ...lines] : ['First time. Your numbers will show here next time.'],
      testID: 'history-sheet',
    });
  };
  // Logger v2: the redesigned Last time sheet for an exercise that logs reps (the others keep the sheet above). It
  // opens at once on last_results (the copy above) and swaps in the last few sessions when they arrive.
  const [lastSheet, setLastSheet] = useState<{ ex: LogExerciseDoc; fetched: PastSession[] | null; note?: string } | null>(null);
  const showLastTime = (ex: LogExerciseDoc) => {
    if (!v2 || !(targetFieldsFor(ex.trackingType).includes('reps') || isBodyweightLoad(ex))) return showHistory(ex);
    setLastSheet({ ex, fetched: null });
    fetchPastSessions(ex.exerciseId, log.id)
      .then((fetched) => setLastSheet((cur) => (cur && cur.ex.id === ex.id ? { ...cur, fetched } : cur)))
      .catch(() => setLastSheet((cur) => (cur && cur.ex.id === ex.id ? { ...cur, fetched: [] } : cur)));
  };
  showHistoryRef.current = showLastTime;

  // Logger v2's Notes tab: today's note to the coach (the same save as the Note sheet), with the last session's notes
  // on this exercise above it (fetched like History; nothing shown until they arrive).
  const [notePast, setNotePast] = useState<{ exId: string; notes: Array<{ who: string; text: string }> } | null>(null);
  const openNote = (ex: LogExerciseDoc) => {
    setNoteFor(ex);
    if (!v2) return;
    setNotePast({ exId: ex.id, notes: [] });
    const show = (fetched: PastSession[] | null) => {
      const notes = pastNotes(sheetPages(ex, sessionsToShow(fetched, last[ex.exerciseId]), units, coachName, new Date()));
      setNotePast((cur) => (cur && cur.exId === ex.id ? { exId: ex.id, notes } : cur));
    };
    fetchPastSessions(ex.exerciseId, log.id)
      .then(show)
      .catch(() => show(null));
  };
  openNoteRef.current = openNote;

  /**
   * "Use these numbers" (owner-approved rule, shared fillFromPast): today's open sets take that session's numbers in
   * order; ticked sets never change. "Numbers filled · Undo" puts the earlier numbers back on sets still open.
   */
  const [filled, setFilled] = useState<{ id: number; message: string; before: Array<{ setId: string; patch: ActualPatch }> } | null>(null);
  const filledSeq = useRef(0);
  const fillNumbers = (ex: LogExerciseDoc, sets: PastSession['sets']) => {
    // Nothing would change: say so quietly on the sheet itself (no second sheet over it), and keep it open.
    if (fillFromPast(log, ex.id, sets).filledSetIds.length === 0) {
      setLastSheet((cur) => (cur ? { ...cur, note: nothingToFillNote(sets) } : cur));
      return;
    }
    setLastSheet(null);
    let before: Array<{ setId: string; patch: ActualPatch }> = [];
    void op((l) => {
      const doc = l.blocks.flatMap((b) => b.exercises).find((e) => e.id === ex.id);
      const r = fillFromPast(withPick(ex.id)(l), ex.id, sets);
      before = r.filledSetIds.flatMap((setId) => {
        const s = doc?.sets.find((x) => x.id === setId);
        // Every number fillFromPast can fill, incline and level included, so Undo puts each back.
        return s
          ? [
              {
                setId,
                patch: {
                  actualReps: s.actualReps,
                  actualWeightKg: s.actualWeightKg,
                  actualDurationS: s.actualDurationS,
                  actualDistanceM: s.actualDistanceM,
                  actualInclinePct: s.actualInclinePct ?? null,
                  actualLevel: s.actualLevel ?? null,
                },
              },
            ]
          : [];
      });
      return r.filledSetIds.length > 0 ? r.log : l;
    }).then(() => {
      // Changed meanwhile (a tick from the lock screen): nothing was filled, nothing to undo.
      if (before.length === 0) return;
      tapHaptic();
      filledSeq.current += 1;
      setFilled({ id: filledSeq.current, message: `${before.length} ${before.length === 1 ? 'set' : 'sets'} filled from last time`, before });
    });
  };
  const undoFilled = () => {
    const f = filled;
    setFilled(null);
    if (!f || !canRef.current.type) return;
    void op((l) =>
      f.before.reduce((acc, b) => {
        const open = acc.blocks.some((bl) => bl.exercises.some((e) => e.sets.some((s) => s.id === b.setId && s.completedAt === null)));
        return open ? updateActual(acc, b.setId, b.patch) : acc;
      }, l),
    );
  };

  /**
   * Mark all (approved LG2 board): ticks straight away, then "4 sets ticked · Undo" for 5 seconds instead of a
   * question first. The bar says how many got no weight (maybe bodyweight) and how many stay open (no numbers yet).
   */
  const [undo, setUndo] = useState<MarkAllUndo | null>(null);
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const undoSeq = useRef(0);
  const markAllNow = (logExerciseIds: string[], pickOf: string | null) => {
    Keyboard.dismiss();
    const picked = pickOf ? withPick(pickOf)(log) : log;
    const plan = markAllPlan(picked, logExerciseIds, last, { history, units });
    if (plan.tick === 0) {
      const needsWeight = (plan.waitingForWeight ?? 0) > 0 && plan.waitingForWeight === plan.skip;
      setInfo({
        title: needsWeight ? 'Add a weight first' : 'Nothing to tick yet',
        lines: [needsWeight ? 'These sets need a weight. Type it in, then tick each one.' : 'These sets have no numbers yet. Type them in, then tick each one.'],
        testID: 'mark-all-info',
      });
      return;
    }
    const edit: { before: WorkoutLogDoc | null; after: WorkoutLogDoc | null } = { before: null, after: null };
    void markDone((l) => {
      const after = withAddedWeights(l, markAll(pickOf ? withPick(pickOf)(l) : l, logExerciseIds, lastRef.current, nowIso(), progressionRef.current));
      edit.before = l;
      edit.after = after;
      return after;
    }).then((ticked) => {
      if (!ticked || !edit.before || !edit.after) return;
      tapHaptic();
      const ids = newlyTicked(edit.before, edit.after);
      undoSeq.current += 1;
      // A second Mark all while the bar is up joins it: one Undo takes back both (build 9 review).
      const joined = stackMarkAllUndo(undoRef.current, { before: edit.before, after: edit.after, ticked: ids }, plan, undoSeq.current);
      undoRef.current = joined;
      setUndo(joined);
      setDeleted(null);
    });
  };
  const undoMarkAllNow = () => {
    const u = undoRef.current;
    undoRef.current = null;
    setUndo(null);
    // Gated like every edit; the reminder Mark all moved goes back (or is cancelled when no tick is left).
    if (u && canRef.current.tick) void undoTicks((l) => undoMarkAllStack(l, u, nowIso()));
  };
  // The coach took over: nothing to undo here any more.
  useEffect(() => {
    if (!readOnly) return;
    undoRef.current = null;
    setUndo(null);
    setDeleted(null);
  }, [readOnly]);
  // Leaving the page ends a delete's Undo (logger-changes board).
  const screenKey = screen.mode === 'pages' ? `${screen.section}:${screen.page}` : screen.mode;
  useEffect(() => {
    setDeleted(null);
  }, [screenKey]);

  const confirmRemoveExercise = (ex: LogExerciseDoc) => {
    const choice = blockOf(ex.id)?.kind === 'choice';
    Alert.alert(`Remove ${ex.exerciseName}?`, choice ? 'The whole pick-one group is removed from this workout.' : 'Its sets are removed from this workout.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          // A set delete's Undo can't bring sets back into an exercise that's gone.
          setDeleted(null);
          void op((l) => removeLogExercise(l, ex.id, nowIso()));
        },
      },
    ]);
  };

  /** Logger v2 ••• "Remove exercise": the same question and removal as the Swap sheet's (the menu has closed by now). */
  const removeFromMenu = (logExerciseId: string) => {
    const ex = log.blocks.flatMap((b) => b.exercises).find((e) => e.id === logExerciseId);
    if (ex) confirmRemoveExercise(ex);
  };

  /**
   * Remove exercise, from the bottom of its Swap sheet (no ··· menu any more): the sheet closes, then the same question
   * as before (after the sheet has gone: iOS can't show an alert while a sheet is still closing).
   */
  const removeFromSheet = (ex: LogExerciseDoc) => {
    setPicker(null);
    setSubFor(null);
    setTimeout(() => confirmRemoveExercise(ex), SHEET_CLOSE_MS);
  };

  /**
   * "Note for Luca" in a superset exercise's Swap sheet: its card has no Note chip (straight pages do), and the old
   * ··· menu that held it is gone (code review, #93). Null elsewhere.
   */
  const noteFromSheet = (ex: LogExerciseDoc): { label: string; onPress: () => void } | null =>
    blockOf(ex.id)?.kind === 'superset'
      ? {
          label: `Note for ${coachName ?? 'your coach'}`,
          onPress: () => {
            setPicker(null);
            setSubFor(null);
            setTimeout(() => setNoteFor(ex), SHEET_CLOSE_MS);
          },
        }
      : null;

  /** + Exercise: the picker, or (the session is full) why not. */
  const addExercise = (afterBlockId: string | null) => {
    Keyboard.dismiss();
    const block = afterBlockId ? log.blocks.find((b) => b.id === afterBlockId) : undefined;
    // On a superset: into it, or after it as its own page (coach advisor, 30 Nov). Each says why when it can't.
    if (block?.kind === 'superset') {
      const into = canAddToSuperset(log, block.id);
      const after = canAddLogExercise(log);
      setSetMenu({
        title: 'Add an exercise',
        items: [
          {
            title: 'Add to this superset',
            testID: 'add-into-superset',
            disabled: !into,
            detail: !into ? SUPERSET_FULL : 'Done back to back with the others, every round',
            onPress: () => setPicker({ mode: 'into', intoBlockId: block.id }),
          },
          {
            title: 'Add after this superset',
            testID: 'add-after-superset',
            disabled: !after,
            detail: after ? 'Its own page, next' : ADD_EXERCISE_LIMIT,
            onPress: () => setPicker({ mode: 'add', afterBlockId: block.id }),
          },
        ],
      });
      return;
    }
    if (canAddLogExercise(log)) return setPicker({ mode: 'add', afterBlockId });
    setInfo({ title: 'Can’t add another exercise', lines: [ADD_EXERCISE_LIMIT], testID: 'add-limit-info' });
  };

  /** Logger v2 •••: the exercise picker straight away (a superset's "Add … after" / "to Superset A", "Superset with a new exercise"). */
  const openPicker = (p: Picker) => {
    Keyboard.dismiss();
    setPicker(p);
  };
  /** Logger v2 ••• "Superset with next": this exercise and the next block become one superset; the page stays (same block id). */
  const supersetWithNextNow = (blockId: string) => {
    Keyboard.dismiss();
    setDeleted(null);
    void op((l) => supersetWithNext(l, blockId, nowIso()));
  };
  /** Logger v2 ••• "Superset with…" (Luis #53): pair this exercise with any exercise of the section; the page stays (same block id). */
  const supersetWithNow = (blockId: string, logExerciseId: string) => {
    Keyboard.dismiss();
    setDeleted(null);
    void op((l) => supersetWith(l, blockId, logExerciseId, nowIso()));
  };
  /** Logger v2 ••• "Remove from superset": the exercise gets its own page right after; the screen follows it there. */
  const splitFromSupersetNow = (blockId: string, logExerciseId: string) => {
    Keyboard.dismiss();
    setDeleted(null);
    void op((l) => {
      const next = splitFromSuperset(l, blockId, logExerciseId, randomUUID, nowIso());
      if (next !== l) jumpTo.current = next.blocks.find((b) => !l.blocks.some((o) => o.id === b.id))?.id ?? null;
      return next;
    });
  };

  const pick = (choice: ExercisePick) => {
    const p = picker;
    setPicker(null);
    if (p?.mode === 'swap') {
      // The swapped exercise's deleted set belongs to the old one: its Undo goes.
      setDeleted(null);
      void op((l) => swapLogExercise(l, p.ex.id, choice, nowIso()));
      return;
    }
    if (p?.mode === 'pair') {
      // "Superset with a new exercise": the page stays (same block id), now a superset with the new exercise second.
      void op((l) => supersetWithNewExercise(l, choice, p.blockId, randomUUID, nowIso()));
      return;
    }
    if (p?.mode === 'into') {
      // Joins the superset on this page: the page stays, its table gains a column group.
      void op((l) => addLogExerciseToSuperset(l, choice, p.intoBlockId, randomUUID, nowIso()));
      return;
    }
    const after = p?.mode === 'add' ? p.afterBlockId : null;
    void op((l) => {
      const next = addLogExercise(l, choice, randomUUID, nowIso(), after);
      // Straight to the new exercise's page: the one block that wasn't there before.
      if (next !== l) jumpTo.current = next.blocks.find((b) => !l.blocks.some((o) => o.id === b.id))?.id ?? null;
      return next;
    });
  };

  /** "Resistance Training · Superset 3" over the substitute sheet. */
  const subContext = (ex: LogExerciseDoc): string => {
    for (const s of sections) {
      const page = s.pages.find((p) => log.blocks[p.blockIndex]?.exercises.some((e) => e.id === ex.id));
      if (page) return page.kind === 'superset' ? `${s.title} · Superset ${page.number}` : s.title;
    }
    return log.name;
  };

  // ---- Finish and discard ----
  // Read only: the coach may have taken over while the alert was open. iOS can't close an open Alert from code, so
  // its buttons do nothing then (the edits below are gated too).
  const discardNow = () => {
    if (!canRef.current.discard) return;
    setLeaving(true);
    void discard().then(back, (e: unknown) => {
      setLeaving(false);
      throw e;
    });
  };
  const confirmDiscard = () =>
    Alert.alert('Discard this workout?', 'Your ticked sets won’t be saved.', [
      { text: 'Keep going', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: discardNow },
    ]);
  /** ×: "Keep going later" (the workout stays open, Continue on Today) or "Discard workout". */
  const askLeave = () => {
    Keyboard.dismiss();
    if (!canRef.current.discard) return back();
    Alert.alert('Leave this workout?', 'Keep going later from Today, or throw it away.', [
      { text: 'Keep going later', onPress: back },
      { text: 'Discard workout', style: 'destructive', onPress: () => (completedSetCount(log) > 0 ? confirmDiscard() : discardNow()) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  // Android's back button / back gesture asks the same as × instead of leaving without a word (Android emulator check,
  // 1 Dec 2026). Open sheets and alerts take the back press first; iOS has no back button, so it is unaffected.
  const askLeaveRef = useRef(askLeave);
  askLeaveRef.current = askLeave;
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        askLeaveRef.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  /** The bottom button: Next (asking first when sets on this page are not ticked) or Finish workout. */
  const goNext = (at: FlowPlace) => {
    const action = nextAction(log, sections, at);
    const move = () => (action.kind === 'finish' ? setFinishOpen(true) : setScreen({ mode: 'pages', ...action.to }));
    if (action.kind === 'finish') return move();
    confirmLeave(at, move);
  };
  /** Leaving a page with Next: asks first when it has sets not ticked (Tick all / Skip them / Cancel), then moves. */
  const confirmLeave = (at: FlowPlace, move: () => void) => {
    const page = sections[at.section]?.pages[at.page];
    const open = page ? openSetsOnPage(log, page) : { count: 0, logExerciseIds: [] };
    if (open.count === 0) return move();
    const pickOf = page?.kind === 'option' ? (open.logExerciseIds[0] ?? null) : null;
    Alert.alert(notTickedTitle(open.count), 'Tick them with the numbers shown, or skip them for today.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Skip them', onPress: move },
      {
        text: 'Tick all',
        onPress: () =>
          void markDone((l) => withAddedWeights(l, markAll(pickOf ? withPick(pickOf)(l) : l, open.logExerciseIds, lastRef.current, nowIso(), progressionRef.current))).then((ticked) => {
            if (ticked) tapHaptic();
            move();
          }),
      },
    ]);
  };
  const saved = readFinishNotes(log.notes);
  const finishNow = async (feel: Feeling | null, note: string) => {
    if (!canRef.current.finish) return;
    setFinishing(true);
    try {
      await op((l) => setLogNotes(l, composeFinishNotes(feel, note), nowIso()));
      // Finish, then the sticker reveal, then the summary. Each replaces this screen.
      setLeaving(true);
      if (await finish()) {
        lastScreen.delete(log.id);
        setFinishOpen(false);
        router.replace({ pathname: '/log/[id]/reveal', params: { id: log.id } });
      } else {
        setLeaving(false);
      }
    } catch (e) {
      setLeaving(false);
      throw e;
    } finally {
      setFinishing(false);
    }
  };

  // The phone's own uploads: nothing to say while watching the coach (his saves are his).
  const syncLate = useDelayedFlag(syncStatus !== 'synced', SYNC_PILL_AFTER_MS) && !readOnly;

  const sheets = (
    <WindowInsets>
      <ExercisePicker
        title={
          picker?.mode === 'swap'
            ? `Swap ${picker.ex.exerciseName}`
            : picker?.mode === 'into'
              ? 'Add to this superset'
              : picker?.mode === 'pair'
                ? 'Superset with a new exercise'
                : 'Add an exercise'
        }
        subtitle={
          picker?.mode === 'add'
            ? (addExerciseLine(log, picker.afterBlockId) ?? undefined)
            : picker?.mode === 'into'
              ? (addToSupersetLine(log, picker.intoBlockId) ?? undefined)
              : undefined
        }
        visible={picker !== null}
        onPick={pick}
        onClose={() => setPicker(null)}
        remove={picker?.mode === 'swap' && can.more ? () => removeFromSheet(picker.ex) : null}
        note={picker?.mode === 'swap' && can.message ? noteFromSheet(picker.ex) : null}
        excludeId={picker?.mode === 'swap' ? picker.ex.exerciseId : undefined}
      />
      <ExerciseInfoSheet name={infoFor?.name ?? null} detail={infoFor ? details[infoFor.exerciseId] : undefined} onClose={() => setInfoFor(null)} sans={v2} />
      <NoteSheet
        exerciseName={noteFor?.exerciseName ?? null}
        initial={noteFor?.note ?? ''}
        onSave={(note) => {
          const ex = noteFor;
          setNoteFor(null);
          if (ex) void op((l) => setExerciseNote(l, ex.id, note, nowIso()));
        }}
        onClose={() => setNoteFor(null)}
        {...(v2 && noteFor
          ? {
              title: `Notes · ${noteFor.exerciseName}`,
              sans: true,
              label: coachName ? `Note for ${coachName} today` : 'Note for your coach today',
              past: notePast?.exId === noteFor.id ? notePast.notes : [],
            }
          : {})}
      />
      <InfoSheet title={info?.title ?? null} subtitle={info?.subtitle} lines={info?.lines ?? []} testID={info?.testID ?? 'info-sheet'} onClose={() => setInfo(null)} />
      <SubstituteSheet
        context={subFor ? subContext(subFor) : null}
        cards={subFor ? substituteCards(subFor, units) : []}
        onChoose={(substituteId) => {
          const ex = subFor;
          setSubFor(null);
          if (!ex) return;
          // The other option gets its own planned sets: anything typed here (nothing is ticked yet) is cleared.
          const run = () => {
            setDeleted(null);
            void op((l) => chooseSubstitute(l, ex.id, substituteId, randomUUID, nowIso()));
          };
          if (!hasTypedValues(ex)) return run();
          // After the sheet has gone: iOS can't show an alert while a sheet is still closing.
          setTimeout(
            () =>
              Alert.alert('Switch exercise?', `The numbers you typed for ${ex.exerciseName} will be cleared.`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Switch', onPress: run },
              ]),
            SHEET_CLOSE_MS,
          );
        }}
        onClose={() => setSubFor(null)}
        onRemove={subFor && can.more ? () => removeFromSheet(subFor) : null}
        note={subFor && can.message ? noteFromSheet(subFor) : null}
      />
      {lastSheet ? (
        <HistorySheet
          visible
          exerciseName={lastSheet.ex.exerciseName}
          bodyweight={isBodyweightLoad(lastSheet.ex)}
          units={units}
          pages={sheetPages(lastSheet.ex, sessionsToShow(lastSheet.fetched, last[lastSheet.ex.exerciseId]), units, coachName, new Date(), lastSheet.fetched !== null && lastSheet.fetched.length > 0 && lastSheet.fetched.length < PAST_SESSIONS)}
          loading={lastSheet.fetched === null}
          canUse={!readOnly && !inAmrapBlock(log, lastSheet.ex.id) && lastSheet.ex.sets.some((x) => x.completedAt === null)}
          note={lastSheet.note ?? null}
          onUse={(i) => {
            const sessions = sessionsToShow(lastSheet.fetched, last[lastSheet.ex.exerciseId]);
            const chosen = sessions[i];
            if (chosen) fillNumbers(lastSheet.ex, chosen.sets);
          }}
          onClose={() => setLastSheet(null)}
        />
      ) : null}
      <ActionMenu title={setMenu?.title ?? null} subtitle={setMenu?.subtitle} items={setMenu?.items ?? []} onClose={() => setSetMenu(null)} />
      <KeyboardBar nav={fieldNav} />
      <FinishSheet
        visible={finishOpen}
        model={finishModel(log)}
        initialFeel={saved.feel}
        initialNote={saved.note}
        busy={finishing}
        coachName={coachName}
        onKeepGoing={(feel, note) => {
          // Keep the draft: the feeling and the note are saved with the workout, so closing loses nothing.
          setFinishOpen(false);
          void op((l) => setLogNotes(l, composeFinishNotes(feel, note), nowIso()));
        }}
        onSaveDraft={(feel, note) => void op((l) => setLogNotes(l, composeFinishNotes(feel, note), nowIso()))}
        onFinish={(feel, note) => void finishNow(feel, note)}
        onDiscard={() => {
          setFinishOpen(false);
          confirmDiscard();
        }}
      />
    </WindowInsets>
  );

  const pill = syncLate ? (
    <View pointerEvents="none" style={styles.syncPill}>
      <SyncPill status={syncStatus} />
    </View>
  ) : null;

  if (screen.mode === 'overview') {
    const at = startPlace(log, sections);
    const toPages = () => (at ? setScreen({ mode: 'pages', ...at }) : setScreen({ mode: 'start', section: 0 }));
    // Logger v2: a row jumps to its exercise (shared jumpStop), sliding from the step that was on screen.
    const onStep = v2Step.current;
    const currentEx = onStep ? (log.blocks[onStep.blockIndex]?.exercises[onStep.exerciseIndex]?.id ?? null) : null;
    const jumpTo = (item: { blockIndex: number; exerciseIndex: number }) => {
      const blockOrder = sections.flatMap((x) => x.pages.map((pg) => pg.blockIndex));
      const to = jumpStop(log, blockOrder, item.blockIndex, item.exerciseIndex);
      if (!to) return;
      const from = v2Step.current;
      const place = (from && placeOfBlock(sections, from.blockIndex)) ?? placeOfBlock(sections, to.blockIndex);
      if (!place) return;
      setScreen({ mode: 'pages', ...place });
      setV2Jump({ to, from, n: Date.now() });
    };
    return (
      <View style={styles.fill}>
        <WorkoutOverview
          name={log.name}
          started={completedSetCount(log) > 0}
          sections={sections.map((section) => ({ section, groups: startGroups(log, section, units) }))}
          equipment={equipment}
          details={details}
          onStart={toPages}
          onSection={(i) => (sections[i]?.pages.length ? setScreen({ mode: 'pages', section: i, page: 0 }) : setScreen({ mode: 'start', section: i }))}
          onClose={toPages}
          onInfo={(item) => setInfoFor({ name: item.name, exerciseId: item.exerciseId })}
          onAddExercise={() => addExercise(null)}
          addExerciseReason={canAddLogExercise(log) ? null : ADD_EXERCISE_LIMIT}
          onFinish={() => setFinishOpen(true)}
          onDiscard={confirmDiscard}
          readOnly={readOnly}
          jump={v2 ? { onJump: jumpTo, currentId: currentEx } : undefined}
          progress={v2 ? workoutSetProgress(log) : undefined}
        />
        {pill}
        {sheets}
      </View>
    );
  }

  const sectionIndex = Math.min(screen.section, sections.length - 1);
  const section = sections[sectionIndex];

  if (screen.mode === 'start' || section.pages.length === 0) {
    const started = section.blockIndexes.some((bi) => log.blocks[bi].exercises.some((e) => e.sets.some((s) => s.completedAt !== null)));
    return (
      <SafeAreaView style={styles.fill} edges={['top', 'left', 'right']}>
        <SectionStart
          section={section}
          index={sectionIndex}
          of={sections.length}
          groups={startGroups(log, section, units)}
          details={details}
          started={started}
          onStart={() => setScreen({ mode: 'pages', section: sectionIndex, page: 0 })}
          onBack={askLeave}
          onInfo={(item) => setInfoFor({ name: item.name, exerciseId: item.exerciseId })}
          onAddExercise={() => addExercise(null)}
          addExerciseReason={canAddLogExercise(log) ? null : ADD_EXERCISE_LIMIT}
          readOnly={readOnly}
        />
        {pill}
        {sheets}
      </SafeAreaView>
    );
  }

  const pageIndex = Math.min(screen.page, section.pages.length - 1);
  const here = { section: sectionIndex, page: pageIndex };
  // Moving: swipe (into the next or previous section too), the bottom button (Next / Finish), or the title, which
  // opens the whole workout.
  const go = (to: { section: number; page: number } | null) => to && setScreen({ mode: 'pages', ...to });
  const prevSection = stepPlace(sections, { section: sectionIndex, page: 0 }, -1);
  const nextSection = stepPlace(sections, { section: sectionIndex, page: section.pages.length - 1 }, 1);
  const action = nextAction(log, sections, here);
  const firstAt = sections.findIndex((x) => x.pages.length > 0);
  const undoToast = (
    // One bar (one live region) for both: a set delete's Undo, else Mark all's.
    <UndoToast
      id={deleted ? -deleted.id : (undo?.id ?? 0)}
      message={deleted ? deleted.message : (undo?.message ?? null)}
      onUndo={deleted ? undoDeleteNow : undoMarkAllNow}
      onHide={() => {
        if (deleted) {
          setDeleted((d) => (d?.id === deleted.id ? null : d));
          return;
        }
        undoRef.current = null;
        setUndo(null);
      }}
      durationMs={deleted ? DELETE_UNDO_MS : undefined}
      focusUndo={deleted !== null}
      paused={keyboardUp}
      testID={deleted ? 'delete-toast' : 'mark-all-toast'}
      undoTestID={deleted ? 'delete-undo' : 'mark-all-undo'}
    />
  );
  if (v2) {
    return (
      <FieldNavContext.Provider value={fieldNav}>
        <View style={styles.fill}>
          <LoggerV2Pages
            log={log}
            sections={sections}
            here={here}
            units={units}
            last={last}
            history={history}
            details={details}
            handlers={handlers}
            readOnly={readOnly}
            recentSetId={recentSetId}
            title={headerLines(log, sections, here).title}
            coachName={coachName}
            coachNote={planNote.workout}
            exerciseNotes={exerciseNotes}
            lastLoaded={lastLoadedKey !== null && lastLoadedKey === exerciseKey}
            onPlace={(to) => setScreen({ mode: 'pages', ...to })}
            onSections={() => setScreen({ mode: 'overview' })}
            jump={v2Jump}
            onJumpDone={() => setV2Jump(null)}
            onStep={(st) => {
              v2Step.current = st;
            }}
            onClose={askLeave}
            onMarkAll={markAllNow}
            onFinish={() => setFinishOpen(true)}
            onAddExercise={can.addExercise ? (afterBlockId) => addExercise(afterBlockId) : null}
            addExerciseReason={(blockId) => (canAddLogExercise(log) || canAddToSuperset(log, blockId) ? null : ADD_EXERCISE_LIMIT)}
            onSupersetWithNext={can.addExercise ? supersetWithNextNow : null}
            onSupersetWith={can.addExercise ? supersetWithNow : null}
            onSupersetWithNew={can.addExercise ? (blockId) => openPicker({ mode: 'pair', blockId }) : null}
            onAddAfter={can.addExercise ? (blockId) => openPicker({ mode: 'add', afterBlockId: blockId }) : null}
            onAddInto={can.addExercise ? (blockId) => openPicker({ mode: 'into', intoBlockId: blockId }) : null}
            onSplitFromSuperset={can.addExercise ? splitFromSupersetNow : null}
            onRemoveExercise={can.more ? removeFromMenu : null}
            showInfo={setInfo}
            toast={
              // One bar at a time, and nothing hides a pending Undo: "sets filled" waits until a set delete's or Mark
              // all's Undo bar has gone, then shows (its own timer starts then).
              filled && !deleted && !undo ? (
                <UndoToast
                  id={1_000_000 + filled.id}
                  message={filled.message}
                  onUndo={undoFilled}
                  onHide={() => setFilled((f) => (f?.id === filled.id ? null : f))}
                  durationMs={DELETE_UNDO_MS}
                  paused={keyboardUp}
                  testID="filled-toast"
                  undoTestID="filled-undo"
                />
              ) : (
                undoToast
              )
            }
            toastOpen={undo !== null || deleted !== null || filled !== null}
            Scroll={PageScroll}
          />
          {pill}
          {sheets}
        </View>
      </FieldNavContext.Provider>
    );
  }
  return (
    <FieldNavContext.Provider value={fieldNav}>
      <View style={styles.fill}>
        <SectionPages
          key={section.key}
          log={log}
          section={section}
          page={pageIndex}
          units={units}
          last={last}
          history={history}
          details={details}
          handlers={handlers}
          readOnly={readOnly}
          recentSetId={recentSetId}
          header={headerLines(log, sections, here)}
          coachName={coachName}
          // The coach's note sits on the workout's first page.
          coachNoteOn={sectionIndex === firstAt ? 0 : -1}
          coachNote={planNote.workout}
          exerciseNotes={exerciseNotes}
          lastLoaded={lastLoadedKey !== null && lastLoadedKey === exerciseKey}
          edges={{
            prev: prevSection ? sections[prevSection.section].title : null,
            next: nextSection ? sections[nextSection.section].title : null,
          }}
          nextLabel={action.kind === 'finish' ? 'Finish workout' : action.label}
          showNext={!readOnly && completedSetCount(log) > 0}
          onPage={(page) => setScreen({ mode: 'pages', section: sectionIndex, page })}
          onEdge={(delta) => go(delta < 0 ? prevSection : nextSection)}
          onSections={() => setScreen({ mode: 'overview' })}
          onClose={askLeave}
          onMarkAll={markAllNow}
          onNext={(page) => goNext({ section: sectionIndex, page })}
          toastOpen={undo !== null || deleted !== null}
          onAddExercise={can.addExercise ? (afterBlockId) => addExercise(afterBlockId) : null}
          toast={undoToast}
        />
        {pill}
        {sheets}
      </View>
    </FieldNavContext.Provider>
  );
}

/** A section's pages, swiped left and right, under a light header (×, the title that opens the workout, time in). */
function SectionPages({
  log,
  section,
  page,
  units,
  last,
  history,
  details,
  handlers,
  readOnly,
  recentSetId,
  header,
  coachName,
  coachNoteOn,
  coachNote,
  exerciseNotes,
  lastLoaded,
  edges,
  nextLabel,
  showNext,
  onPage,
  onEdge,
  onSections,
  onClose,
  onMarkAll,
  onNext,
  toast,
  toastOpen,
  onAddExercise,
}: {
  log: WorkoutLogDoc;
  section: FlowSection;
  page: number;
  units: UnitsLike;
  last: LastResults;
  /** Auto progression history (empty when off). */
  history: ProgressionHistory;
  details: Parameters<typeof StraightPage>[0]['details'];
  handlers: PageHandlers;
  /** The coach logs this workout: the pages only show it (no Mark all or Next); moving around still works. */
  readOnly: boolean;
  recentSetId: string | null;
  /** "Lower Body · Main" over "Exercise 1 of 5 ▾". */
  header: { title: string; subtitle: string };
  coachName: string | null;
  /** The page showing the coach's note (-1: none in this section). */
  coachNoteOn: number;
  coachNote: string | null;
  /** The coach's note on each exercise of the plan, by log exercise id (shown in the iPad note card). */
  exerciseNotes: Record<string, string>;
  /** Last results loaded for these exercises (the note card's "first time" waits for it). */
  lastLoaded: boolean;
  /** The section a swipe past the first or last page goes on to (its title), or null. */
  edges: { prev: string | null; next: string | null };
  /** "Next: Leg Extension" or "Finish workout". */
  nextLabel: string;
  /** The bottom button shows once a set is ticked (never a Finish before anything is logged). */
  showNext: boolean;
  onPage: (page: number) => void;
  onEdge: (delta: -1 | 1) => void;
  /** The title: the workout overview, which lists every exercise. */
  onSections: () => void;
  onClose: () => void;
  /** Ticks every open set of these exercises; `pickOf` is the option a pick-one page picks first. */
  onMarkAll: (logExerciseIds: string[], pickOf: string | null) => void;
  onNext: (page: number) => void;
  /** The Undo bar after Mark all, floating just above the bottom button. */
  toast: ReactNode;
  /** The Undo bar is up: the pages get room under their last row, so it never covers a row that can be tapped. */
  toastOpen: boolean;
  /** + Exercise on a page: add one right after that page's block; null hides it (read only). */
  onAddExercise: ((afterBlockId: string | null) => void) | null;
}) {
  const { text, logText, space, radius, bigLabel, scheme } = useTheme();
  const largeText = useLargeText();
  const cta = heroCtaStyle(scheme);
  const [footerHeight, setFooterHeight] = useState(0);
  const [toastHeight, setToastHeight] = useState(0);
  // While the Undo bar floats over the bottom of the pages, they can scroll their last row up clear of it.
  const toastRoom = toastOpen ? toastHeight + space[2] : 0;
  const { width } = useWindowDimensions();
  // iPad: a wider centred column (two columns sideways); the bottom button and the Undo bar line up with the sets.
  const layout = useLogLayout();
  const columns = layout.columns;
  const column = { maxWidth: layout.maxWidth };
  const footerSlot = layout.split ? { width: columns.right, alignSelf: 'flex-end' as const } : null;
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<FlowPage>>(null);
  // A finger on a set row holds the page swipe (the row swipes instead); one swiped row open at a time.
  const openRow = useRef<{ current: () => void } | null>(null);
  const swipeHost = useMemo<RowSwipeHost>(
    () => ({
      lockPager: (locked) => listRef.current?.setNativeProps({ scrollEnabled: !locked }),
      opened: (close) => {
        if (openRow.current && openRow.current !== close) openRow.current.current();
        openRow.current = close;
      },
      pageBack: () => pageBackRef.current(),
    }),
    [],
  );
  // A rightward swipe that started on a set row: back a page (into the previous section from the first page).
  const pageBackRef = useRef(() => {});
  pageBackRef.current = () => {
    if (shown.current > 0) {
      const to = shown.current - 1;
      shown.current = to;
      listRef.current?.scrollToOffset({ offset: (to + lead) * width, animated: true });
      Keyboard.dismiss();
      onPage(to);
    } else if (edges.prev) onEdge(-1);
  };
  const shown = useRef(page);
  const initial = useRef(page).current;
  /** A swipe-through page before the first page when there is a section before this one (and one after the last). */
  const lead = edges.prev ? 1 : 0;
  const elapsed = useElapsed(log.startedAt);

  const models = useMemo(() => section.pages.map((p) => buildPage(log, p, units, last, history)), [log, section, units, last, history]);
  // The pages redraw when their models or the room under them change.
  const pageExtra = useMemo(() => ({ models, toastRoom, coachNote, exerciseNotes, lastLoaded }), [models, toastRoom, coachNote, exerciseNotes, lastLoaded]);

  // A page chosen from outside (Next, a change to the log): scroll there.
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    listRef.current?.scrollToOffset({ offset: (page + lead) * width, animated: true });
  }, [page, width, lead]);

  // VoiceOver: each page that comes on screen (swiped, Next) is read from its heading.
  const headings = useRef(new Map<number, HostInstance>());
  const headingRef = useCallback(
    (index: number) => (node: HostInstance | null) => {
      if (node) headings.current.set(index, node);
      else headings.current.delete(index);
    },
    [],
  );
  const refFor = useMemo(() => section.pages.map((_, i) => headingRef(i)), [section.pages, headingRef]);
  useEffect(() => {
    const t = setTimeout(() => {
      const node = headings.current.get(page);
      const tag = node ? findNodeHandle(node) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, 400);
    return () => clearTimeout(t);
  }, [page]);

  // A rotation or iPad resize changes the page width: stay on the same page.
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: (shown.current + lead) * width, animated: false });
  }, [width, lead]);

  const onMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    const raw = Math.round(e.nativeEvent.contentOffset.x / width) - lead;
    // Swiped onto the next or previous section's edge page: go on into that section.
    if (raw < 0 && edges.prev) return onEdge(-1);
    if (raw >= section.pages.length && edges.next) return onEdge(1);
    const i = Math.min(Math.max(0, raw), section.pages.length - 1);
    if (i === shown.current) return;
    shown.current = i;
    Keyboard.dismiss();
    onPage(i);
  };

  /** Mark all for a page, or null when there is nothing to mark (all ticked). */
  const markFor = (m: PageModel): (() => void) | null => {
    if (readOnly || m.allDone) return null;
    const ids = m.kind === 'superset' ? m.exercises.map((e) => e.logExerciseId) : [m.exercise.logExerciseId];
    return () => onMarkAll(ids, m.kind === 'option' ? m.exercise.logExerciseId : null);
  };
  const what = (p: FlowPage) => (p.kind === 'superset' ? 'Superset' : p.kind === 'option' ? 'Pick one' : 'Exercise');

  return (
    <RowSwipeContext.Provider value={swipeHost}>
    <View style={styles.fill}>
      <View style={[styles.header, { paddingTop: insets.top + space[1], paddingHorizontal: space[3], paddingBottom: space[2], gap: space[2] }]}>
        <Divider edge="bottom" />
        <CloseButton testID="close-section" onPress={onClose} accessibilityLabel={readOnly ? 'Back' : 'Leave workout. Asks: keep going later or discard.'} />
        <Pressable
          testID="pages-title"
          onPress={onSections}
          accessibilityRole="button"
          accessibilityLabel={`${header.title}. ${header.subtitle.replace(' ▾', '')}`}
          accessibilityHint="Shows every exercise, to jump to any of them."
          style={({ pressed }) => [styles.headerTitle, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={[logText('sectionHeading'), styles.centre]} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_SCALE}>
            {header.title}
          </Text>
          <Text testID="pages-sections" style={[logText('caption'), styles.centre, styles.muted]} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_SCALE}>
            {header.subtitle}
          </Text>
        </Pressable>
        <Text testID="log-elapsed" style={[text('caption'), styles.elapsed]} numberOfLines={2} adjustsFontSizeToFit maxFontSizeMultiplier={ELAPSED_MAX_SCALE}>
          {elapsed}
        </Text>
      </View>
      <FlatList
        ref={listRef}
        style={styles.fill}
        data={section.pages}
        extraData={pageExtra}
        keyExtractor={(p) => p.key}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        windowSize={3}
        initialNumToRender={1}
        initialScrollIndex={Math.min(initial, section.pages.length - 1)}
        getItemLayout={(_, index) => ({ length: width, offset: width * (index + lead), index })}
        ListHeaderComponent={edges.prev ? <EdgePage width={width} dir={-1} title={edges.prev} /> : undefined}
        ListFooterComponent={edges.next ? <EdgePage width={width} dir={1} title={edges.next} /> : undefined}
        onMomentumScrollEnd={onMomentumScrollEnd}
        onScrollToIndexFailed={(info) => listRef.current?.scrollToOffset({ offset: (info.index + lead) * width, animated: false })}
        renderItem={({ item, index }) => {
          const pageProps = (i: number) => ({
            page: i,
            units,
            details,
            handlers,
            // + Exercise: right after this page's exercise (after the whole superset), this session only.
            onAddExercise: onAddExercise ? () => onAddExercise(log.blocks[item.blockIndex]?.id ?? null) : null,
            // A superset can still take one into it once the session is full (and the other way round).
            addExerciseReason:
              canAddLogExercise(log) || canAddToSuperset(log, log.blocks[item.blockIndex]?.id ?? '') ? null : ADD_EXERCISE_LIMIT,
            headingRef: refFor[i] ?? null,
            readOnly,
            recentSetId,
            coachName,
            coachNote: i === coachNoteOn ? coachNote : null,
            exerciseNotes,
            lastLoaded,
          });
          const m = models[index];
          return (
            <PageScroll
              page={index}
              testID={`page-${index}`}
              style={{ width }}
              // Room for the ‹ › Done bar above the number pad, so the last rows can scroll clear of it.
              contentContainerStyle={[styles.pageContent, { padding: layout.gutter, paddingBottom: space[6] + KEYBOARD_BAR_HEIGHT + toastRoom }]}
            >
              <View style={[styles.column, column]} accessibilityLabel={`${what(item)} ${index + 1} of ${section.pages.length}`}>
                {m.kind === 'superset' ? (
                  <SupersetPage {...pageProps(index)} model={m} onMarkAll={markFor(m)} />
                ) : m.kind === 'option' ? (
                  <OptionPage {...pageProps(index)} model={m} onMarkAll={markFor(m)} />
                ) : (
                  <StraightPage {...pageProps(index)} model={m} onMarkAll={markFor(m)} />
                )}
              </View>
            </PageScroll>
          );
        }}
      />
      <View pointerEvents="box-none" style={[styles.toast, { bottom: (showNext ? footerHeight : insets.bottom) + space[2], paddingHorizontal: layout.gutter }]}>
        <View pointerEvents="box-none" style={[styles.column, column]}>
          <View style={footerSlot} onLayout={(e) => setToastHeight(e.nativeEvent.layout.height)}>
            {toast}
          </View>
        </View>
      </View>
      {showNext ? (
        <View
          onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
          style={[styles.footer, { paddingHorizontal: layout.gutter, paddingTop: space[3], paddingBottom: insets.bottom + space[2] }]}
        >
          <Divider edge="top" />
          {/* In the page's column (its own alignSelf: 'stretch' with a maxWidth sat it at the left edge on iPad). */}
          <View style={[styles.column, column]}>
          <Pressable
            testID="page-done"
            ph-label={nextLabel === 'Finish workout' ? 'log_finish_workout' : undefined}
            onPress={() => onNext(page)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.done, cta.box, { minHeight: layout.box, borderRadius: radius.pill, paddingHorizontal: space[4] }, footerSlot, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[logText('button'), styles.onPrimary, bigLabel()]} numberOfLines={largeText ? 2 : 1}>
              {nextLabel}
            </Text>
          </Pressable>
          </View>
        </View>
      ) : null}
    </View>
    </RowSwipeContext.Provider>
  );
}

/**
 * A page's scroll view. With the keypad up it makes room under the content for it (contentInset) and lets the field
 * nav scroll a focused row clear of the ‹ › bar, once (FieldNav.reveal). It doesn't use
 * automaticallyAdjustKeyboardInsets: that scrolled the box above the keypad first and the bar's scroll came after (two
 * jumps, and taps landing on the row that slid under the finger).
 */
function PageScroll({
  page,
  children,
  style,
  restoreAfterKeyboard = false,
  ...props
}: {
  page: number;
  children: ReactNode;
  /** Logger v2: once the keypad closes, go back to where the page was before it came up (offsetAfterKeyboard). */
  restoreAfterKeyboard?: boolean;
} & Pick<ScrollViewProps, 'testID' | 'style' | 'contentContainerStyle'>) {
  const nav = useContext(FieldNavContext);
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const frame = useRef<ComponentRef<typeof View>>(null);
  const offset = useRef(0);
  const sizes = useRef({ content: 0, view: 0 });
  const keyboardTop = useSyncExternalStore(nav?.subscribeKeyboard ?? noSubscribe, () => nav?.keyboard() ?? null);
  const [bottom, setBottom] = useState<number | null>(null);
  const inset = keyboardTop !== null && bottom !== null ? Math.max(0, bottom - keyboardTop) : 0;
  // Where the page ends on screen. Measured on layout, and again whenever the keypad comes up or the window changes:
  // the page can move without changing size (the coach's bar above it, the bottom button below), and a stale bottom
  // left the last row under the keypad (build 9 review).
  const measure = useCallback(() => frame.current?.measureInWindow((_x, y, _w, h) => setBottom(y + h)), []);
  const { height: windowHeight } = useWindowDimensions();
  useEffect(() => {
    if (keyboardTop !== null) measure();
  }, [keyboardTop, measure]);
  useEffect(() => {
    measure();
  }, [windowHeight, measure]);
  useEffect(
    () =>
      nav?.registerScroller(page, {
        scrollBy: (dy) => ref.current?.scrollTo({ y: Math.max(0, offset.current + dy), animated: true }),
        top: (done) => frame.current?.measureInWindow((_x, y) => done(y)),
      }),
    [nav, page],
  );
  // Logger v2: where the page was when the keypad came up.
  const beforeKeyboard = useRef<number | null>(null);
  useEffect(() => {
    if (restoreAfterKeyboard && keyboardTop !== null && beforeKeyboard.current === null) beforeKeyboard.current = offset.current;
  }, [keyboardTop, restoreAfterKeyboard]);
  // The keypad went: glide back if the page was scrolled into the room it had made (no jump, no blank band).
  useEffect(() => {
    if (keyboardTop !== null) return;
    const max = Math.max(0, sizes.current.content - sizes.current.view);
    if (restoreAfterKeyboard) {
      const to = offsetAfterKeyboard(beforeKeyboard.current, offset.current, max);
      beforeKeyboard.current = null;
      if (to !== null) ref.current?.scrollTo({ y: to, animated: true });
      return;
    }
    if (offset.current > max) ref.current?.scrollTo({ y: max, animated: true });
  }, [keyboardTop]);
  return (
    <View
      ref={frame}
      style={style}
      onLayout={(e) => {
        sizes.current.view = e.nativeEvent.layout.height;
        measure();
      }}
    >
      <ScrollView
        ref={ref}
        {...props}
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInset={{ bottom: inset }}
        scrollIndicatorInsets={{ bottom: inset }}
        scrollEventThrottle={32}
        onContentSizeChange={(_w, h) => {
          sizes.current.content = h;
        }}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
        }}
      >
        {children}
        {/* contentInset is iOS-only: on Android the room for the keypad is a spacer, so a row near the end can still
            scroll above it (the Android emulator check, 1 Dec 2026). */}
        {Platform.OS === 'android' && inset > 0 ? <View style={{ height: inset }} /> : null}
      </ScrollView>
    </View>
  );
}

const noSubscribe = () => () => undefined;

/** "12 min in", updated every half minute. */
function useElapsed(startedAt: string): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return elapsedLabel(startedAt, now);
}

/** Past a section's first or last page: the section a swipe goes on to. Landing here opens it. */
function EdgePage({ width, dir, title }: { width: number; dir: -1 | 1; title: string }) {
  const { logText: text, space } = useTheme();
  return (
    <View testID={dir < 0 ? 'edge-prev' : 'edge-next'} style={[styles.edge, { width, padding: space[4], gap: space[2] }]}>
      <Text style={[text('caption'), styles.centre]}>{dir < 0 ? '‹ Previous section' : 'Next section ›'}</Text>
      <Text style={[text('screenTitle'), styles.sansTitle, styles.centre]}>{title}</Text>
    </View>
  );
}

/** The header's title may grow this much with the phone's text size (1.6 at the app's size: same largest size). */
const HEADER_MAX_SCALE = logMaxFontScale(1.6);
/** "12 min in" sits in a narrow corner: it grows a little, then shrinks to fit (never split mid-word). */
const ELAPSED_MAX_SCALE = 1.2;

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  onInk: { color: white },
  muted: { color: palette.text2 },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.bg },
  closeButton: {
    width: tapTarget.min,
    height: tapTarget.min,
    borderRadius: tapTarget.min / 2,
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { flex: 1, alignItems: 'center', minHeight: tapTarget.min, justifyContent: 'center' },
  elapsed: { width: 56, textAlign: 'right', color: palette.text2 },
  centre: { textAlign: 'center' },
  endRow: { flexDirection: 'row', alignItems: 'center' },
  endArt: { width: 64, height: 64 },
  flexText: { flex: 1 },
  sansTitle: { fontFamily: fontFamilyFor('sans', 800), fontSize: 24, letterSpacing: -0.3 },
  edge: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pageContent: { alignItems: 'center' },
  // The page's column; its maxWidth comes from the layout (480 on a phone, wider on iPad).
  column: { width: '100%' },
  footer: { alignItems: 'center', backgroundColor: palette.bg },
  done: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.primary,
  },
  onPrimary: { color: palette.onPrimary },
  syncPill: { position: 'absolute', top: 60, left: 0, right: 0, alignItems: 'center' },
  toast: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
