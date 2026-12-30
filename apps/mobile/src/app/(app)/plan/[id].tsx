import { useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { Fragment, useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { borderWidth, tapTarget } from '@caltracker/design-tokens';
import {
  anyTimeEyebrow,
  anyTimeStatus,
  exerciseBadges,
  canStartSessionOn,
  localToday,
  sectionRuns,
  type WorkoutBlockDoc,
  type WorkoutExerciseDoc,
  type UnitsLike,
} from '@caltracker/shared';
import { ExerciseDot } from '@/components/ui/exercise-dot';
import { ExerciseInfoSheet } from '@/components/log/exercise-info-sheet';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import { Button, Card, ErrorText, OfflineTitle, Screen } from '@/components/ui';
import { Pill, SectionLabel } from '@/components/ui/kit-parts';
import { HistorySheet } from '@/components/plan/history-sheet';
import { HistoryIcon } from '@/components/ui/icons';
import { buildPreviewHistory } from '@/lib/preview-history';
import { fetchPreviewSessions } from '@/lib/preview-history-api';
import { deviceTimeZone } from '@/lib/awards';
import { plannedFromLog } from '@/lib/past-preview';
import { isOfflineError } from '@/lib/network-failure';
import { useSavedCopyStatus } from '@/lib/use-saved-copy-status';
import { BackButton } from '@/components/ui/nav-buttons';
import { addedLogId, addedPreviewAction } from '@/lib/added-workouts-logic';
import { readAddedSources } from '@/lib/added-workouts-api';
import { useAddedWorkouts } from '@/lib/use-added-workouts';
import { extrasForDays, type ExtraLog } from '@/lib/extra-logs';
import { within, workoutStatuses } from '@/lib/active-log-logic';
import { anyTimeMeta, copyLinks, previewCopy, sessionsWithLocal, sharedStart } from '@/lib/any-time-logic';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import {
  fetchAnyTimeSessions,
  fetchExtraLogs,
  fetchLastResults,
  fetchLog,
  fetchLogsForDays,
  readCachedDetail,
  readCachedTodayLogs,
  type LastResults,
  type LogForDay,
} from '@/lib/log-api';
import { logsOfWorkout } from '@/lib/plan-cache';
import { useActiveLog } from '@/lib/use-active-log';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useExerciseDetails } from '@/lib/use-exercise-details';
import { DETAIL_WAIT_MS, startFailed, useStartWorkout } from '@/lib/use-start-workout';
import { useUnitPrefs } from '@/lib/use-units';
import { useWorkoutSwap } from '@/lib/use-workout-swap';
import { fetchUsableExercises } from '@/lib/workout-swap-api';
import { useSwapWithoutStart } from '@/lib/swap-without-start-flag';
import { plannedPreviewAction, swapPreviewAction, swapSourceKey } from '@/lib/workout-swap-logic';
import { formatDayLabel } from '@/lib/workouts';
import { fetchPlannedWorkout, readCachedPlan } from '@/lib/workouts-api';
import {
  coachFirstName,
  compactPlanExtras,
  exerciseRest,
  lastTimeLine,
  planLineParts,
  weightUnitNote,
  planLineSpoken,
  planRowLabel,
  planTotals,
  previewMetaLine,
  lastTimeText,
  previewGroup,
  supersetPlanInfo,
  usualRest,
  type PlannedWorkout,
} from '@/lib/workouts-plan';
import { PlanLine } from '@/components/plan/plan-line';
import { SUMMARY_MAX_SCALE } from '@/lib/large-text';
import { palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import { Divider } from '@/components/ui/divider';

const LOAD_FAILED = 'Couldn’t load this workout. Check your connection and try again.';

type Loaded =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'failed' }
  /**
   * `saved`: the copy saved on the phone, drawn while the server's is on its way ("Updating…"; build 18). `offline`: the
   * saved copy because the server could not be reached (the Offline pill).
   */
  | { kind: 'ok'; workout: PlannedWorkout; saved?: boolean; offline?: boolean };

/** The copy the Workouts tab or Today saved on the phone, or null. */
async function savedWorkout(id: string): Promise<PlannedWorkout | null> {
  const plan = await readCachedPlan();
  const hit = plan ? [...plan.week, ...plan.comingUp].find((w) => w.doc.id === id) : undefined;
  if (hit) return hit;
  // A shared Any time workout (no day): its saved plan, so Preview and Start work without signal.
  const shared = plan?.anyTime?.items.find((e) => e.doc.id === id);
  if (shared) return { doc: shared.doc, scheduledOn: '', programName: null, programDay: null, anyTime: true };
  const today = await readCachedDetail(localToday(), id);
  return today ? { doc: today.doc, scheduledOn: today.scheduledOn, programName: null, programDay: null } : null;
}

/**
 * The server's copy (`fromServer`), else the one the Workouts tab or Today saved on the phone (`offline` when there
 * was no signal).
 */
async function loadWorkout(id: string): Promise<{ workout: PlannedWorkout; offline: boolean; fromServer: boolean } | null> {
  try {
    const w = await fetchPlannedWorkout(id);
    return w ? { workout: w, offline: false, fromServer: true } : null;
  } catch (e) {
    const saved = await savedWorkout(id);
    if (saved) return { workout: saved, offline: isOfflineError(e), fromServer: false };
    throw e;
  }
}

const exerciseIdsOf = (w: PlannedWorkout) => w.doc.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId));

