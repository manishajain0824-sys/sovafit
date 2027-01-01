import { useSurpriseReveal } from '@/lib/use-surprise';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { localToday, logSetCount, type ClientTask, type IsoDate, type WorkoutDoc } from '@caltracker/shared';
import { InBodyScanSheet } from '@/components/metrics/inbody-scan-sheet';
import { scanTaskFor } from '@/lib/inbody-scan-logic';
import { useScanSaved } from '@/lib/use-scan-saved';
import { AddedHeroCard, AddedUnreadCard } from '@/components/added-workout-card';
import { SwapSheet, type SwapPageTrade } from '@/components/log/swap-sheet';
import { addedCardView, addedPreviewRoute, emptyDayView } from '@/lib/added-workouts-logic';
import { useAddedWorkouts } from '@/lib/use-added-workouts';
import { startFailed, useStartWorkout } from '@/lib/use-start-workout';
import { useWorkoutSwap, type SwapPick } from '@/lib/use-workout-swap';
import { swapPickStarts, useSwapWithoutStart } from '@/lib/swap-without-start-flag';
import { cardSwapState, chosenPreviewRoute, hasSwapChoice, logUnplannedVisible, pickerExcludeId, swapButtonVisible, swapSourceKey, swapTargetId } from '@/lib/workout-swap-logic';
import { fetchAlternateWorkout } from '@/lib/workout-swap-api';
import type { DayTradeResult } from '@/lib/day-trade';
import { useDayTrade } from '@/lib/use-day-trade';
import { ResumeBanner } from '@/components/log/resume-banner';
import { PushCard } from '@/components/today/push-card';
import { AssistantNotice } from '@/components/today/assistant-notice';
import { DobCard } from '@/components/today/dob-card';
import { NoteBar, SCAN_SAVED_TEXT, TaskUndoBar, TasksTile } from '@/components/today/tasks-tile';
import { FormTileCard } from '@/components/forms/form-tile';
import { NudgeCards } from '@/components/today/nudge-cards';
import { useFormNotice, useFormTile } from '@/lib/use-forms';
import { CoachLoggingCard } from '@/components/today/coach-logging-card';
import { coachHeldLog, todayLogChange } from '@/lib/coach-watch';
import { useTodayLogsLive } from '@/lib/today-live';
import { CommunityPeek, ExtraCard, FoodCard, RestCard, SwapLogCard, TodayTiles, WorkoutCard, type WorkoutProgress } from '@/components/today/today-cards';
import { backoffDelay, createLoadGate, RELOAD_GAP_MS, SERVER_BUSY } from '@/lib/backoff';
import { createRecentGuard } from '@/lib/shared-read';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { coachFirst, tileModel } from '@/lib/tasks-logic';
import { useTasks } from '@/lib/use-tasks';
import { SectionLabel } from '@/components/ui/kit-parts';
import { TODAY_GAP, TodayBackdrop, TodayHeader } from '@/components/today/today-header';
import { Button, Card, ErrorText, Screen, Toast } from '@/components/ui';
import { offerOpen, setAsideText, todayReloadAfterSync, workoutStatuses } from '@/lib/active-log-logic';
import { extrasForDays } from '@/lib/extra-logs';
import { readCachedToday, type CachedDetail } from '@/lib/log-api';
import { useSession } from '@/lib/session';
import { askToSignOut } from '@/lib/sign-out-prompt';
import { cacheFirstTime, fetchFirstName, readCachedFirstName } from '@/lib/today-api';
import { cacheTodayData, readCachedTodayData } from '@/lib/today-cache';
import { createLoadTickets, failureView, loadToday, plansOf, workoutToStart, type Plans, type TodayData } from '@/lib/today-load';
import { useSavedCopyStatus } from '@/lib/use-saved-copy-status';
import { useWelcomeState, welcomeGate } from '@/lib/welcome-gate';
import { greeting, headerDate, todayCards, upNextDue, upNextLine } from '@/lib/today-logic';
import { nextUpLabel } from '@/lib/log-flow-model';
import { REOPEN_OFFLINE, useActiveLog } from '@/lib/use-active-log';
import { useCachedLoad } from '@/lib/use-cached-load';
import { useUnits } from '@/lib/use-units';
import type { WorkoutSummary } from '@/lib/workouts';
import { extraPhoto, workoutPhoto } from '@/lib/workout-photos';
import { warmSavedWeek } from '@/lib/week-warm-run';
import { fetchNextWorkout, fetchWorkoutDetail, LOAD_FAILED } from '@/lib/workouts-api';
import { palette, tabletColumnMaxWidth } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { takeReopenSettings } from '@/theme/android-start';
import { TODAY_TOP } from '@/lib/today-nav';
import { CloseButton } from '@/components/ui/nav-buttons';
import type { ShownError } from '@/lib/error-shown';

const START_FAILED = 'Couldn’t open this workout. Check your connection and try again.';

const NOTE_ROW = { flexDirection: 'row', alignItems: 'flex-start', gap: 8 } as const;
const NOTE_TEXT = { flex: 1 } as const;
const BUTTON_ROW = { flexDirection: 'row', gap: 8, flexWrap: 'wrap' } as const;

