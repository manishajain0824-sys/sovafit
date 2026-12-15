import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { addDays, canStartSessionOn, formatLogDuration, localToday, startOfWeek, type IsoDate, type WorkoutDoc } from '@caltracker/shared';
import { SwapSheet } from '@/components/log/swap-sheet';
import { ResumeBanner } from '@/components/log/resume-banner';
import { Button, Card, ErrorText, OfflineTitle, Screen } from '@/components/ui';
import { CardPhoto, useCardPhoto } from '@/components/ui/card-photo';
import { extraPhoto, workoutPhoto, type WorkoutPhoto } from '@/lib/workout-photos';
import { workoutStatuses, type WorkoutStatus } from '@/lib/active-log-logic';
import { extraDurationS, extraLogDay, extrasForDays, type ExtraLog } from '@/lib/extra-logs';
import { fetchExtraLogs, fetchLogsForDays, type LogForDay } from '@/lib/log-api';
import { extrasForWeek, logsForWeek } from '@/lib/plan-cache';
import { placeRedoneLogs, plannedLogs } from '@/lib/swap-placement';
import { useSavedCopyStatus } from '@/lib/use-saved-copy-status';
import { useActiveLog } from '@/lib/use-active-log';
import { useExerciseDetails } from '@/lib/use-exercise-details';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { useStartWorkout } from '@/lib/use-start-workout';
import { weekdayShort } from '@/lib/workouts';
import { LOAD_FAILED, cachePlan, fetchComingUp, fetchPlannedBetween, fetchWorkoutDetail, readCachedPlan } from '@/lib/workouts-api';
import { fetchAlternateWorkout, swapWorkoutDays } from '@/lib/workout-swap-api';
import {
  dayAt,
  dayMoveOptions,
  daySwapFailure,
  daySwapMessage,
  moveOptionDate,
  dragBlock,
  dayUndoWindowMs,
  dropBlock,
  lockedWorkoutIds,
  swapDays,
  type DayBox,
  type DayDragContext,
} from '@/lib/day-swap-logic';
import {
  doneLast,
  firstSelectedDay,
  keepTailTogether,
  muscleTags,
  planMeta,
  planTotals,
  selectedHeading,
  weekStrip,
  weekTitle,
  type PlannedWorkout,
  type StripDay,
} from '@/lib/workouts-plan';
import { chipOnFill, chipOnText, elevatedFill, onPhoto, palette, photoTextShadow, pillFill, pressedOpacity, radius, tileFill, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import { ChevronIcon, HistoryIcon, SwapIcon } from '@/components/ui/icons';
import { useWorkoutSwap, type SwapPick } from '@/lib/use-workout-swap';
import { swapPickStarts, useSwapWithoutStart } from '@/lib/swap-without-start-flag';
import { UndoBar } from '@/components/today/tasks-tile';
import {
  cardSwapState,
  logUnplannedVisible,
  pickerExcludeId,
  swapButtonVisible,
  hasSwapChoice,
  swapSourceKey,
  swappedLine,
  type PlannedSwap,
  type SwapCardView,
  type SwapLog,
} from '@/lib/workout-swap-logic';
import type { ShownError } from '@/lib/error-shown';

type WeekData = {
  weekStart: IsoDate;
  week: PlannedWorkout[];
  logs: LogForDay[];
  /** The week's extra workouts (not on the plan), on the day they finished (extra-logs.ts). */
  extras: ExtraLog[];
  comingUp: PlannedWorkout[];
  /** Shown from the copy saved on the phone (no signal). */
  offline: boolean;
  /** The saved copy drawn first while the server's is on its way ("Updating…" beside the title; build 18). */
  saved?: boolean;
};

/** Everything the tab shows for one week: its plan, its logs (for ✓) and the next workouts after today. */
async function loadWeek(from: IsoDate, today: IsoDate): Promise<WeekData> {
  const to = addDays(from, 6);
  const thisWeek = from === startOfWeek(today);
  try {
    const [week, freshLogs, freshExtras, comingUp] = await Promise.all([
      fetchPlannedBetween(from, to),
      // The ✓ marks must survive a failed read: then the logs saved with the plan are used (null = not read).
      fetchLogsForDays(from, to).catch(() => null),
      fetchExtraLogs(from, to).catch(() => null),
      fetchComingUp(today),
    ]);
    const cached = freshLogs === null || freshExtras === null ? await readCachedPlan() : null;
    const logs = logsForWeek(freshLogs, cached, from);
    const extras = extrasForWeek(freshExtras, cached, from);
    if (thisWeek) void cachePlan({ weekStart: from, week, comingUp, logs, extras });
    return { weekStart: from, week, logs, extras, comingUp, offline: false };
  } catch (e) {
    const cached = await readCachedPlan();
    if (!cached || cached.weekStart !== from) throw e;
    // The saved logs keep Done ✓ and Resume, so a finished workout is never offered Start again.
    return {
      weekStart: from,
      week: cached.week,
      logs: cached.logs,
      extras: cached.extras ?? [],
      comingUp: cached.comingUp.filter((w) => w.scheduledOn > today),
      offline: true,
    };
  }
}

/** This week's copy saved on the phone, as the tab shows it before the server answers; null for another week. */
async function savedWeek(from: IsoDate, today: IsoDate): Promise<WeekData | null> {
  const cached = await readCachedPlan();
  if (!cached || cached.weekStart !== from) return null;
  return { weekStart: from, week: cached.week, logs: cached.logs, extras: cached.extras ?? [], comingUp: cached.comingUp.filter((w) => w.scheduledOn > today), offline: false, saved: true };
}

export default function Workouts() {
  const { text, space, lift } = useTheme();
  const router = useRouter();
  const { log: active, finished, finishedLog, pending } = useActiveLog();
  const { starting, inProgress, isFree, openLog, openSummary, startPlanned, startUnplanned, startPast, startCoachPlan, startSwapped, resumeLog } =
    useStartWorkout();
  const [today, setToday] = useState<IsoDate>(() => localToday());
  const [weekStart, setWeekStart] = useState<IsoDate>(() => startOfWeek(localToday()));
  // Null: the week's default day (today in this week, else its first workout day).
  const [picked, setPicked] = useState<IsoDate | null>(null);
  const [data, setData] = useState<WeekData | null>(null);
  const [error, setError] = useState<ShownError | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // The swap sheet's open state: swapping `planned`, or (planned null) "+ Log a workout not on the plan", which offers
  // the same choices but replaces nothing (no Swapped, an ordinary unplanned log).
  const [sheet, setSheet] = useState<{ planned: PlannedWorkout | null } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async (from: IsoDate) => {
    const ticket = ++latest.current;
    const now = localToday(); // The day may have changed since the screen opened.
    setToday(now);
    setLoading(true);
    // Build 18 ("stale-while-revalidate"): the week saved on the phone shows at once (first visit, or back to this
    // week), then the server's replaces it. Saved for this week only, as before.
    void savedWeek(from, now).then((saved) => {
      if (saved && ticket === latest.current) setData((d) => (d?.weekStart === from ? d : saved));
    });
    try {
      const next = await loadWeek(from, now);
      if (ticket !== latest.current) return;
      setLoading(false);
      setData(next);
      setError(null);
    } catch {
      if (ticket !== latest.current) return;
      setLoading(false);
      // The saved week stays on screen under the error, no longer "Updating…".
      setData((d) => (d?.saved ? { ...d, saved: false } : d));
      setError({ code: 'workouts_load_failed', text: LOAD_FAILED });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(weekStart);
    }, [load, weekStart]),
  );

  async function refresh() {
    setRefreshing(true);
    setRefreshKey((k) => k + 1);
    await load(weekStart);
    setRefreshing(false);
  }

  function changeWeek(by: number) {
    setPicked(null);
    setWeekStart((w) => addDays(w, by * 7));
  }

  const shown = data?.weekStart === weekStart ? data : null;
  // "Updating…" / Offline beside the title, with the 15 s cap (useSavedCopyStatus).
  const savedStatus = useSavedCopyStatus({ fromSaved: !!shown?.saved, loading, offline: !!shown?.offline });
  const week = useMemo(() => shown?.week ?? [], [shown]);
  const ownStatuses = useMemo(() => workoutStatuses(shown?.logs ?? [], active, finished, pending), [shown, active, finished, pending]);
  const weekIds = useMemo(() => week.map((w) => w.doc.id), [week]);
  // Swap without starting it: internal accounts only (swap-without-start-flag.ts); off, a pick starts at once as before.
  const withoutStart = useSwapWithoutStart();
  const swapState = useWorkoutSwap(weekIds, refreshKey, withoutStart);
  const { allowSwap, alternates, planned, views, sources } = swapState;
  // A swapped workout's own log, done later on another day, shows on the day it was done (#68, swap-placement.ts).
  const placed = useMemo(
    () =>
      placeRedoneLogs({
        week: week.map((w) => ({ id: w.doc.id, scheduledOn: w.scheduledOn })),
        statuses: ownStatuses,
        swaps: swapState.swaps,
        logs: plannedLogs(shown?.logs ?? [], [finishedLog ?? null, ...pending, active]),
        from: weekStart,
        to: addDays(weekStart, 6),
      }),
    [week, ownStatuses, swapState.swaps, shown, finishedLog, pending, active, weekStart],
  );
  const statuses = placed.statuses;
  const swaps = placed.swaps;
  // The week's extra workouts, with this phone's own copies over the server's (one just finished shows at once).
  const extras = useMemo(
    () =>
      [...extrasForDays(shown?.extras ?? [], { log: active, pending, finishedLog }, weekStart, addDays(weekStart, 6)), ...placed.extras].sort(
        (a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id),
      ),
    [shown, active, pending, finishedLog, weekStart, placed.extras],
  );
  const strip = useMemo(
    () =>
      weekStrip(
        weekStart,
        today,
        picked ?? firstSelectedDay(weekStart, today, week),
        week.map((w) => ({ id: w.doc.id, scheduledOn: w.scheduledOn })),
        statuses,
        extras.map((x) => ({ day: extraLogDay(x), status: x.status })),
        swaps,
      ),
    [weekStart, today, picked, week, statuses, extras, swaps],
  );
  const selected = strip.find((d) => d.selected)?.date ?? weekStart;
  // Drag a day onto another to trade their workouts (#50, day-swap-logic.ts); the coach's switch gates it like the Swap sheet.
  const dragCtx: DayDragContext = useMemo(
    () => ({
      today,
      allowSwap,
      week: week.map((w) => ({ id: w.doc.id, scheduledOn: w.scheduledOn })),
      locked: lockedWorkoutIds(
        week.map((w) => ({ id: w.doc.id, scheduledOn: w.scheduledOn })),
        statuses,
        swaps,
      ),
    }),
    [today, allowSwap, week, statuses, swaps],
  );
  const [dayUndo, setDayUndo] = useState<{ a: IsoDate; b: IsoDate; message: string } | null>(null);
  const dayUndoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dayBusy = useRef(false);
  // The same trade without dragging (#50): a "Move to…" button for the selected day, and screen-reader actions on the chips.
  const [moveOpen, setMoveOpen] = useState(false);
  const moveOptions = useMemo(() => dayMoveOptions(selected, weekStart, dragCtx, weekdayShort), [selected, weekStart, dragCtx]);
  useEffect(() => setMoveOpen(false), [selected, weekStart]);
  async function tradeDays(a: IsoDate, b: IsoDate, undoing: boolean) {
    const before = data;
    // An undo runs the trade back, so its first day may now be empty: the server still checks the rules.
    if (!before || dayBusy.current || (!undoing && dropBlock(a, b, dragCtx) !== null)) return;
    dayBusy.current = true;
    setMoveOpen(false);
    const message = daySwapMessage(a, b, dragCtx.week, weekdayShort);
    if (dayUndoTimer.current) clearTimeout(dayUndoTimer.current);
    setDayUndo(null);
    // Shown at once; the server's answer (or the reload below) is the truth.
    setData({ ...before, week: swapDays(before.week, a, b) });
    try {
      await swapWorkoutDays(a, b);
      if (!undoing) {
        setDayUndo({ a, b, message });
        const screenReader = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false);
        dayUndoTimer.current = setTimeout(() => setDayUndo(null), dayUndoWindowMs(screenReader));
        if (screenReader) AccessibilityInfo.announceForAccessibility(`${message}. Undo is available.`);
      }
    } catch (e) {
      setData(before);
      Alert.alert(daySwapFailure(e, undoing));
    } finally {
      dayBusy.current = false;
      // A stored swap on a moved workout is gone on the server: read them again with the week.
      setRefreshKey((k) => k + 1);
      void load(weekStart);
    }
  }
  const dayWorkouts = week.filter((w) => w.scheduledOn === selected);
  const dayExtras = extras.filter((x) => extraLogDay(x) === selected);
  // Each workout's photo (workout-photos.ts) depends on its place among the day's workouts.
  const dayIds = dayWorkouts.map((w) => w.doc.id);
  const extraIds = dayExtras.map((x) => x.id);
  const resumeOnCard =
    inProgress !== null &&
    shown !== null &&
    (dayWorkouts.some((w) => w.doc.id === inProgress.workoutId) || dayExtras.some((x) => x.id === inProgress.id));
  // What each of the day's cards shows: its own workout, or (swapped, not started yet) the one chosen instead.
  const chosenFor = (w: PlannedWorkout): PlannedSwap | null =>
    cardSwapState({
      status: statuses[w.doc.id] ?? null,
      swapLog: swaps[w.doc.id] ?? null,
      planned: planned[w.doc.id] ?? null,
      scheduledOn: w.scheduledOn,
      today,
    }) === 'planned'
      ? (planned[w.doc.id] ?? null)
      : null;
  const cardIds = (w: PlannedWorkout): string[] =>
    chosenFor(w) ? (views[w.doc.id]?.exerciseIds ?? []) : w.doc.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId));
  // Kept the same array while the ids are the same, so the details aren't read again on every render.
  const dayIdsKey = dayWorkouts.flatMap(cardIds).join(',');
  const dayExerciseIds = useMemo(() => (dayIdsKey ? dayIdsKey.split(',') : []), [dayIdsKey]);
  const details = useExerciseDetails(dayExerciseIds);

  const openPreview = (id: string) => router.push({ pathname: '/plan/[id]', params: { id } });

  function openSwap(w: PlannedWorkout) {
    if (isFree()) setSheet({ planned: w });
  }
  // Swapping (a planned workout given): a pick only changes the day's card (stored, with Undo); nothing starts. The
  // tapped row shows busy meanwhile (the sheet's `starting`, as when it started at once).
  const [picking, setPicking] = useState<string | null>(null);
  async function choose(p: SwapPick) {
    const w = sheet?.planned;
    if (!w || picking !== null) return;
    setPicking(`${p.kind}:${p.id}`);
    const ok = await swapState.choose(w.doc.id, p, w.doc.name);
    setPicking(null);
    if (ok) setSheet(null);
  }
  async function buildOwn(name: string) {
    if (!sheet) return;
    const plannedId = sheet.planned?.doc.id ?? null;
    if (!(await startUnplanned(name, plannedId))) return;
    setSheet(null);
    // Built instead of it: a workout chosen for it earlier no longer stands (best effort; the log wins on the card).
    if (plannedId && withoutStart) void swapState.clear(plannedId);
  }
  async function doPast(logId: string) {
    if (!sheet) return;
    if (!swapPickStarts({ withoutStart, swappingPlanned: !!sheet.planned })) return choose({ kind: 'past', id: logId });
    if (await startPast(logId, sheet.planned?.doc.id ?? null)) setSheet(null);
  }
  async function doCoachPlan(plan: WorkoutDoc) {
    if (!sheet) return;
    if (!swapPickStarts({ withoutStart, swappingPlanned: !!sheet.planned })) return choose({ kind: 'coach', id: plan.id });
    if (await startCoachPlan(plan, sheet.planned?.doc.id ?? null)) setSheet(null);
  }
  // The coach's alternate for that day, or a workout of the program ("From your program"): stored like any pick; with
  // swap-without-start off, read and started at once as the coach's workout.
  async function doAlternate(id: string) {
    const plannedId = sheet?.planned?.doc.id;
    if (!plannedId) return;
    if (withoutStart) return choose({ kind: 'alternate', id });
    const doc = await fetchAlternateWorkout(plannedId, id).catch(() => null);
    if (doc) await doCoachPlan(doc);
  }
  async function doProgram(id: string) {
    if (!sheet?.planned) return;
    if (withoutStart) return choose({ kind: 'coach', id });
    const detail = await fetchWorkoutDetail(id).catch(() => null);
    if (detail) await doCoachPlan(detail.doc);
  }
  // A card showing the workout chosen instead: its preview (a coach's, with Start as a swap) or the past one's summary.
  // An alternate (a library workout) has no preview the client can open: Start is on the card.
  function previewChosen(plannedId: string, s: PlannedSwap) {
    if (s.sourceKind === 'coach') router.push({ pathname: '/plan/[id]', params: { id: s.sourceId, swapFor: plannedId } });
    else if (s.sourceKind === 'past') openSummary(s.sourceId);
  }

  return (
    <Screen
      inTabs
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      footer={
        dayUndo ? (
          <UndoBar
            message={dayUndo.message}
            onUndo={() => void tradeDays(dayUndo.a, dayUndo.b, true)}
            onDismiss={() => {
              if (dayUndoTimer.current) clearTimeout(dayUndoTimer.current);
              setDayUndo(null);
            }}
            testID="day-swap-undo-bar"
            undoTestID="day-swap-undo"
            undoLabel="Undo day swap"
          />
        ) : swapState.undoVisible ? (
          <UndoBar
            message={`Swapped to ${swapState.undoName ?? ''}`}
            onUndo={() => void swapState.undo()}
            onDismiss={swapState.dismissUndo}
            testID="swap-undo-bar"
            undoTestID="swap-undo"
            undoLabel="Undo swap"
          />
        ) : undefined
      }
    >
      {/* At large text sizes History moves under the title instead of squeezing it letter by letter. */}
      <View style={[styles.row, styles.wrapRow, { gap: space[2] }]}>
        <View style={styles.titleGrow}>
          <OfflineTitle offline={savedStatus === 'offline'} updating={savedStatus === 'updating'}>
            <Text style={text('screenTitle')} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
              Workouts
            </Text>
          </OfflineTitle>
        </View>
        <HistoryButton onPress={() => router.push('/history')} />
      </View>

      {/* Not when the selected day's own card already offers Resume for it (as Today does): one Resume, not two. */}
      {inProgress && !resumeOnCard ? <ResumeBanner name={inProgress.name} onPress={() => openLog(inProgress.id)} /> : null}

      <View style={{ gap: space[2.5] }}>
        <View style={styles.row}>
          <WeekArrow label="Previous week" direction="left" onPress={() => changeWeek(-1)} />
          <Text style={[text('sectionHeading'), styles.weekTitle]} accessibilityRole="header">
            {weekTitle(weekStart, today)}
          </Text>
          <WeekArrow label="Next week" direction="right" onPress={() => changeWeek(1)} />
        </View>
        <DayStrip days={strip} ctx={dragCtx} onPick={setPicked} onDrop={(a, b) => void tradeDays(a, b, false)} />
        {moveOptions.length > 0 ? (
          <View style={{ gap: space[2] }}>
            <Button
              variant="secondary"
             
              title={moveOpen ? 'Cancel' : `Move ${weekdayShort(selected)}’s workout…`}
              testID="day-move-toggle"
              onPress={() => setMoveOpen((o) => !o)}
            />
            {moveOpen ? (
              <View style={[styles.row, { flexWrap: 'wrap', gap: space[2] }]}>
                {moveOptions.map((o) => (
                  <Button key={o.date} variant="secondary" title={o.label} testID={`day-move-${o.date}`} onPress={() => void tradeDays(selected, o.date, false)} />
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      {error ? (
        <Card>
          <ErrorText code={error.code}>{error.text}</ErrorText>
          <Button variant="secondary" title="Try again" onPress={() => void refresh()} busy={refreshing} />
        </Card>
      ) : null}

      {shown === null && !error ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}

      {shown !== null && dayWorkouts.length === 0 && dayExtras.length === 0 ? (
        <View testID="selected-rest" style={[styles.dayCard, styles.restCard, { padding: space[4], gap: space[1] }, lift()]}>
          <Text style={[text('caption'), styles.overline]}>{selectedHeading(selected, today)}</Text>
          <Text style={text('screenTitle')}>Rest day</Text>
          <Text style={[text('body'), styles.muted]}>Nothing planned for this day.</Text>
        </View>
      ) : null}

      {doneLast(dayWorkouts, (w) => statuses[w.doc.id]?.kind === 'done').map((w) => {
        const chosen = chosenFor(w);
        const ids = cardIds(w);
        const card = (
          <DayCard
            key={w.doc.id}
            workout={w}
            heading={selectedHeading(selected, today)}
            photo={workoutPhoto(w.doc.id, w.scheduledOn, dayIds)}
            tags={muscleTags(ids, details)}
            pictures={[...new Set(ids)]
              .map((id) => details[id])
              .filter((d): d is ExerciseDetail => !!d && d.imagePaths.length > 0)
              .slice(0, 5)}
            status={statuses[w.doc.id] ?? null}
            swap={swaps[w.doc.id] ?? null}
            showSwap={swapButtonVisible({
              allowSwap: hasSwapChoice(allowSwap, alternates[w.doc.id]),
              scheduledOn: w.scheduledOn,
              today,
              status: statuses[w.doc.id] ?? null,
              swapped: !!swaps[w.doc.id],
            })}
            onSwap={() => openSwap(w)}
            canStart={canStartSessionOn(w.scheduledOn, today)}
            starting={chosen ? starting === swapSourceKey(chosen) : starting === w.doc.id}
            onStart={() => void (chosen ? startSwapped(w.doc.id, chosen, sources[w.doc.id]) : startPlanned(w.doc))}
            onResume={(id) => void resumeLog(id)}
            onView={openSummary}
            onPreview={() => (chosen ? previewChosen(w.doc.id, chosen) : openPreview(w.doc.id))}
            chosen={chosen ? (views[w.doc.id] ?? { name: chosen.name, exercises: null, sets: null, exerciseIds: [] }) : null}
          />
        );
        return chosen ? (
          <View key={w.doc.id} testID={`swapped-pending-${w.doc.id}`}>
            {card}
          </View>
        ) : (
          card
        );
      })}

      {shown !== null
        ? dayExtras.map((x) => (
            <ExtraDayCard
              key={x.id}
              extra={x}
              heading={selectedHeading(selected, today)}
              photo={extraPhoto(x.id, selected, dayIds, extraIds)}
              onResume={(id) => void resumeLog(id)}
              onView={openSummary}
            />
          ))
        : null}

      {shown && shown.comingUp.length > 0 ? (
        <View style={{ gap: space[2] }}>
          <Text style={text('sectionHeading')} accessibilityRole="header">
            Coming up
          </Text>
          {shown.comingUp.map((w) => (
            <ComingUpRow key={w.doc.id} workout={w} onPress={() => openPreview(w.doc.id)} />
          ))}
        </View>
      ) : null}

      {/* This build: only when the coach allows swapping (older builds keep showing it). */}
      {logUnplannedVisible(allowSwap) ? (
        <Button
          variant="secondary"
          title="+ Log a workout not on the plan"
          testID="log-unplanned"
          onPress={() => isFree() && setSheet({ planned: null })}
        />
      ) : null}

      <SwapSheet
        visible={sheet !== null}
        plannedName={sheet?.planned?.doc.name ?? null}
        starting={picking ?? (sheet?.planned && swapState.busy ? 'saving' : starting)}
        onBuild={(name) => void buildOwn(name)}
        plannedId={sheet?.planned ? pickerExcludeId(sheet.planned.doc.id, planned[sheet.planned.doc.id] ?? null) : null}
        onPast={(logId) => void doPast(logId)}
        onCoachPlan={(plan) => void doCoachPlan(plan)}
        onClose={() => setSheet(null)}
        swappingId={sheet?.planned?.doc.id ?? null}
        alternates={sheet?.planned ? (alternates[sheet.planned.doc.id] ?? []) : []}
        allowAll={!sheet?.planned || allowSwap}
        onAlternate={(id) => void doAlternate(id)}
        onProgram={(id) => void doProgram(id)}
      />
    </Screen>
  );
}

function HistoryButton({ onPress }: { onPress: () => void }) {
  const { text, space, radius, lift, restyled } = useTheme();
  return (
    <Pressable
      testID="open-history"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="History"
      accessibilityHint="Shows your finished workouts"
      style={({ pressed }) => [
        styles.historyButton,
        restyled && styles.whitePill,
        lift('button'),
        { borderRadius: radius.pill, paddingHorizontal: space[4], gap: 6 },
        pressed && styles.pressed,
      ]}
    >
      <HistoryIcon />
      <Text style={text('sectionHeading')}>History</Text>
    </Pressable>
  );
}

function WeekArrow({ label, direction, onPress }: { label: string; direction: 'left' | 'right'; onPress: () => void }) {
  const { radius } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={label === 'Next week' ? 'next-week' : 'previous-week'}
      style={({ pressed }) => [styles.arrow, { borderRadius: radius.pill }, pressed && styles.pressed]}
    >
      <ChevronIcon direction={direction} size={22} />
    </Pressable>
  );
}

/** Day chips stop growing here, so seven still fit across a phone at the largest text sizes. */
const DAY_MAX_SCALE = 1.4;

/**
 * One day of the strip (TH3, same rule as Food's): the selected day is a solid ink (dark: ivory) tile, the others sit
 * on the card colour; a small copper dot marks days with a workout (✓ once done) and today's date is bold copper-free
 * ink with a dot on top. Text stops growing at 1.4× so the seven fit.
 */
/** What a chip's ref gives: its place in the window (View.measureInWindow). */
type Measurable = { measureInWindow: (cb: (x: number, y: number, width: number, height: number) => void) => void };

/** Touch and hold this long on a day with a workout to pick it up. */
const DRAG_HOLD_MS = 350;

/**
 * The seven day chips. Touch and hold a day with a workout to pick it up (day-swap-logic.ts: only when the coach allows
 * swapping, and never a past or done day), drag it onto another day (outlined while it can take it) and let go: the two
 * days trade places (Undo shows). Plain taps still pick the day. Built-in PanResponder only: no native module.
 */
function DayStrip({
  days,
  ctx,
  onPick,
  onDrop,
}: {
  days: StripDay[];
  ctx: DayDragContext;
  onPick: (d: IsoDate) => void;
  onDrop: (a: IsoDate, b: IsoDate) => void;
}) {
  const { space } = useTheme();
  const [from, setFrom] = useState<IsoDate | null>(null);
  const [over, setOver] = useState<IsoDate | null>(null);
  const fromRef = useRef<IsoDate | null>(null);
  const overRef = useRef<IsoDate | null>(null);
  const panning = useRef(false);
  const boxes = useRef<DayBox[]>([]);
  const chips = useRef<Record<string, Measurable | null>>({});
  const live = useRef({ ctx, onDrop });
  live.current = { ctx, onDrop };

  const end = useCallback(() => {
    fromRef.current = null;
    overRef.current = null;
    panning.current = false;
    setFrom(null);
    setOver(null);
  }, []);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      // Once a day is picked up, the finger moves the drag (the chip's own press responder lets go).
      onMoveShouldSetPanResponderCapture: () => fromRef.current !== null,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        panning.current = true;
      },
      onPanResponderMove: (_, g) => {
        const f = fromRef.current;
        const d = f ? dayAt(g.moveX, g.moveY, boxes.current) : null;
        const next = f && d && dropBlock(f, d, live.current.ctx) === null ? d : null;
        if (next !== overRef.current) {
          overRef.current = next;
          setOver(next);
        }
      },
      onPanResponderRelease: () => {
        const f = fromRef.current;
        const t = overRef.current;
        end();
        if (f && t) live.current.onDrop(f, t);
      },
      onPanResponderTerminate: end,
    }),
  ).current;

  function pickUp(date: IsoDate) {
    if (dragBlock(date, live.current.ctx) !== null) return;
    const measured: DayBox[] = [];
    let pending = 0;
    for (const d of days) {
      const ref = chips.current[d.date];
      if (!ref) continue;
      pending++;
      ref.measureInWindow((x, y, width, height) => {
        measured.push({ date: d.date, x, y, width, height });
        if (--pending === 0) boxes.current = measured;
      });
    }
    fromRef.current = date;
    setFrom(date);
  }

  // A hold released without moving never starts the pan: the chip's press end ends the drag (after a pan has begun it is
  // the pan's release that does).
  const letGo = () => {
    setTimeout(() => {
      if (fromRef.current !== null && !panning.current) end();
    }, 60);
  };

  return (
    <View style={[styles.row, { gap: space[1] }]} {...pan.panHandlers}>
      {days.map((d) => (
        <DayButton
          key={d.date}
          day={d}
          onPress={() => onPick(d.date)}
          onLongPress={ctx.allowSwap && d.hasWorkout ? () => pickUp(d.date) : undefined}
          onPressOut={letGo}
          moveActions={ctx.allowSwap && d.hasWorkout ? dayMoveOptions(d.date, days[0].date, ctx, weekdayShort) : undefined}
          onMoveAction={(name) => {
            const to = moveOptionDate(name);
            if (to) onDrop(d.date, to);
          }}
          chipRef={(v) => {
            chips.current[d.date] = v;
          }}
          dragging={from === d.date}
          target={over === d.date}
        />
      ))}
    </View>
  );
}

function DayButton({
  day,
  onPress,
  onLongPress,
  onPressOut,
  moveActions,
  onMoveAction,
  chipRef,
  dragging = false,
  target = false,
}: {
  day: StripDay;
  onPress: () => void;
  onLongPress?: () => void;
  onPressOut?: () => void;
  /** Screen-reader actions ("Swap with Fri") that do what dragging does. */
  moveActions?: { name: string; label: string }[];
  onMoveAction?: (name: string) => void;
  chipRef?: (v: Measurable | null) => void;
  /** This day is the one being dragged (lifted) / the day it would trade with (outlined). */
  dragging?: boolean;
  target?: boolean;
}) {
  const { text, lift, darkRefresh } = useTheme();
  const mark = day.done ? '✓' : day.hasWorkout ? '●' : '';
  return (
    <Pressable
      ref={chipRef}
      testID={day.isToday ? 'today-chip' : `day-${day.date}`}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressOut={onPressOut}
      delayLongPress={DRAG_HOLD_MS}
      accessibilityHint={onLongPress ? 'Touch and hold, then drag onto another day to swap workouts' : undefined}
      accessibilityRole="button"
      accessibilityLabel={day.label}
      accessibilityActions={moveActions && moveActions.length > 0 ? moveActions : undefined}
      onAccessibilityAction={onMoveAction ? (e) => onMoveAction(e.nativeEvent.actionName) : undefined}
      accessibilityState={{ selected: day.selected }}
      style={({ pressed }) => [
        styles.day,
        { borderRadius: 16, paddingVertical: 6 },
        day.selected ? styles.daySelected : styles.dayRest,
        // Dark-theme refresh: the selected day is the copper tint with a copper hairline (no shadow).
        lift(day.selected ? (darkRefresh ? 'segment' : 'feature') : 'card'),
        pressed && styles.pressed,
        dragging && styles.dayDragging,
        target && styles.dayTarget,
      ]}
    >
      <View testID={day.isToday ? 'today-dot' : undefined} style={[styles.todayDot, day.isToday && !day.selected && styles.todayDotOn]} />
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[text('caption'), styles.dayDow, day.selected && styles.onSelected]}>{day.dow}</Text>
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[text('sectionHeading'), styles.dayNum, day.selected && styles.onSelected]}>
        {day.num}
      </Text>
      <Text
        maxFontSizeMultiplier={DAY_MAX_SCALE}
        testID={day.done ? `done-mark-${day.date}` : undefined}
        accessibilityElementsHidden
        style={[text('caption'), styles.dayMark, day.done ? styles.doneMark : styles.pip, day.selected && styles.onSelected]}
      >
        {mark}
      </Text>
    </Pressable>
  );
}