/**
 * The workout's logs as last saved (the Workouts tab's week, else Today's), so without signal a finished or
 * coach-logged workout still reads Done or in progress and Start is not offered twice.
 */
async function savedLogs(workoutId: string): Promise<LogForDay[]> {
  const fromPlan = logsOfWorkout(await readCachedPlan(), workoutId);
  if (fromPlan.length > 0) return fromPlan;
  return (await readCachedTodayLogs(localToday())).filter((l) => l.workoutId === workoutId);
}

/**
 * Tap a workout on the Workouts tab (or Preview on Today): what it holds (every set, warm-ups and drops tagged), what
 * to bring, the coach's note, last time per exercise, and Start pinned at the bottom (approved Preview board).
 */
export default function PlanPreview() {
  // `swapFor`: opened from today's card showing this workout chosen instead of that planned one (swapped, not started):
  // Start then logs it as that swap, whatever this workout's own day or state, while it is still the one chosen and
  // nothing was started for that planned workout (swapPreviewAction); else Continue / View summary, or a plain preview.
  // `source=past`: `id` is a finished log (the swap's chosen workout), previewed from its own plan.
  // `added`: opened from a workout the client added to a rest day (its id; `id` is what it points at): shown on that day,
  // and Start, on that day only, logs it as the client's own (addedPreviewAction).
  // `copy`: opened from an Any time row on a day that has its planned copy still to do (`id` is the shared workout):
  // the copy's exercises are shown and started, so the day is ticked off.
  const { id, swapFor: swapForParam, source, copy: copyParam, added: addedParam } = useLocalSearchParams<{ id: string; swapFor?: string; source?: string; copy?: string; added?: string }>();
  const fromPast = source === 'past';
  // Swap without starting it is internal accounts only (swap-without-start-flag.ts); off, this is the plain preview.
  const withoutStart = useSwapWithoutStart();
  const swapFor = withoutStart ? swapForParam : undefined;
  const { text, space } = useTheme();
  const maxLines = useMaxLines();
  const units = useUnitPrefs() ?? 'lb';
  const coach = useCoachProfile();
  const { log: active, finished, finishedRead, finishedLog, listPending } = useActiveLog();
  const { starting, openLog, openSummary, startPlanned, startAnyTime, startCoachPlan, startSwapped, startAdded, resumeLog } = useStartWorkout();
  // Opened as itself, its own swap log is read too: a workout already done as a swap offers no Start (#68).
  const swapIds = useMemo(() => (addedParam ? [] : swapFor ? [swapFor] : [copyParam, id].filter((x): x is string => !!x)), [swapFor, id, copyParam, addedParam]);
  const swapState = useWorkoutSwap(swapIds, 0, withoutStart);
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [logs, setLogs] = useState<LogForDay[]>([]);
  // Null until read, or when history can't be read (then no "Last time" lines at all).
  const [last, setLast] = useState<LastResults | null>(null);
  const [infoFor, setInfoFor] = useState<WorkoutExerciseDoc | null>(null);
  // History sheet: read when it is first opened; null until then, or when it can't be read (shown as no history).
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sessions, setSessions] = useState<Awaited<ReturnType<typeof fetchPreviewSessions>> | null>(null);
  // The sessions of the shared workout (when this is one): the server's, else the saved ones.
  const [anySessions, setAnySessions] = useState<Awaited<ReturnType<typeof fetchAnyTimeSessions>>>([]);
  // Planned copies saved on the phone, so a session started from one and not uploaded yet still counts for its item.
  const [savedPlanned, setSavedPlanned] = useState<PlannedWorkout[]>([]);
  const [openedOn] = useState(localToday);
  // Start on a shared workout is on its way (its plan may be read first).
  const [preparing, setPreparing] = useState(false);
  const statuses = workoutStatuses(logs, active, finished, listPending);
  // The added workout (`added`), its day, and the session started from it.
  const [addedLogs, setAddedLogs] = useState<ExtraLog[]>([]);
  const now = localToday();
  const addedExtras = useMemo(
    () => (addedParam ? extrasForDays(addedLogs, { log: active, pending: listPending, finishedLog }, openedOn, now) : []),
    [addedParam, addedLogs, active, listPending, finishedLog, openedOn, now],
  );
  const addedLogIds = useMemo(() => new Set(addedExtras.map((x) => x.id)), [addedExtras]);
  const addedState = useAddedWorkouts({ today: now, logIds: addedLogIds, on: !!addedParam });
  const addedRow = addedParam ? (addedState.rows.find((a) => a.id === addedParam) ?? null) : null;
  const addedLog = addedRow ? addedLogId(addedRow, { log: active, pending: listPending, finishedLog }, addedState.started) : null;
  const addedAction = addedParam
    ? addedPreviewAction({
        row: addedRow,
        visible: addedRow !== null && addedState.visible.some((a) => a.id === addedRow.id),
        log: addedExtras.find((x) => x.id === addedLog) ?? null,
        today: now,
      })
    : null;
  useFocusEffect(
    useCallback(() => {
      if (!addedParam) return;
      let live = true;
      void fetchExtraLogs(openedOn, localToday()).then((x) => live && setAddedLogs(x), () => undefined);
      return () => {
        live = false;
      };
    }, [addedParam, openedOn]),
  );
  const listSessions = sessionsWithLocal(anySessions, { log: active, pending: listPending, finishedLog }, (w) => (w === copyParam ? (id ?? null) : copyLinks(savedPlanned)(w)));
  // The planned copy, only while it is still to do: Back from its summary shows (and starts) the shared workout itself.
  const copy = previewCopy({
    copyId: copyParam ?? null,
    sessions: listSessions,
    done: copyParam ? statuses[copyParam]?.kind === 'done' : false,
    swapped: !!copyParam && (copyParam in swapState.swaps || copyParam in swapState.planned),
    openedOn,
    today: localToday(),
  });
  // A copy is on screen already (coming back to the screen): the saved one is not needed again.
  const shown = useRef(false);

  const load = useCallback(async () => {
    // Last time only decorates the screen; the logs fall back to the saved copy so Start isn't offered twice.
    // The workout as the server has it in this load (null: missing, or the saved copy stood in).
    let confirm: (w: PlannedWorkout | null) => void = () => undefined;
    const server = new Promise<PlannedWorkout | null>((resolve) => (confirm = resolve));
    const decorate = (w: PlannedWorkout) => {
      void fetchLastResults(exerciseIdsOf(w)).then(setLast, () => setLast(null));
      // A shared workout has no day: its sessions are read by their link (below), not by a day.
      if (w.scheduledOn) {
        // These logs may end the workout's Done ✓ note, but only once the server has confirmed its day (the copy
        // saved on the phone may carry an old one); the saved logs standing in never do.
        void finishedRead
          .previewLogs({ workoutId: w.doc.id, day: w.scheduledOn, fetchLogs: (day) => fetchLogsForDays(day, day), server })
          .catch(() => savedLogs(w.doc.id))
          .then(setLogs, () => undefined);
      }
    };
    // Build 18 ("stale-while-revalidate"): the copy saved on the phone shows at once and its last-time lines and logs
    // are read meanwhile; the server's copy replaces it (and is decorated again only if its exercises or day differ).
    const sameAs = (a: PlannedWorkout, b: PlannedWorkout) =>
      a.scheduledOn === b.scheduledOn && exerciseIdsOf(a).join() === exerciseIdsOf(b).join();
    if (fromPast) {
      try {
        const log = await fetchLog(id ?? '').catch(async (e: unknown) => {
          // An added workout's saved copy opens without signal, as its card does.
          const copied = addedParam ? (await readAddedSources())[swapSourceKey({ sourceKind: 'past', sourceId: id ?? '' })] : null;
          if (copied?.kind === 'past') return copied.log;
          throw e;
        });
        if (!log) return setLoaded({ kind: 'missing' });
        // Only what Start will copy: exercises that can't be logged any more are left out. Without signal, the added
        // workout's saved check stands in, else every exercise counts as usable (Start checks again).
        const usable = await fetchUsableExercises(log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))).catch(async () => {
          const copied = addedParam ? (await readAddedSources())[swapSourceKey({ sourceKind: 'past', sourceId: id ?? '' })] : null;
          return copied?.kind === 'past' ? copied.usable : undefined;
        });
        const w = plannedFromLog(log, deviceTimeZone(), usable);
        shown.current = true;
        setLoaded({ kind: 'ok', workout: w });
        void fetchLastResults(exerciseIdsOf(w)).then(setLast, () => setLast(null));
      } catch {
        setLoaded({ kind: 'failed' });
      }
      return;
    }
    let answered = false;
    let early: PlannedWorkout | null = null;
    // With a copy named, its exercises are shown; if it is gone, the shared workout itself.
    const wanted = copy ? [copy, id ?? ''] : [id ?? ''];
    const savedOf = async () => {
      for (const w of wanted) {
        const hit = await savedWorkout(w);
        if (hit) return hit;
      }
      const copied = addedParam ? (await readAddedSources())[swapSourceKey({ sourceKind: 'coach', sourceId: id ?? '' })] : null;
      return copied?.kind === 'coach' ? { doc: copied.doc, scheduledOn: '', programName: null, programDay: null } : null;
    };
    const savedRead = savedOf()
      .catch(() => null)
      .then((saved) => {
        if (!saved || answered || shown.current) return;
        shown.current = true;
        early = saved;
        setLoaded((l) => (l.kind === 'loading' ? { kind: 'ok', workout: saved, saved: true } : l));
        decorate(saved);
      });
    try {
      let got = await loadWorkout(wanted[0] ?? '');
      if (!got && wanted[1] !== undefined) got = await loadWorkout(wanted[1]);
      answered = true;
      confirm(got?.fromServer ? got.workout : null);
      if (!got) {
        setLoaded({ kind: 'missing' });
        return;
      }
      const w = got.workout;
      shown.current = true;
      setLoaded({ kind: 'ok', workout: w, offline: got.offline });
      const shownEarly: PlannedWorkout | null = early;
      if (!shownEarly || !sameAs(shownEarly, w)) decorate(w);
    } catch {
      answered = true;
      confirm(null);
      await savedRead;
      setLoaded((l) => (l.kind === 'ok' ? { ...l, saved: false } : { kind: 'failed' }));
    }
  }, [id, fromPast, copy, addedParam]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // An added workout shows on its own day, with no program week: it is not that day of the plan.
  const workout = useMemo<PlannedWorkout | null>(() => {
    if (loaded.kind !== 'ok') return null;
    if (!addedParam) return loaded.workout;
    return { ...loaded.workout, scheduledOn: addedRow?.day ?? '', programName: null, programDay: null, anyTime: false };
  }, [loaded, addedParam, addedRow?.day]);
  // "Updating…" / Offline beside the name, with the 15 s cap (useSavedCopyStatus).
  const savedStatus = useSavedCopyStatus({
    fromSaved: loaded.kind === 'ok' && !!loaded.saved,
    loading: loaded.kind === 'ok' && !!loaded.saved,
    offline: loaded.kind === 'ok' && !!loaded.offline,
  });
  const exerciseIds = useMemo(
    () => workout?.doc.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)) ?? [],
    [workout],
  );
  const details = useExerciseDetails(exerciseIds);
  // A shared Any time workout (no day): the route's `id` when a copy is named, else the workout itself if it is one. What
  // is shown is then the copy (`copyId`) or the workout; Start links the session to the item either way.
  const anyTimeId = fromPast || swapFor || addedParam ? null : copyParam ? (id ?? null) : workout?.anyTime ? workout.doc.id : null;
  const copyId = copy && workout?.doc.id === copy ? copy : null;
  useFocusEffect(
    useCallback(() => {
      if (!anyTimeId) return;
      let live = true;
      void readCachedPlan().then((plan) => live && setSavedPlanned(plan ? [...plan.week, ...plan.comingUp] : []), () => undefined);
      fetchAnyTimeSessions([anyTimeId])
        .catch(async () => (await readCachedPlan())?.anyTime?.sessions.filter((x) => x.anyTimeWorkoutId === anyTimeId) ?? [])
        .then((x) => live && setAnySessions(x), () => undefined);
      return () => {
        live = false;
      };
    }, [anyTimeId]),
  );
  const anyStatus = anyTimeId ? anyTimeStatus(anyTimeId, listSessions) : null;
  const status = workout ? (statuses[workout.doc.id] ?? null) : null;
  const swapAction =
    workout && swapFor
      ? swapPreviewAction({
          ownStatus: statuses[swapFor] ?? null,
          swapLog: swapState.swaps[swapFor] ?? null,
          planned: swapState.planned[swapFor] ?? null,
          sourceId: workout.doc.id,
        })
      : null;

  const own =
    workout && !swapFor && !anyTimeId && !addedParam
      ? plannedPreviewAction({
          status,
          swapLog: swapState.swaps[workout.doc.id] ?? null,
          canStart: canStartSessionOn(workout.scheduledOn, localToday()),
          swapLogsRead: swapState.swapLogsRead,
        })
      : null;

  /** Start on a shared workout. Left open past midnight, the copy's day is over: the shared workout itself is started. */
  const startShared = async (itemId: string, doc: PlannedWorkout['doc']) => {
    if (preparing) return;
    setPreparing(true);
    try {
      const from = await sharedStart({
        itemId,
        shown: doc,
        copyId,
        openedOn,
        today: localToday(),
        readItem: async () => ((await within(loadWorkout(itemId), DETAIL_WAIT_MS))?.workout ?? (await savedWorkout(itemId)))?.doc ?? null,
      });
      if (from) await startAnyTime(itemId, from.plan, from.copyId);
      else startFailed(new Error('shared workout not read'));
    } finally {
      setPreparing(false);
    }
  };

  const footer = workout ? (
    addedAction ? (
      addedAction.kind === 'summary' ? (
        <Button title="View summary" maxFontScale={SUMMARY_MAX_SCALE} testID="plan-view-log" onPress={() => openSummary(addedAction.logId)} />
      ) : addedAction.kind === 'continue' ? (
        <Button title="Continue" testID="plan-start" ph-label="log_start_workout" onPress={() => void resumeLog(addedAction.logId)} />
      ) : addedAction.kind === 'start' && addedRow ? (
        <Button
          title="Start workout"
          testID="plan-start"
          ph-label="log_start_workout"
          onPress={() => void startAdded(addedRow, addedState.sourceOf(addedRow))}
          busy={starting === `added:${addedRow.id}`}
        />
      ) : addedAction.kind === 'later' ? (
        <Text style={[text('body'), styles.centre]}>{`You can start this on ${formatDayLabel(addedAction.day)}.`}</Text>
      ) : null
    ) : swapAction?.kind === 'start' && swapFor ? (
      <Button
        title="Start workout"
        testID="plan-start"
        ph-label="log_start_workout"
        onPress={() =>
          void (fromPast
            ? startSwapped(swapFor, { workoutId: swapFor, sourceKind: 'past', sourceId: workout.doc.id, name: workout.doc.name }, null)
            : startCoachPlan(workout.doc, swapFor))
        }
        busy={starting === (fromPast ? `past:${workout.doc.id}` : `coach:${workout.doc.id}`)}
      />
    ) : swapAction?.kind === 'summary' ? (
      <Button title="View summary" maxFontScale={SUMMARY_MAX_SCALE} testID="plan-view-log" onPress={() => openSummary(swapAction.logId)} />
    ) : swapAction?.kind === 'continue' ? (
      <Button title="Continue" testID="plan-start" ph-label="log_start_workout" onPress={() => void resumeLog(swapAction.logId)} />
    ) : anyTimeId && anyStatus ? (
      // A shared workout can be done as often as the client likes: Continue while one is going, else Start (never a
      // "start on that day" note: it has no day).
      anyStatus.kind === 'in_progress' ? (
        <Button title="Continue" testID="plan-start" ph-label="log_start_workout" onPress={() => void resumeLog(anyStatus.logId)} />
      ) : (
        <Button
          title="Start workout"
          testID="plan-start"
          ph-label="log_start_workout"
          onPress={() => void startShared(anyTimeId, workout.doc)}
          // With a planned copy: only once its swaps are read, as a planned workout's own Start (#68).
          busy={(copyId !== null && !swapState.swapLogsRead) || preparing || starting === anyTimeId}
        />
      )
    ) : // Opened from a swapped card: while the swap is still being read (or is gone) there is no Start, so the chosen
    // workout is never started as itself (no swap recorded).
    swapFor || !own ? null : own.kind === 'summary' ? (
      <Button title="View summary" maxFontScale={SUMMARY_MAX_SCALE} testID="plan-view-log" onPress={() => openSummary(own.logId)} />
    ) : own.kind === 'continue' ? (
      <Button
        title="Continue"
        testID="plan-start"
        ph-label="log_start_workout"
        onPress={() => void (status?.kind === 'in_progress' ? openLog(own.logId) : resumeLog(own.logId))}
      />
    ) : own.kind === 'start' || own.kind === 'checking' ? (
      // 'checking': its swap logs aren't read yet (or offline), so Start stays disabled (#68).
      <Button
        title="Start workout"
        testID="plan-start"
        ph-label="log_start_workout"
        onPress={() => void startPlanned(workout.doc)}
        busy={own.kind === 'checking' || starting === workout.doc.id}
      />
    ) : (
      <Text style={[text('body'), styles.centre]}>{`You can start this on ${formatDayLabel(workout.scheduledOn)}.`}</Text>
    )
  ) : null;

  return (
    <Screen footer={footer}>
      <View style={styles.topRow}>
        <BackButton testID="back" accessibilityLabel="Back to Workouts" fallback="/workouts" />
        {workout ? (
          <Pill
            testID="plan-history"
            variant="action"
            label="History"
            icon={<HistoryIcon size={16} />}
            accessibilityHint="Opens your last sessions of this workout"
            onPress={() => {
              setHistoryOpen(true);
              if (sessions === null) void fetchPreviewSessions().then(setSessions, () => setSessions([]));
            }}
          />
        ) : null}
      </View>

      {loaded.kind === 'loading' ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}
      {loaded.kind === 'failed' ? (
        <Card>
          <ErrorText code="workout_load_failed">{LOAD_FAILED}</ErrorText>
          <Button variant="secondary" title="Try again" onPress={() => void load()} />
        </Card>
      ) : null}
      {loaded.kind === 'missing' ? (
        <Card>
          <Text style={text('sectionHeading')}>This workout isn't on your calendar any more.</Text>
        </Card>
      ) : null}

      {workout ? (
        // Compact (head coach, 9 Dec: too much scrolling): tighter gaps than the Screen's own, so about twice as many
        // exercises fit on a screen.
        <View style={{ gap: space[2] }}>
          <Card variant="hero" testID="plan-hero" style={{ gap: 2 }}>
            {anyTimeId ? (
              <Text testID="plan-any-time" style={[text('caption'), styles.eyebrow]}>
                {anyTimeEyebrow(anyStatus?.kind === 'not_started' ? null : (anyStatus?.lastAt ?? null), localToday(), deviceTimeZone())}
              </Text>
            ) : null}
            {/* "Updating…" only while it shows: kept in place when hidden it took a line of its own under the title. */}
            <OfflineTitle offline={savedStatus === 'offline'} updating={savedStatus === 'updating' ? true : undefined}>
              {/* flexShrink: a long name wraps inside the row instead of running off the screen; two lines at most,
                  except at large accessibility text sizes. */}
              <Text style={[text('screenTitle'), styles.title, styles.shrink]} numberOfLines={maxLines} maxFontSizeMultiplier={TITLE_MAX_SCALE} accessibilityRole="header">
                {workout.doc.name}
              </Text>
            </OfflineTitle>
            {/* The date and the totals on one line under the title. */}
            <Text testID="plan-meta" style={[text('caption'), styles.bold, styles.muted]}>
              {anyTimeId ? anyTimeMeta(workout.doc) : previewMetaLine(workout.scheduledOn, workout.programName, workout.programDay, planTotals(workout.doc))}
            </Text>
            {/* The usual rest, once: rows name only a rest that differs. */}
            {usualRest(workout.doc.blocks) ? (
              <Text testID="plan-usual-rest" style={[text('caption'), styles.muted]}>{`${usualRest(workout.doc.blocks)} between sets`}</Text>
            ) : null}
          {workout.doc.notes ? (
            <Card variant="nested" testID="plan-note" style={{ gap: 2, marginTop: space[2] }}>
              <Text style={[text('caption'), styles.ink, styles.bold]}>
                {`Note from ${coachFirstName(coach?.name) ?? 'your coach'}`}
              </Text>
              <Text style={[text('body'), styles.ink, styles.noteBody]}>{workout.doc.notes}</Text>
            </Card>
          ) : null}
          </Card>

          <SectionLabel>Planned</SectionLabel>

          {sectionRuns(workout.doc.blocks, workout.doc.sections).map((run, r) => (
            <Fragment key={run.section?.id ?? `none-${r}`}>
              {run.section ? (
                <Text testID={`plan-section-${r}`} style={[text('sectionHeading'), styles.sectionTitle]} accessibilityRole="header">
                  {run.section.name}
                </Text>
              ) : null}
              {run.blockIndexes.map((i) => {
                const block = workout.doc.blocks[i];
                return block ? (
                  <BlockRows
                    key={block.id}
                    block={block}
                    usualRest={usualRest(workout.doc.blocks)}
                    units={units}
                    last={last}
                    details={details}
                    onInfo={setInfoFor}
                  />
                ) : null;
              })}
            </Fragment>
          ))}
        </View>
      ) : null}

      <HistorySheet
        visible={historyOpen}
        history={
          sessions && workout
            ? buildPreviewHistory(
                sessions,
                workout.doc.blocks.flatMap((b) => b.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.exerciseName }))),
                units,
                deviceTimeZone(),
              )
            : null
        }
        onClose={() => setHistoryOpen(false)}
      />
      <ExerciseInfoSheet
        name={infoFor?.exerciseName ?? null}
        detail={infoFor ? details[infoFor.exerciseId] : undefined}
        onClose={() => setInfoFor(null)}
      />
    </Screen>
  );
}