export default function Today() {
  useSurpriseReveal();
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const coach = useCoachProfile();
  const { text, device, scheme } = useTheme();
  const router = useRouter();
  // Android: an Appearance change restarted the app from Settings (theme/use-appearance.ts): open it again, over Today.
  useEffect(() => {
    if (takeReopenSettings()) router.push(TODAY_TOP.profile);
  }, [router]);
  const units = useUnits() ?? 'lb';
  const {
    log: active,
    pending,
    listPending,
    banner,
    dismissBanner,
    setAside,
    discardSetAside,
    reopen,
    start,
    finished,
    finishedLog,
    finishedRead,
    syncStatus,
    heldByOther,
    refreshFromServer,
  } = useActiveLog();
  // Bumped by pull to refresh: each card below reloads itself (they also reload whenever Today comes into view).
  const [refreshKey, setRefreshKey] = useState(0);
  // TodayHeader's measured height: the mountain backdrop follows it (0 until the first layout).
  const [headerHeight, setHeaderHeight] = useState(0);
  const [today, setToday] = useState<IsoDate>(() => localToday());
  // The coach's tasks (board TK3): one tile under the workout, and the Undo bar after a tick.
  const tasks = useTasks(refreshKey);
  // "Scan saved" after an InBody scan task's scan, before the task leaves.
  const scanSaved = useScanSaved(useCallback(() => void tasks.reload(), [tasks.reload]));
  // An InBody scan task opens the scan form; saving the scan completes the task.
  const [scanTask, setScanTask] = useState<ClientTask | null>(null);
  const tile = useMemo(() => (tasks.tasks ? tileModel(tasks.tasks, tasks.ticks, tasks.today) : null), [tasks.tasks, tasks.ticks, tasks.today]);
  // A form from the coach (board QN6): one tile at the top of Today until she sends it.
  const formTile = useFormTile(refreshKey);
  const formNotice = useFormNotice();
  const toastTask = tasks.ticks.toast ? tasks.tasks?.find((t) => t.id === tasks.ticks.toast!.taskId) ?? null : null;
  const coachFirstName = coachFirst(coach?.name);
  const firstName = useCachedLoad(
    userId,
    () => (userId ? readCachedFirstName(userId) : Promise.resolve(null)),
    () => (userId ? fetchFirstName(userId) : Promise.resolve(null)),
    refreshKey,
  );
  const [data, setData] = useState<TodayData | null>(null);
  // Today's whole plans by workout id, merged in as they arrive (a late answer still fills its card).
  const [plans, setPlans] = useState<Plans>({});
  const [error, setError] = useState<ShownError | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  // The guard itself is a ref: state only updates on the next render, so two quick taps could both get past it.
  const startingRef = useRef(false);
  // Loads can overlap (focus + pull to refresh): only the latest answer is shown.
  const ticketsRef = useRef<ReturnType<typeof createLoadTickets> | null>(null);
  ticketsRef.current ??= createLoadTickets();
  const latest = ticketsRef.current;
  // Set when the logging screen is opened, cleared when Today is back in view: one tap, one screen.
  const navigating = useRef(false);

  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  // True while the list on screen is the copy saved on the phone at launch (not yet replaced by a load). The state copy
  // drives "Updating…" beside the greeting while a load is in flight (savedCopyStatus).
  const fromSaved = useRef(false);
  const [showingSaved, setShowingSaved] = useState(false);
  // The saved copy is on screen and the refresh found no signal: the Offline pill, whatever kind of Today it is (the
  // first-time welcome has no `offline` of its own).
  const [savedOffline, setSavedOffline] = useState(false);
  // With savedOffline: the server was slow (504, timeout), not out of reach: the pill says "Server busy".
  const [savedBusy, setSavedBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  // A load has answered (data or error): the saved copy must not replace it any more.
  const answered = useRef(false);

  // When a load last started: the channel joining right after the focus load must not read Today a second time.
  const recentLoad = useRef(createRecentGuard(4000)).current;
  // Automatic reloads (focus, a fresh open, the channel joining or the app back in front): at most one per RELOAD_GAP_MS,
  // and after failures not until the backoff passed. A channel join only waits for the backoff. Pull-to-refresh skips it.
  const gate = useRef(createLoadGate({ minGapMs: RELOAD_GAP_MS })).current;
  const busyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRetried = useRef(false);
  useEffect(
    () => () => {
      if (busyTimer.current) clearTimeout(busyTimer.current);
    },
    [],
  );
  const load = useCallback(async () => {
    recentLoad.mark();
    gate.started();
    const ticket = latest.next();
    const day = localToday();
    setLoading(true);
    try {
      const next = await finishedRead.today(() => loadToday(day));
      // A load that only produced the offline copy must not stop the channel join from trying again.
      // Only the saved copy (offline) or saved logs: a channel join skipped meanwhile gets its reload now, once.
      if (next.kind === 'today' && (next.offline || next.logsStale)) {
        if (recentLoad.reset()) void load();
      } else recentLoad.succeeded();
      gate.succeeded();
      busyRetried.current = false;
      // For the welcome on the next fresh open: "Welcome, Maya" for a new client, else "Welcome back".
      const uid = userIdRef.current;
      if (uid && (next.kind === 'first-time' || !next.offline)) cacheFirstTime(uid, next.kind === 'first-time');
      if (next.kind === 'today') {
        setPlans((p) => ({ ...p, ...next.plans }));
        // Only the latest load's plans: an older load answering late must not put back plans it read earlier.
        void next.plansLater?.then((later) => {
          if (latest.isCurrent(ticket)) setPlans((p) => ({ ...p, ...later.plans }));
        });
      }
      // Saved for the next launch, which draws Today from it at once (build 18). Never the offline copy.
      if (uid && (next.kind === 'first-time' || !next.offline)) {
        void cacheTodayData(
          uid,
          day,
          next.kind === 'first-time' ? next : { kind: 'today', workouts: next.workouts, next: next.next, logs: next.logs, extras: next.extras },
        );
      }
      // The Workouts tab's week, kept saved for when there is no signal (week-warm.ts): in the background, at most
      // once per 12 hours, never waited for and never an error here.
      if (uid && (next.kind === 'first-time' || !next.offline)) void warmSavedWeek(day);
      if (!latest.isCurrent(ticket)) return;
      answered.current = true;
      fromSaved.current = false;
      setShowingSaved(false);
      setSavedOffline(false);
      setSavedBusy(false);
      setLoading(false);
      setData(next);
      setError(null);
    } catch (e) {
      gate.failed();
      const owed = recentLoad.reset(); // a failed load must not swallow the reload a channel join skipped
      if (owed) void load(); // once: the new load clears the flag, so a second failure does not loop
      if (!latest.isCurrent(ticket)) return;
      answered.current = true;
      setLoading(false);
      const kind = failureView(fromSaved.current, e);
      if (kind === 'saved-busy' || kind === 'busy-card') {
        // The server is slow, not out of reach: say so and try once more shortly (never a loop). A saved copy on screen
        // stays, with its pill reading "Server busy"; otherwise the error card says it.
        if (kind === 'saved-busy') {
          setSavedOffline(true);
          setSavedBusy(true);
        } else {
          setError({ code: 'today_load_failed', text: SERVER_BUSY });
        }
        if (!busyRetried.current) {
          busyRetried.current = true;
          if (busyTimer.current) clearTimeout(busyTimer.current);
          busyTimer.current = setTimeout(() => void load(), backoffDelay(0));
        }
      } else if (kind === 'offline') {
        setSavedBusy(false);
        // The saved copy is on screen and the server can't be reached: keep it, marked offline (as the offline copy is).
        setData((d) => (d?.kind === 'today' ? { ...d, offline: true } : d));
        setSavedOffline(true);
      } else {
        // Any other failure: the error card (it reports itself), the saved list staying visible, not labelled offline.
        fromSaved.current = false;
        setShowingSaved(false);
        setError({ code: 'today_load_failed', text: LOAD_FAILED });
      }
    }
    // Today (or its error) is on screen: the welcome fades into it.
    welcomeGate.todayReady();
  }, [gate, finishedRead]);

  // Launch speed (build 18): draw Today from the copy saved at the last load (and the saved plans for the cards'
  // times and muscles), then the load above replaces it. The welcome fades as soon as something is on screen.
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const day = localToday();
    void Promise.all([readCachedTodayData(userId, day), readCachedToday(day).catch((): CachedDetail[] => [])]).then(([saved, details]) => {
      // Not when the server answered first.
      if (!alive || !saved || answered.current) return;
      fromSaved.current = true;
      setShowingSaved(true);
      setData(saved.kind === 'first-time' ? saved : { ...saved, offline: false, plans: {}, plansLater: null });
      setPlans((p) => ({ ...plansOf(details), ...p }));
      welcomeGate.todayReady();
    });
    return () => {
      alive = false;
    };
  }, [userId]);


  // A fresh open after more than 10 minutes away: read Today again (the day may have changed), under the welcome.
  const { opens, showing: welcoming } = useWelcomeState();
  const seenOpens = useRef(opens);
  useEffect(() => {
    if (opens === seenOpens.current) return;
    seenOpens.current = opens;
    setToday(localToday());
    if (gate.allow()) void load();
  }, [opens, load, gate]);

  useFocusEffect(
    useCallback(() => {
      navigating.current = false;
      setToday(localToday()); // The day may have changed since the screen opened.
      if (gate.allow()) void load();
    }, [load, gate]),
  );

  // A finished or discarded workout has just uploaded (the phone's copy is cleared then; `pending`, not the list's
  // copy, which keeps a discarded one): read Today again so the server's list is the one on screen. The Done ✓
  // itself never waits for that read: the phone's stored note says it, also across a restart (todayReloadAfterSync).
  const lastSync = useRef({ status: syncStatus, log: active, pending });
  useEffect(() => {
    const was = lastSync.current;
    lastSync.current = { status: syncStatus, log: active, pending };
    if (todayReloadAfterSync(was, lastSync.current, finished)) void load();
  }, [syncStatus, active, pending, finished, load]);

  async function refresh() {
    setRefreshing(true);
    setToday(localToday());
    setRefreshKey((k) => k + 1);
    await load();
    setRefreshing(false);
  }


  const inProgress = active?.status === 'in_progress' ? active : null;
  // The welcome after a long time away shows only onto Today in view with no workout going (never mid-task).
  const going = inProgress !== null;
  useFocusEffect(
    useCallback(() => {
      welcomeGate.reportToday(true, going);
      return () => welcomeGate.reportToday(false, going);
    }, [going]),
  );
  // "6 of 19 sets · next: Romanian Deadlift" on the card of the workout going (the shared set-count rule).
  const progress = useMemo<WorkoutProgress | null>(() => {
    if (!inProgress) return null;
    const c = logSetCount(inProgress);
    return { done: c.done, total: c.total, next: nextUpLabel(inProgress) };
  }, [inProgress]);
  // The coach logging one of today's workouts for the client (LG5): from the server's logs (logged_by), or the copy on
  // this phone he has taken over. Its card says so and opens the read-only pages (Watch live).
  const coachLog = useMemo(() => {
    if (inProgress && heldByOther && inProgress.workoutId) return { id: inProgress.id, workoutId: inProgress.workoutId };
    const held = data?.kind === 'today' ? coachHeldLog(data.logs, userId) : null;
    return held ? { id: held.id, workoutId: held.workoutId } : null;
  }, [inProgress, heldByOther, data, userId]);
  // Live: the coach taking the workout (over again), starting one on his iPad, saving, handing back or finishing
  // reaches Today at once over one Realtime channel (today-live.ts), not only on the next focus or pull to refresh.
  // A change of the coach card's own log goes to the card (cardVersion); one that changes who holds a log, or its
  // status, reads Today again; each (re)join and return to the app catches up.
  const [cardVersion, setCardVersion] = useState(0);
  const liveRef = useRef({ data, coachLog, inProgress });
  liveRef.current = { data, coachLog, inProgress };
  useTodayLogsLive(
    userId,
    useCallback(
      (row) => {
        const { data: d, coachLog: card, inProgress: here } = liveRef.current;
        const act = todayLogChange(row, d?.kind === 'today' ? [...d.logs, ...d.extras] : [], userIdRef.current, card?.id ?? null);
        if (act === 'card') setCardVersion((v) => v + 1);
        if (act !== 'reload') return;
        void load();
        // The copy open on this phone changed hands: ask the server who holds it now (as on the card's hand back).
        if (here && here.id === row.id) void refreshFromServer();
      },
      [load, refreshFromServer],
    ),
    useCallback(() => {
      // Joined on coming into view, back after a dropped connection, or the app back in front: catch up on anything
      // missed meanwhile (the coach card's count too, which otherwise is only read when it first shows).
      setCardVersion((v) => v + 1);
      if (!recentLoad.recentlyRan() && gate.allow({ afterFailureOnly: true })) void load();
    }, [load, recentLoad, gate]),
  );
  const statuses = useMemo(
    () => workoutStatuses(data?.kind === 'today' ? data.logs : [], active, finished, listPending),
    [data, active, finished, listPending],
  );
  // Workouts logged today that aren't on the plan: the server's, with this phone's own copies over them, so one just
  // finished shows Done at once, without signal too. The rest day shows only when there are none.
  const extras = useMemo(
    () =>
      extrasForDays(
        data?.kind === 'today' ? data.extras : [],
        { log: active, pending: listPending, finishedLog },
        today,
        today,
        undefined,
        // A list session the server matched to a planned day is on that day's card, not also an extra.
        new Set(data?.kind === 'today' ? data.logs.map((l) => l.id) : []),
      ),
    [data, active, listPending, finishedLog, today],
  );
  // Swap today's workout: the coach's switch, and which of today's workouts were swapped (the planned one stays).
  const todayIds = useMemo(() => (data?.kind === 'today' ? data.workouts.map((w) => w.id) : []), [data]);
  // A done extra workout's photo carries on today's rotation after the planned ones, as on its Workouts card.
  const extraIds = useMemo(() => extras.map((x) => x.id), [extras]);
  // Swap without starting it: internal accounts only (swap-without-start-flag.ts); off, a pick starts at once as before.
  const withoutStart = useSwapWithoutStart();
  const swapState = useWorkoutSwap(todayIds, refreshKey, withoutStart);
  const { allowSwap, alternates, swaps, planned, views, sources } = swapState;
  const swapStart = useStartWorkout();
  // What the client added to today, on a rest day before it (use-added-workouts.ts): today's workout until it is started.
  const logIds = useMemo(() => new Set(extras.map((x) => x.id)), [extras]);
  const added = useAddedWorkouts({ today, logIds, refreshKey });
  const addedToday = added.visible.filter((a) => a.day === today);
  // The rest day shows once it is known that there is none.
  const emptyToday = addedToday.length === 0 ? emptyDayView({ state: added.state, day: today, today }) : null;
  const restShown = emptyToday === 'rest';
  // Resume on an extra or swapped-in workout: taken over from the server when it isn't this phone's own (as Start is).
  const resumeLog = (id: string) => void swapStart.resumeLog(id);
  // The sheet's open state: swapping `planned`, or (planned null) the rest day's "+ Add a workout", which offers
  // the same choices but replaces nothing (no Swapped, an ordinary unplanned log).
  const [sheet, setSheet] = useState<{ planned: WorkoutSummary | null; swaps: number } | null>(null);
  const sheetOpen = useRef(false);
  sheetOpen.current = sheet !== null;
  function openSwap(w: WorkoutSummary) {
    if (swapStart.isFree()) setSheet({ planned: w, swaps: 0 });
  }
  // Swapping (a planned workout given): a pick only changes today's card (stored, with Undo); nothing starts. The
  // tapped row shows busy meanwhile (the sheet's `starting`, as when it started at once), and the page stays open.
  const [picking, setPicking] = useState<string | null>(null);
  // What the page swaps now: the workout it was opened for, or today's new one once days were traded there.
  const todays = data?.kind === 'today' ? data.workouts : [];
  const swapId = sheet?.planned ? swapTargetId(todays.map((x) => x.id), sheet.planned.id) : null;
  const swapNow = todays.find((x) => x.id === swapId) ?? null;
  // Every swap is stored at once, so closing keeps it; the page's Undo goes with it.
  function closeSwap() {
    if (sheet?.planned) {
      dayTrade.dismissUndo();
      swapState.dismissUndo();
    }
    setSheet(null);
  }
  const swapMade = () => setSheet((s) => s && { ...s, swaps: s.swaps + 1 });
  async function choose(p: SwapPick) {
    const w = swapNow;
    if (!w || picking !== null) return;
    setPicking(`${p.kind}:${p.id}`);
    const ok = await swapState.choose(w.id, p, w.name);
    setPicking(null);
    if (!ok) return;
    // Only the last swap can be undone, and only on the page.
    dayTrade.dismissUndo();
    if (sheetOpen.current) swapMade();
    else swapState.dismissUndo();
  }
  // Trading today with another day of the week from the Swap page (MJ, 24 Dec 2026).
  const dayTrade = useDayTrade();
  const reloadDays = () => {
    setRefreshKey((k) => k + 1);
    void load();
  };
  async function tradeOnPage(p: SwapPageTrade): Promise<DayTradeResult | null> {
    const result = await dayTrade.trade({ ...p, picks: Object.values(planned), restore: swapState.restore, keepUndo: true, after: reloadDays });
    if (!sheetOpen.current) dayTrade.dismissUndo();
    else if (result?.ok && !p.undoing) swapMade();
    return result;
  }
  async function buildOwn(name: string) {
    if (!sheet) return;
    const plannedId = swapId;
    if (!(await swapStart.startUnplanned(name, plannedId))) return;
    closeSwap();
    // Built instead of it: a workout chosen for it earlier no longer stands (best effort; the log wins on the card).
    if (plannedId && withoutStart) void swapState.clear(plannedId);
  }
  async function doPast(logId: string) {
    if (!sheet) return;
    if (!swapPickStarts({ withoutStart, swappingPlanned: !!sheet.planned })) return choose({ kind: 'past', id: logId });
    if (await swapStart.startPast(logId, swapId)) closeSwap();
  }
  async function doCoachPlan(plan: WorkoutDoc) {
    if (!sheet) return;
    if (!swapPickStarts({ withoutStart, swappingPlanned: !!sheet.planned })) return choose({ kind: 'coach', id: plan.id });
    if (await swapStart.startCoachPlan(plan, swapId)) closeSwap();
  }
  // The coach's alternate for that day, or a workout of the program ("From your program"): stored like any pick; with
  // swap-without-start off, read and started at once as the coach's workout.
  async function doAlternate(id: string) {
    const plannedId = swapId;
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
  // A card showing the workout chosen instead: its preview (a coach's, with Start as a swap) or a past one's, never the finished summary.
  // An alternate (a library workout) has no preview the client can open: Start is on the card.
  function previewChosen(plannedId: string) {
    const s = planned[plannedId];
    const route = s ? chosenPreviewRoute(plannedId, s) : null;
    if (route) router.push(route);
  }

  // "Up next" in the done card: once every one of today's workouts is done, read the next planned one. Best effort
  // and never waited for (a failed read just leaves the line out); not offline, nor while a workout is going.
  const allDone =
    data?.kind === 'today' &&
    upNextDue({ workoutIds: data.workouts.map((w) => w.id), statuses, offline: data.offline, workoutInProgress: inProgress !== null });
  const [upNextRead, setUpNextRead] = useState<{ day: IsoDate; next: WorkoutSummary | null } | null>(null);
  useEffect(() => {
    if (!allDone) return;
    let alive = true;
    // Read again with each load of Today (focus, pull to refresh), so a plan the coach changed shows.
    void fetchNextWorkout(today).then(
      (next) => alive && setUpNextRead({ day: today, next }),
      () => alive && setUpNextRead(null),
    );
    return () => {
      alive = false;
    };
  }, [allDone, today, data]);
  const upNext = allDone && upNextRead?.day === today ? upNextLine(upNextRead.next, today) : null;
  // The top card(s): each of today's workouts in its state, or the rest day (b: one coming, c: nothing planned).
  const cards = useMemo(
    () =>
      data?.kind === 'today'
        ? todayCards({
            workoutIds: data.workouts.map((w) => w.id),
            statuses,
            coachWorkoutId: coachLog?.workoutId ?? null,
            hasNext: data.next !== null,
            extras,
          })
        : [],
    [data, statuses, coachLog, extras],
  );

  // Audit R1: a workout set aside after 3 h with numbers typed but nothing ticked opens again from the note.
  const reopenSetAside = async (id: string) => {
    setReopening(true);
    try {
      const open = await reopen(id);
      router.push({ pathname: '/log/[id]', params: { id: open.id } });
    } catch (e) {
      Alert.alert(e instanceof Error && e.message ? e.message : REOPEN_OFFLINE);
    } finally {
      setReopening(false);
    }
  };

  const openLog = useCallback(
    (id: string) => {
      if (navigating.current) return;
      navigating.current = true;
      router.push({ pathname: '/log/[id]', params: { id } });
    },
    [router],
  );

  const openSummary = useCallback(
    (id: string) => {
      if (navigating.current) return;
      navigating.current = true;
      router.push({ pathname: '/log/[id]/summary', params: { id } });
    },
    [router],
  );

  async function startWorkout(w: WorkoutSummary) {
    if (startingRef.current) return;
    if (inProgress) {
      // Only one workout at a time: carry on with the one already going.
      if (inProgress.workoutId === w.id) {
        openLog(inProgress.id);
        return;
      }
      Alert.alert(`${inProgress.name} is still going`, 'Finish or discard it before starting another workout.', [
        { text: 'Cancel', style: 'cancel' },
        { text: `Resume ${inProgress.name}`, onPress: () => openLog(inProgress.id) },
      ]);
      return;
    }
    startingRef.current = true;
    setStarting(w.id);
    try {
      // Always the newest plan (owner decision), read while the provider checks for a workout in progress elsewhere
      // (build 18: in parallel, not one after the other). The button shows its loading state meanwhile. No plan at
      // all (no signal and nothing saved): START_FAILED below, as before.
      const log = await start(workoutToStart(w.id));
      openLog(log.id);
    } catch (e) {
      startFailed(e, START_FAILED);
    } finally {
      startingRef.current = false;
      setStarting(null);
    }
  }

  function logAnyway() {
    if (swapStart.isFree()) setSheet({ planned: null, swaps: 0 });
  }

  // "Updating…" while the saved copy is on screen and the load is out; the Offline pill when there's no signal or the
  // load has taken longer than 15 s (it still replaces the saved copy if it lands later).
  const savedStatus = useSavedCopyStatus({ fromSaved: showingSaved, loading, offline: (data?.kind === 'today' && data.offline) || savedOffline });

  // The notifications strip, then (for clients who joined before dates of birth were asked) "Add your date of birth".
  const pushCard = userId ? (
    <>
      <PushCard userId={userId} coachName={coach?.name ?? null} />
      <DobCard userId={userId} required={session?.user.app_metadata?.dob_pending === true} />
    </>
  ) : null;

  // Under today's planned workouts, or in place of the rest day.
  const addedCards = addedToday.map((a) => {
    const source = added.sourceOf(a);
    const view = addedCardView(a, source);
    const route = view.canView ? addedPreviewRoute(a) : null;
    const removing = added.removing === a.id;
    const onRemove = () => added.askRemove(a, todayIds.length + extras.length + addedToday.length - 1);
    if (!view.canStart) {
      return <AddedHeroCard key={a.id} added={a} view={view} heading="Today’s workout" removing={removing} onView={() => undefined} onRemove={onRemove} />;
    }
    return (
      <WorkoutCard
        key={a.id}
        workout={{ id: a.id, name: a.name, scheduledOn: a.day, exerciseCount: view.counts.exercises ?? 0, programName: null }}
        doc={null}
        status={null}
        progress={null}
        starting={swapStart.starting === `added:${a.id}`}
        onStart={() => void swapStart.startAdded(a, source)}
        onView={openSummary}
        chosen={view.counts}
        line={view.line}
        onPreview={route ? () => router.push(route) : null}
        onRemove={onRemove}
        removing={removing}
        photo={extraPhoto(a.id, today, todayIds, [...extraIds, a.id], scheme)}
      />
    );
  });

  // In place of the rest day while that isn't known; a workout can still be started.
  const unreadCard =
    emptyToday === 'failed' ? (
      <AddedUnreadCard key="added-unread" heading="Today" onAdd={logUnplannedVisible(allowSwap) ? logAnyway : undefined} />
    ) : null;

  // The coach's most urgent task (TK3), or nothing when none is open. An InBody scan task opens the scan form.
  const tasksTile = tile ? (
    <TasksTile
      model={tile}
      today={tasks.today}
      coach={coachFirstName}
      onTick={tasks.tick}
      onOpenScan={(t) => setScanTask(t)}
    />
  ) : null;

  return (
    <Screen
      inTabs
      maxWidth={device === 'tablet' ? tabletColumnMaxWidth : undefined}
      backdrop={<TodayBackdrop headerHeight={headerHeight} />}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      // After Send to Luca: a short "Sent to Luca" floating above the tab bar (b11 review; audit D1).
      toast={<Toast message={formNotice.notice} onHide={formNotice.clear} testID="today-form-sent" />}
      footer={
        scanSaved.saved ? (
          <NoteBar testID="scan-saved-bar" message={SCAN_SAVED_TEXT} />
        ) : toastTask ? (
          <TaskUndoBar coach={coachFirstName} onUndo={() => tasks.undo(toastTask)} onDismiss={tasks.hideToast} />
        ) : undefined
      }
    >
      <View style={{ gap: TODAY_GAP }}>
        <TodayHeader
          date={headerDate(today)}
          greeting={greeting(firstName.data)}
          workspaceName={workspace?.workspaceName ?? ''}
          offline={savedStatus === 'offline'}
          busy={savedBusy}
          updating={savedStatus === 'updating'}
          onSignOut={() => void askToSignOut()}
          onHeight={setHeaderHeight}
        />

        {/* The coach's form, at the very top (QN6); gone once she sends it. */}
        {data !== null && formTile ? (
          <FormTileCard tile={formTile} coach={coachFirstName} coachName={coach?.name ?? null} coachAvatarUrl={coach?.avatarUrl ?? null} />
        ) : null}

        {/* Gentle automation nudges (missed session, quiet week, scan): neutral wording, dismissable. */}
        {data !== null && userId ? <NudgeCards userId={userId} /> : null}

        {/* A workout going that isn't one of today's cards (an unplanned one, another day's): the card says it otherwise. */}
        {inProgress &&
        !(data?.kind === 'today' && data.workouts.some((w) => w.id === inProgress.workoutId)) &&
        !(data !== null && extras.some((x) => x.id === inProgress.id)) ? (
          <ResumeBanner name={inProgress.name} onPress={() => openLog(inProgress.id)} />
        ) : null}

        {banner ? (
          <Card>
            {/* A note to put away: the grey × (no "OK" link). */}
            <View style={NOTE_ROW}>
              <Text testID="auto-finish-note" style={[text('sectionHeading'), NOTE_TEXT]}>
                {banner}
              </Text>
              <CloseButton testID="auto-finish-ok" accessibilityLabel="Dismiss" onPress={dismissBanner} />
            </View>
          </Card>
        ) : null}

        {/* Audit R1: its own card, kept across restarts and never replaced by another note. */}
        {setAside && offerOpen(setAside, Date.now()) ? (
          <Card testID="set-aside-card">
            <Text testID="set-aside-note" style={[text('sectionHeading'), NOTE_TEXT]}>
              {setAsideText(setAside, Date.now())}
            </Text>
            <View style={BUTTON_ROW}>
              <Button
                title="Reopen"
                testID="set-aside-reopen"
                busy={reopening}
                onPress={() => void reopenSetAside(setAside.logId)}
              />
              <Button
                variant="secondary"
                title="Discard it"
                testID="set-aside-discard"
                disabled={reopening}
                onPress={() => void discardSetAside()}
              />
            </View>
          </Card>
        ) : null}

        {error ? (
          <Card>
            <ErrorText code={error.code}>{error.text}</ErrorText>
            <Button variant="secondary" title="Try again" onPress={() => void refresh()} busy={refreshing} />
          </Card>
        ) : null}

        {data === null && !error ? <ActivityIndicator color={palette.ink} accessibilityLabel="Loading" /> : null}

        {/* A new client with nothing planned yet: the rest day (TD3, state c) and the tiles, like any day with no plan. */}
        {data?.kind === 'first-time' ? (
          <>
            <SectionLabel>Today</SectionLabel>
            {/* Only this phone's own extra workouts here: a new client's first ones, finished or going. */}
            {extras.map((x) => (
              <ExtraCard key={x.id} extra={x} onResume={resumeLog} onView={openSummary} photo={extraPhoto(x.id, today, todayIds, extraIds, scheme)} />
            ))}
            {addedCards}
            {restShown ? (
              <RestCard
                next={null}
                today={today}
                compact={extras.length > 0}
                onLogAnyway={logUnplannedVisible(allowSwap) ? logAnyway : undefined}
              />
            ) : null}
            {unreadCard}
            <SectionLabel>Your progress</SectionLabel>
            <TodayTiles refreshKey={refreshKey} />
            {/* The coach's tasks reach a new client too (an InBody scan task before the first program). */}
            {tasksTile}
            {/* The Food card, as on every other Today (build 13 follow-up): a new client can log meals from day one. */}
            <SectionLabel>Nutrition</SectionLabel>
            <FoodCard refreshKey={refreshKey} />
            {pushCard}
          </>
        ) : null}

        {/* More than one workout today: one card each, stacked (TD4 states). */}
        {data?.kind === 'today' ? <SectionLabel>Today</SectionLabel> : null}
        {data?.kind === 'today'
          ? cards.map((card, i) => {
              if (card.kind === 'rest-next' || card.kind === 'rest-none') {
                if (!restShown) return unreadCard;
                return (
                  <RestCard
                    key={card.kind}
                    next={card.kind === 'rest-next' ? data.next : null}
                    today={today}
                    compact={card.compact === true}
                    onLogAnyway={logUnplannedVisible(allowSwap) ? logAnyway : undefined}
                  />
                );
              }
              if (card.kind === 'extra-done' || card.kind === 'extra-in-progress') {
                const x = extras.find((e) => e.id === card.id);
                return x ? <ExtraCard key={x.id} extra={x} onResume={resumeLog} onView={openSummary} photo={extraPhoto(x.id, today, todayIds, extraIds, scheme)} /> : null;
              }
              const w = data.workouts.find((x) => x.id === card.id);
              if (!w) return null;
              if (card.kind === 'coach' && coachLog) {
                return (
                  <CoachLoggingCard
                    key={w.id}
                    logId={coachLog.id}
                    me={userId}
                    name={w.name}
                    coachFirst={coachFirstName}
                    version={cardVersion}
                    onWatch={() => openLog(coachLog.id)}
                    onEnded={() => {
                      void load();
                      // The phone's own copy the coach had taken over: ask who holds it now (hand back, reclaim).
                      if (inProgress?.id === coachLog.id) void refreshFromServer();
                    }}
                  />
                );
              }
              const swapped = swaps[w.id];
              const shows = cardSwapState({ status: statuses[w.id] ?? null, swapLog: swapped ?? null, planned: planned[w.id] ?? null, scheduledOn: w.scheduledOn, today });
              if (shows === 'swap-log' && swapped) {
                return <SwapLogCard key={w.id} workout={w} swap={swapped} onOpen={resumeLog} onView={openSummary} />;
              }
              const chosen = shows === 'planned' ? planned[w.id] : undefined;
              if (chosen) {
                return (
                  <View key={w.id} testID={`swapped-pending-${w.id}`}>
                    <WorkoutCard
                      workout={w}
                      doc={null}
                      status={null}
                      progress={null}
                      starting={swapStart.starting === swapSourceKey(chosen)}
                      onStart={() => void swapStart.startSwapped(w.id, chosen, sources[w.id])}
                      onView={openSummary}
                      upNext={null}
                      chosen={views[w.id] ?? null}
                      swappedFrom={{ name: w.name, onUndo: () => void swapState.clear(w.id) }}
                      onPreview={() => previewChosen(w.id)}
                      photo={workoutPhoto(w.id, w.scheduledOn, todayIds, scheme)}
                    />
                  </View>
                );
              }
              return (
                <WorkoutCard
                  key={w.id}
                  workout={w}
                  doc={plans[w.id] ?? null}
                  status={statuses[w.id] ?? null}
                  progress={inProgress?.workoutId === w.id ? progress : null}
                  starting={starting === w.id}
                  photo={workoutPhoto(w.id, w.scheduledOn, todayIds, scheme)}
                  onStart={() => void startWorkout(w)}
                  onView={openSummary}
                  upNext={i === data.workouts.length - 1 ? upNext : null}
                  onSwap={
                    swapButtonVisible({ allowSwap: hasSwapChoice(allowSwap, alternates[w.id]), scheduledOn: w.scheduledOn, today, status: statuses[w.id] ?? null, swapped: !!swapped })
                      ? () => openSwap(w)
                      : undefined
                  }
                />
              );
            })
          : null}
        {data?.kind === 'today' ? addedCards : null}

        {/* Streak and the newest sticker, side by side under the workout (TD1). */}
        {data?.kind === 'today' ? <SectionLabel>Your progress</SectionLabel> : null}
        {data?.kind === 'today' ? <TodayTiles refreshKey={refreshKey} /> : null}

        {/* The coach's most urgent task, under the workout (TK3); gone when none is open. */}
        {data?.kind === 'today' ? tasksTile : null}

        {/* The cards below load on their own, at the same time as today's workout, each from the phone's copy first.
            The notifications banner sits under the workout card, never above it (approved Main board). */}
        {data?.kind === 'today' ? (
          <>
            <SectionLabel>Nutrition</SectionLabel>
            <FoodCard refreshKey={refreshKey} />
            {pushCard}
            <SectionLabel>Community</SectionLabel>
            <CommunityPeek units={units} refreshKey={refreshKey} />
          </>
        ) : null}
      </View>

      <SwapSheet
        visible={sheet !== null}
        plannedName={swapNow?.name ?? sheet?.planned?.name ?? null}
        starting={picking ?? (sheet?.planned && swapState.busy ? 'saving' : swapStart.starting)}
        onBuild={(name) => void buildOwn(name)}
        plannedId={swapId ? pickerExcludeId(swapId, planned[swapId] ?? null) : null}
        onPast={(logId) => void doPast(logId)}
        onCoachPlan={(plan) => void doCoachPlan(plan)}
        onClose={closeSwap}
        swappingId={swapId}
        alternates={swapId ? (alternates[swapId] ?? []) : []}
        allowAll={!sheet?.planned || allowSwap}
        onAlternate={(id) => void doAlternate(id)}
        onProgram={(id) => void doProgram(id)}
        dayTrade={{ trade: tradeOnPage, undo: dayTrade.undo, dismissUndo: dayTrade.dismissUndo }}
        chosenName={swapId ? (planned[swapId]?.name ?? null) : null}
        swaps={sheet?.swaps ?? 0}
        pickUndo={swapState.undoVisible ? { name: swapState.undoName ?? '', undo: () => void swapState.undo(), dismiss: swapState.dismissUndo } : null}
      />

      <InBodyScanSheet
        visible={scanTask !== null}
        task={scanTask ? scanTaskFor(scanTask, tasks.ticks, localToday()) : null}
        onClose={() => setScanTask(null)}
        onSaved={scanSaved.onSaved}
      />

      {/* Once, when the coach gets Sova: never over the welcome, a workout going or another sheet. */}
      <AssistantNotice clear={data?.kind === 'today' && !welcoming && !going && sheet === null && scanTask === null} />
    </Screen>
  );
}