function DayCard({
  workout,
  heading,
  tags,
  status,
  swap = null,
  showSwap = false,
  onSwap,
  canStart,
  starting,
  onStart,
  onResume,
  onView,
  onPreview,
  pictures = [],
  chosen = null,
  photo: photoIn = null,
}: {
  workout: PlannedWorkout;
  heading: string;
  /** The workout's photo across the card (workout-photos.ts); null: the plain card. */
  photo?: WorkoutPhoto | null;
  tags: string[];
  /** Up to five of the workout's exercises that have our own illustration (TH3; never the scraped photos). */
  pictures?: ExerciseDetail[];
  status: WorkoutStatus | null;
  /** The log done instead of this workout (Swap today's workout), if any: the card then says "Swapped". */
  swap?: SwapLog | null;
  /** The Swap button beside the name (swapButtonVisible). */
  showSwap?: boolean;
  onSwap?: () => void;
  /** Today's and earlier workouts can be started; later ones can only be previewed. */
  canStart: boolean;
  starting: boolean;
  onStart: () => void;
  onResume: (logId: string) => void;
  onView: (logId: string) => void;
  onPreview: () => void;
  /**
   * The workout chosen instead of this one (swapped, not started yet): the card shows it like a planned workout, its
   * name and counts (none until read), with no program chip and no "Swapped" line (head coach).
   */
  chosen?: SwapCardView | null;
}) {
  const theme = useTheme();
  const { text, space, radius, lift } = theme;
  // The planned card is the screen's key (elevated) card; a done one sits one step below, on the card colour.
  const done = status?.kind === 'done';
  // A finished workout is a smaller, summarised card (no photo, counts, muscles or pictures), below the open ones (Luis #55).
  const photo = useCardPhoto(done ? null : photoIn);
  // Over the photo: a dark card in both themes, its words in the on-photo colours, kept to the left (theme.ts, onPhoto).
  const p = photo !== null;
  const totals = planTotals(workout.doc);
  const pd = chosen ? null : workout.programDay;
  const name = chosen ? chosen.name : workout.doc.name;
  const meta = chosen
    ? chosen.exercises === null
      ? null
      : planMeta({ exercises: chosen.exercises, sets: chosen.sets ?? { min: 0, max: 0 } }, chosen.sets !== null)
    : planMeta(totals, true);
  if (status?.kind === 'done') {
    return (
      <View testID={`day-card-${workout.doc.id}`} style={[styles.dayCard, { padding: space[3], gap: space[2] }, lift('card')]}>
        <View style={[styles.row, styles.headRow, { gap: space[2] }]}>
          <Text style={[text('caption'), styles.overline, styles.headText]}>{heading}</Text>
          {pd ? (
            <View style={[styles.weekChip, styles.pushRight, { borderRadius: radius.pill, paddingHorizontal: space[2.5], paddingVertical: 3 }]}>
              <Text style={[text('caption'), styles.ink, styles.bold]}>{`Week ${pd.week} · Day ${pd.day}`}</Text>
            </View>
          ) : null}
        </View>
        <Text style={text('sectionHeading')} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          {keepTailTogether(name)}
        </Text>
        <Text testID={`done-${workout.doc.id}`} style={[text('body'), styles.bold, styles.done]}>
          {`Done ✓ · ${formatLogDuration(status.durationS)}`}
        </Text>
        <View style={[styles.row, { gap: space[2.5] }]}>
          <View style={styles.flex}>
            <Button variant="secondary" title="View summary" testID={`view-log-${workout.doc.id}`} onPress={() => onView(status.logId)} />
          </View>
          <View>
            <Button variant="secondary" title="Preview" testID={`preview-${workout.doc.id}`} onPress={onPreview} />
          </View>
        </View>
      </View>
    );
  }
  return (
    <View
      testID={`day-card-${workout.doc.id}`}
      style={[styles.dayCard, styles.elevated, p && styles.photoCard, { padding: space[4], gap: space[2.5] }, lift('elevated'), p && styles.photoEdge]}
    >
      {photo ? <CardPhoto photo={photo} testID={`day-photo-${workout.doc.id}`} /> : null}
      <View style={[styles.row, styles.headRow, { gap: space[2] }]}>
        <Text style={[text('caption'), styles.overline, styles.headText, p && styles.onPhotoHeading]}>{heading}</Text>
        {pd ? (
          <View style={[styles.weekChip, p && styles.photoChip, styles.pushRight, { borderRadius: radius.pill, paddingHorizontal: space[2.5], paddingVertical: 3 }]}>
            <Text style={[text('caption'), styles.ink, styles.bold, p && styles.onPhotoInk]}>{`Week ${pd.week} · Day ${pd.day}`}</Text>
          </View>
        ) : null}
      </View>
      {swap ? (
        <View style={[styles.swappedChip, p && styles.photoChip, { borderRadius: radius.pill, paddingHorizontal: space[2.5], paddingVertical: 3 }]} testID={`swapped-${workout.doc.id}`}>
          <Text style={[text('caption'), styles.ink, styles.bold, p && styles.onPhotoInk]}>Swapped</Text>
        </View>
      ) : null}
      <View style={[styles.titleRow, p && styles.spread, { gap: space[2.5] }]}>
        <Text style={[text('screenTitle'), styles.flex, p && styles.onPhotoTitle]} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          {keepTailTogether(name)}
        </Text>
      </View>
      {swap ? (
        <Text style={[text('body'), styles.muted, p && styles.onPhotoMuted]} testID={`swapped-line-${workout.doc.id}`}>
          {`${swappedLine(swap)}. Still in your plan.`}
        </Text>
      ) : meta !== null || (showSwap && onSwap) ? (
        // The title above takes the card's full width (#77); Swap sits with the counts, wrapping below them at large text.
        <View style={[styles.row, styles.headRow, { gap: space[2] }]}>
          {meta !== null ? <Text style={[text('body'), styles.muted, styles.headText, p && styles.onPhotoMuted]}>{meta}</Text> : null}
          {showSwap && onSwap ? (
            <View style={styles.pushRight}>
              <SwapButton name={name} onPress={onSwap} onPhoto={p} testID={`swap-${workout.doc.id}`} />
            </View>
          ) : null}
        </View>
      ) : null}
      {tags.length > 0 ? (
        <View style={[styles.tags, { gap: 6 }]} accessibilityLabel={`Muscles: ${tags.join(', ')}`}>
          {tags.map((t) => (
            <View key={t} style={[styles.tag, p && styles.photoChip, { borderRadius: radius.pill, paddingHorizontal: space[2.5], paddingVertical: 5 }]}>
              <Text style={[text('caption'), styles.ink, styles.bold, p && styles.onPhotoInk]}>{t}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {pictures.length > 0 ? (
        <View style={[styles.tags, { gap: space[2] }]} testID={`day-pictures-${workout.doc.id}`}>
          {pictures.map((d) => (
            <ExerciseThumb key={d.id} name={d.name} detail={d} testID={`day-picture-${d.id}`} />
          ))}
        </View>
      ) : null}
      <View style={[styles.row, { gap: space[2.5], marginTop: space[1] }]}>
        <View style={styles.flex}>
          {swap && !status ? (
            swap.status === 'in_progress' ? (
              <Button onPhoto={p} title="Continue workout" testID={`swap-continue-${workout.doc.id}`} onPress={() => onResume(swap.logId)} />
            ) : (
              <Button onPhoto={p} variant="secondary" title="View what you did" testID={`swap-view-${workout.doc.id}`} onPress={() => onView(swap.logId)} />
            )
          ) : status?.kind === 'in_progress' ? (
            <Button onPhoto={p} title="Resume" testID={`start-${workout.doc.id}`} ph-label="log_start_workout" onPress={() => onResume(status.logId)} />
          ) : canStart ? (
            <Button onPhoto={p} title="Start workout" testID={`start-${workout.doc.id}`} ph-label="log_start_workout" onPress={onStart} busy={starting} />
          ) : (
            <Button onPhoto={p} variant="secondary" title="Preview" testID={`preview-${workout.doc.id}`} onPress={onPreview} />
          )}
        </View>
        {status?.kind === 'in_progress' || canStart || swap ? (
          <View>
            <Button onPhoto={p} variant="secondary" title="Preview" testID={`preview-${workout.doc.id}`} onPress={onPreview} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A workout the client logged that isn't on the plan, on the day it finished: Done ✓ and its summary, or Resume. */
function ExtraDayCard({
  extra,
  heading,
  photo,
  onResume,
  onView,
}: {
  extra: ExtraLog;
  heading: string;
  /** Its photo: the day's rotation carries on after the planned workouts (workout-photos.ts, extraPhoto). */
  photo: WorkoutPhoto;
  onResume: (logId: string) => void;
  onView: (logId: string) => void;
}) {
  const theme = useTheme();
  const { text, space, radius, lift, restyled } = theme;
  const done = extra.status === 'completed';
  const shown = useCardPhoto(photo);
  const p = shown !== null;
  return (
    <View testID={`extra-card-${extra.id}`} style={[styles.dayCard, p && styles.photoCard, { padding: space[4], gap: space[2.5] }, lift(), p && styles.photoEdge]}>
      {shown ? <CardPhoto photo={shown} testID={`extra-photo-${extra.id}`} /> : null}
      <View style={[styles.row, styles.headRow, { gap: space[2] }]}>
        <Text style={[text('caption'), styles.overline, styles.headText, p && styles.onPhotoHeading]}>{heading}</Text>
        <View style={[styles.weekChip, p && styles.photoChip, styles.pushRight, { borderRadius: radius.pill, paddingHorizontal: space[2.5], paddingVertical: 3 }]}>
          <Text style={[text('caption'), styles.ink, styles.bold, p && styles.onPhotoInk]}>Not on the plan</Text>
        </View>
      </View>
      {/* One step below the planned card's title: stacked extras don't repeat the large title, and read as extras. */}
      <Text style={[text('sectionHeading'), p && styles.onPhotoTitle]}>{extra.name}</Text>
      {done ? (
        <Text testID={`extra-done-${extra.id}`} style={[text('sectionHeading'), styles.done, p && styles.onPhotoDone]}>
          {`Done ✓ · ${formatLogDuration(extraDurationS(extra))}`}
        </Text>
      ) : (
        <Text style={[text('body'), styles.muted, p && styles.onPhotoMuted]}>In progress</Text>
      )}
      <View style={{ marginTop: space[1] }}>
        {done ? (
          <Button onPhoto={p} variant={restyled || p ? 'secondary' : 'primary'} title="View summary" testID={`extra-view-${extra.id}`} onPress={() => onView(extra.id)} />
        ) : (
          <Button onPhoto={p} title="Resume" testID={`extra-resume-${extra.id}`} onPress={() => onResume(extra.id)} />
        )}
      </View>
    </View>
  );
}

/** The small "Swap" pill beside today's workout name (approved swap mockup). */
function SwapButton({ name, onPress, testID, onPhoto: overPhoto = false }: { name: string; onPress: () => void; testID: string; onPhoto?: boolean }) {
  const { text, space, radius, lift, restyled } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Swap ${name}`}
      accessibilityHint="Do a past workout or build your own instead"
      hitSlop={4}
      style={({ pressed }) => [
        styles.swapButton,
        restyled && styles.whitePill,
        !overPhoto && lift('button'),
        overPhoto && styles.photoPill,
        { borderRadius: radius.pill, paddingHorizontal: space[3], gap: 6 },
        pressed && styles.pressed,
      ]}
    >
      <SwapIcon size={15} color={overPhoto ? onPhoto.text : undefined} />
      <Text style={[text('sectionHeading'), overPhoto && styles.onPhotoInk]}>Swap</Text>
    </Pressable>
  );
}

function ComingUpRow({ workout, onPress }: { workout: PlannedWorkout; onPress: () => void }) {
  const { text, space, radius, lift } = useTheme();
  const meta = planMeta(planTotals(workout.doc), false);
  const day = Number(workout.scheduledOn.slice(8, 10));
  return (
    <Pressable
      testID={`coming-up-${workout.doc.id}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${workout.doc.name}, ${weekdayShort(workout.scheduledOn)} ${day}, ${meta}`}
      accessibilityHint="Opens the preview"
      style={({ pressed }) => [
        styles.row,
        styles.comingUp,
        lift(),
        { borderRadius: radius.button, paddingHorizontal: space[3.5], paddingVertical: space[2], gap: space[3] },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.dateCol}>
        <Text style={[text('caption'), styles.bold]}>{weekdayShort(workout.scheduledOn)}</Text>
        <Text style={[text('sectionHeading'), styles.dayNum]}>{day}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={text('sectionHeading')}>{workout.doc.name}</Text>
        <Text style={text('caption')}>{meta}</Text>
      </View>
      <ChevronIcon size={18} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  weekTitle: { flex: 1, textAlign: 'center' },
  pressed: { opacity: pressedOpacity },
  historyButton: {
    minHeight: tapTarget.min,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.fill,
  },
  arrow: { minWidth: tapTarget.min, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  day: {
    flex: 1,
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  // Light-theme refresh: the day tiles are white and lifted (elevatedFill is the card colour otherwise).
  dayRest: { backgroundColor: tileFill },
  // Selected: the solid ink (dark: ivory) tile, the same as a selected chip (UI rules §2.4).
  daySelected: { backgroundColor: chipOnFill },
  onSelected: { color: chipOnText },
  // Drag to swap days (#50): the picked-up day is lifted and faded; the day it would trade with gets an ink outline.
  dayDragging: { opacity: 0.55, transform: [{ scale: 1.06 }] },
  dayTarget: { borderWidth: 2, borderColor: palette.text, transform: [{ scale: 1.06 }] },
  todayDot: { width: 6, height: 6, borderRadius: 3 },
  todayDotOn: { backgroundColor: palette.text },
  dayDow: { fontFamily: fontFamilyFor('sans', 700), color: palette.text2 },
  dayNum: { fontSize: 19, fontFamily: fontFamilyFor('sans', 800), color: palette.text },
  dayMark: { fontFamily: fontFamilyFor('sans', 800), minHeight: 16, fontSize: 10 },
  // A workout day: a small copper dot (brand mark); done: a sage ✓.
  pip: { color: palette.brand },
  doneMark: { color: palette.successText, fontSize: 12 },
  done: { color: palette.successText },
  wrapRow: { flexWrap: 'wrap' },
  titleGrow: { flexGrow: 1 },
  muted: { color: palette.text2 },
  ink: { color: palette.ink },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  overline: { fontFamily: fontFamilyFor('sans', 800), textTransform: 'uppercase', letterSpacing: 1.1, color: palette.text2 },
  dayCard: { borderRadius: radius.card, backgroundColor: palette.card },
  // With a photo (theme.ts, onPhoto): a dark card in both themes that clips the photo to its corners. Its words keep
  // to the left (titles 64% of the text column, smaller text 60%: PHOTO_TITLE_EDGE, PHOTO_TEXT_EDGE), over the
  // stronger half of the shade, each with a soft shadow; chips get the see-through dark fill.
  photoCard: { overflow: 'hidden', backgroundColor: onPhoto.shade },
  photoEdge: { borderWidth: 1, borderColor: onPhoto.cardEdge },
  onPhotoTitle: { color: onPhoto.text, ...photoTextShadow },
  onPhotoMuted: { color: onPhoto.text2, ...photoTextShadow },
  // The heading beside the Week · Day chip: no width cap (onPhotoMuted's 60% left the chip inset from the card's right edge, #74).
  onPhotoHeading: { color: onPhoto.text2, ...photoTextShadow },
  // Large text: the row wraps, so the heading keeps its words whole and the chip drops to its own line, still at the right edge.
  headRow: { flexWrap: 'wrap' },
  headText: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%' },
  pushRight: { marginLeft: 'auto', flexShrink: 0 },
  onPhotoDone: { color: onPhoto.done, ...photoTextShadow },
  onPhotoInk: { color: onPhoto.text, ...photoTextShadow },
  photoChip: { backgroundColor: onPhoto.chipFill, borderWidth: 1, borderColor: onPhoto.chipEdge },
  photoPill: { backgroundColor: onPhoto.pillFill, borderWidth: 1, borderColor: onPhoto.pillEdge },
  spread: { justifyContent: 'space-between' },
  elevated: { backgroundColor: elevatedFill },
  whitePill: { backgroundColor: pillFill },
  restCard: {},
  weekChip: { backgroundColor: palette.fill },
  tags: { flexDirection: 'row', flexWrap: 'wrap' },
  tag: { backgroundColor: palette.fill },
  comingUp: { minHeight: 60, backgroundColor: palette.card },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start' },
  swapButton: {
    minHeight: tapTarget.min,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: palette.line,
    // Solid (the card's own colour) so it reads over the card's photo.
    backgroundColor: elevatedFill,
  },
  swappedChip: { alignSelf: 'flex-start', backgroundColor: palette.fill },
  dateCol: { width: tapTarget.min, alignItems: 'center' },
});