/**
 * A block: a straight exercise as a row; a superset as one grey block (number dots on the photos, rounds and the rest);
 * a pick-one group as one dashed block with OR between its options.
 */
function BlockRows({
  block,
  usualRest: usual = null,
  units,
  last,
  details,
  onInfo,
}: {
  block: WorkoutBlockDoc;
  /** The workout's usual rest (usualRest): a row shows its own rest only when it differs. */
  usualRest?: string | null;
  units: UnitsLike;
  last: LastResults | null;
  details: Record<string, ExerciseDetail>;
  onInfo: (e: WorkoutExerciseDoc) => void;
}) {
  const { text, space, radius, lift } = useTheme();
  const group = previewGroup(block);
  if (group.kind === 'straight') {
    const e = block.exercises[0];
    return e ? <ExerciseRow exercise={e} usualRest={usual} units={units} last={last} detail={details[e.exerciseId]} onInfo={() => onInfo(e)} /> : null;
  }
  if (group.kind === 'superset' || group.kind === 'amrap') {
    // An AMRAP: its time as the heading, the reps of one round in each row; no rest and no last time.
    const info = group.heading !== null ? { heading: group.heading, rest: null } : supersetPlanInfo(block.exercises);
    return (
      <View
        testID={`plan-${group.kind}-${block.id}`}
        style={[styles.superset, { borderRadius: radius.button, paddingHorizontal: space[3], paddingTop: space[2], paddingBottom: 2 }, lift('card')]}
      >
        {/* Wraps: at large text the rest goes under the heading instead of squeezing it. */}
        <View style={[styles.rowTop, styles.wrap, { columnGap: space[2] }]}>
          <Text style={[text('caption'), styles.overline, styles.grow]}>{info.heading}</Text>
          {info.rest ? <Text style={[text('caption'), styles.muted, styles.bold]}>{info.rest}</Text> : null}
        </View>
        {block.exercises.map((e, i) => (
          <ExerciseRow
            key={e.id}
            exercise={e}
            dotIndex={i}
            units={units}
            last={group.kind === 'amrap' ? null : last}
            amrap={group.kind === 'amrap'}
            detail={details[e.exerciseId]}
            onInfo={() => onInfo(e)}
            grouped
            divider={i > 0}
          />
        ))}
      </View>
    );
  }
  return (
    <View testID={`plan-pick-one-${block.id}`} style={[styles.pickOne, { borderRadius: radius.button, paddingHorizontal: space[3], paddingTop: space[2], paddingBottom: 2 }]}>
      <Text style={[text('caption'), styles.overline]}>Pick one · you’ll choose when you get there</Text>
      {block.exercises.map((e, i) => (
        <Fragment key={e.id}>
          {i > 0 ? (
            <View style={[styles.rowTop, styles.orRow, { gap: space[2.5], marginVertical: 2 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={styles.orLine} />
              <Text style={[text('caption'), styles.bold, styles.muted]}>OR</Text>
              <View style={styles.orLine} />
            </View>
          ) : null}
          <ExerciseRow exercise={e} units={units} last={last} detail={details[e.exerciseId]} onInfo={() => onInfo(e)} grouped />
        </Fragment>
      ))}
    </View>
  );
}

function ExerciseRow({
  exercise,
  usualRest: usual = null,
  dotIndex = null,
  units,
  last,
  detail,
  onInfo,
  grouped = false,
  divider = false,
  amrap = false,
}: {
  exercise: WorkoutExerciseDoc;
  /** The workout's usual rest: the row's own rest shows only when it differs. */
  usualRest?: string | null;
  /** In a superset: its place, drawn as its number on its colour on the photo's corner (no A1 / B1 any more). */
  dotIndex?: number | null;
  units: UnitsLike;
  last: LastResults | null;
  detail: ExerciseDetail | undefined;
  onInfo: () => void;
  /** Inside a superset or pick-one block: no frame of its own. */
  grouped?: boolean;
  divider?: boolean;
  /** In an AMRAP block: the reps alone, no weight words. */
  amrap?: boolean;
}) {
  const { text, space, radius } = useTheme();
  const parts = planLineParts(exercise, units, { amrap });
  const unitNote = amrap ? null : weightUnitNote(exercise);
  const lastLine = lastTimeLine(exercise, last, units);
  const own = grouped ? null : exerciseRest(exercise);
  const rest = own !== usual ? own : null;
  const sub = [lastLine, rest].filter(Boolean).join(' · ');
  const badges = exerciseBadges(exercise);
  const lastShort = lastTimeText(lastLine, last !== null);
  const maxLines = useMaxLines();
  return (
    <Pressable
      testID={`plan-exercise-${exercise.id}`}
      onPress={onInfo}
      accessibilityRole="button"
      accessibilityLabel={planRowLabel({
        tag: dotIndex === null ? null : `Exercise ${dotIndex + 1}`,
        name: unitNote ? `${exercise.exerciseName}, weights are each` : exercise.exerciseName,
        badges: badges.badges,
        spokenLine: planLineSpoken(parts),
        help: badges.help,
        sub: sub || null,
      })}
      accessibilityHint="Opens how to do it and the demo"
      style={({ pressed }) => [
        styles.rowCentre,
        grouped ? undefined : [styles.exercise, { borderRadius: radius.input, paddingHorizontal: space[2.5] }],
        { paddingVertical: ROW_PAD, gap: space[3] },
        pressed && styles.pressed,
      ]}
    >
      {divider ? <Divider edge="top" thickness={StyleSheet.hairlineWidth} /> : null}
      {/* Every row has the photo; a superset's number dot sits on its corner. It is outside the thumb because the
          thumb clips what overflows it. */}
      <View style={styles.thumbWrap}>
        <ExerciseThumb name={exercise.exerciseName} detail={detail} testID={`plan-thumb-${exercise.id}`} size={PLAN_THUMB} rounded={10} />
        {dotIndex !== null ? (
          <View style={styles.tag} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <ExerciseDot testID={`plan-tag-${exercise.id}`} index={dotIndex} sized={PLAN_DOT} />
          </View>
        ) : null}
      </View>
      <View style={styles.flex}>
        <Text style={[text('body'), styles.name]} numberOfLines={maxLines}>
          {exercise.exerciseName}
          {/* A dumbbell's "each", said once: every set below keeps its "lb". Non-breaking, so it never wraps alone. */}
          {unitNote ? <Text style={[text('caption'), styles.muted]} testID={`plan-unit-${exercise.id}`}>{`\u00A0·\u00A0${unitNote}`}</Text> : null}
        </Text>
        {/* One secondary line: the plan with "each side" / tempo / own rest after it (no chips), and Last time on the
            right, muted. Wraps under it only when the line is too long. */}
        <View style={styles.detailRow}>
          <PlanLine
            parts={parts}
            extras={compactPlanExtras(badges.badges, rest)}
            style={[text('caption'), styles.ink, styles.shrink]}
            testID={`plan-line-${exercise.id}`}
          />
          {lastShort ? (
            <Text testID={`plan-last-${exercise.id}`} style={[text('caption'), styles.muted, styles.last]} numberOfLines={1}>
              {lastShort}
            </Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

/** Two lines for titles and names, or no cap at large accessibility text sizes (where two lines cut words off). */
function useMaxLines(): number | undefined {
  return useWindowDimensions().fontScale > 1.35 ? undefined : 2;
}

/** The superset number on the photo's corner: small, so it marks the photo without covering it (head coach, 8 Dec). */
const PLAN_DOT = { dot: 20, numeral: 11 };
/** The compact row's photo (head coach, 9 Dec: 36–40 pt) and its padding: 38 + 2 × 6 keeps a 50 pt tap target. */
const PLAN_THUMB = 38;
const ROW_PAD = 6;

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start' },
  rowCentre: { flexDirection: 'row', alignItems: 'center' },
  detailRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  name: { fontFamily: fontFamilyFor('sans', 700), color: palette.ink },
  last: { marginLeft: 'auto', flexShrink: 1 },
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  wrap: { flexWrap: 'wrap' },
  pressed: { opacity: pressedOpacity },
  back: {
    width: tapTarget.min,
    height: tapTarget.min,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
  },
  title: { fontSize: 25, lineHeight: 30 },
  shrink: { flexShrink: 1 },
  sectionTitle: { fontSize: 16, lineHeight: 20, marginTop: 6 },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  ink: { color: palette.ink },
  muted: { color: palette.text2 },
  centre: { textAlign: 'center' },
  // The coach's note is in the app's own font, never the handwriting one.
  note: { backgroundColor: palette.infoBg },
  noteLabel: { color: palette.magentaDeep, fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 0.6 },
  noteBody: { fontSize: 16, lineHeight: 22 },
  eyebrow: { color: palette.text2, fontFamily: fontFamilyFor('sans', 800), letterSpacing: 1.1 },
  overline: { color: palette.ink, fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 0.6 },
  exercise: { borderWidth: borderWidth.card, borderColor: palette.border },
  // The standard card (head coach review, 8 Dec: the grey group nearly vanished on cream in Light).
  superset: { backgroundColor: palette.card, borderWidth: borderWidth.card, borderColor: palette.border },
  pickOne: { borderWidth: borderWidth.secondaryButton, borderStyle: 'dashed', borderColor: palette.borderStrong },
  orRow: { alignItems: 'center' },
  orLine: { flex: 1, height: 1, backgroundColor: palette.border },
  thumbWrap: { position: 'relative' },
  // The number dot off the photo's corner (clear of the dumbbell icon), ringed in the card colour so it stands off it.
  tag: { position: 'absolute', top: -7, left: -7, borderRadius: 999, borderWidth: 1.5, borderColor: palette.card },
});
