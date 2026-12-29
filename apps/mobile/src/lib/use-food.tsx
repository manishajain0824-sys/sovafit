// The client's food log for every screen: the Food tab and the meal editor. The server is the truth for saved meals;
// the on-device queue (food-queue.ts) is the truth for saves and deletes still on their way, and is applied on top
// (applyFoodOps). The last loaded days and targets are kept on the phone, so the tab opens with no signal.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import {
  localDateOf,
  localToday,
  startOfWeek,
  type CoachMeal,
  type DayTargetView,
  type Feedback,
  type HistoryMeal,
  type IsoDate,
  type MacroTargets,
  type MealSearchItem,
  type WeekView,
} from '@caltracker/shared';
import { fetchCoachMealsCached, fetchGoalSource, fetchMealHistory, fetchMealsOn, fetchTargets, keepDayCopy, readFoodCache, sendFoodOp, type GoalSource } from './food-api';
import { logMealsVia } from './log-meals';
import { putAdded, type AddedFood } from './added-food';
import { createCopyMarks, copyMarksKey } from './copy-marks';
import { applyFoodOps, applySentOp, countedMeals, createDayTickets, dayAfterFailedLoad, buildDeleteOp, buildSaveOp, historySince, historyWithOps, logAgainOp, mealDaysOf, queuedInRow, whenInstant, withoutDeleted, type MealDraft, type PhotoChoice, type FoodDay, type ShownMeal, type When } from './food-logic';
import type { TargetsRead } from './kcal-card-wait';
import { createFoodQueue, type FoodOp, type FoodQueue, type LocalMealPhoto, type MealRecord } from './food-queue';
import { deletePhotoFiles, persistPhoto } from './outbox-files';
import { sendAsOutbox } from './send-as';
import { tidyNow } from './food-send';
import { useSession } from './session';
import { useCoachProfile } from './use-coach-profile';
import { fetchFeedbackState, fetchTempGoals, fetchTrainingWeek, fetchWeekPlans, readPlanCache, writePlanCache } from './week-plan-api';
import { EMPTY_PLAN_STATE, feedbackFor, foodDayTarget, foodOffline, foodWeekOf, needsCalendar, weekFeedbackOf, withPlanRead, withTrainingWeek, type PlanState } from './week-plan-logic';


type DayState = FoodDay;

type FoodState = {
  targets: MacroTargets | null;
  /**
   * N3: a day's targets from the coach's weekly plan (the base targets when no plan applies, so a client without a
   * plan sees exactly what they did before), and the day kind for the chip.
   */
  dayTarget: (day: IsoDate) => DayTargetView;
  /** N3: the Mon-Sun week holding `day` with each day's target and status; null when no plan applies that week. */
  weekOf: (day: IsoDate, today: IsoDate) => WeekView | null;
  /** N3 PR5: the praise / hint card for a day (its kcal eaten, null = not logged) or for a week; null = none to show. */
  dayFeedback: (day: IsoDate, eaten: number | null, target: number | null) => Feedback | null;
  weekFeedback: (week: WeekView) => Feedback | null;
  /** Who set the active goal (null until known, e.g. offline): the card says "Changed by you" for the client's own. */
  /** Whether the coach's targets were really read (a null `targets` alone can't tell "none" from "not read yet"). */
  targetsRead: TargetsRead;
  goalSource: GoalSource | null;
  /** The one-line confirmation after the client saved their goals (shown once on the Food tab). */
  goalNotice: string | null;
  setGoalNotice: (notice: string | null) => void;
  /** Shown meals of a day (server + queue), earliest first. Empty until loaded. */
  mealsOn: (day: IsoDate) => ShownMeal[];
  statusOf: (day: IsoDate) => DayState['status'];
  /** The offline mark: the day's meals or the temporary calorie weeks could not be read. */
  offlineOn: (day: IsoDate) => boolean;
  /** Loads a day (and the targets) from the server; the saved copy shows meanwhile. */
  loadDay: (day: IsoDate) => Promise<void>;
  /**
   * Puts a food the server just took into its day at once and reads the day again behind it. False (nothing put, no read
   * started) when the phone doesn't know the whole meal: wait for loadDay then.
   */
  putAddedFood: (day: IsoDate, added: AddedFood) => boolean;
  findMeal: (id: string) => ShownMeal | null;
  save: (before: MealRecord | null, draft: MealDraft, photo: PhotoChoice) => Promise<void>;
  remove: (meal: MealRecord) => Promise<void>;
  /** After an Undo: deletes the meal if nothing is left in it. No signal = it waits with the other unsent meals. */
  tidyMeal: (mealId: string) => Promise<void>;
  retry: (opId: string) => void;
  discard: (opId: string) => void;
  /** Saves and deletes the server refused, waiting for Retry or Discard. */
  failed: FoodOp[];
  /** The last 90 days of meals (server + queue), for search, "log again" and the strip. */
  history: HistoryMeal[];
  /** Days with at least one meal (server or queued). */
  mealDays: ReadonlySet<IsoDate>;
  /** The coach's live shared meals (the saved copy offline). */
  coachMeals: CoachMeal[];
  /** The coach's first name, null until known. */
  coachName: string | null;
  /** Logs meals like `items` in one tap, at `when` (default: now). Returns the meals queued, for Undo. */
  logMeals: (items: readonly MealSearchItem[], when?: When) => Promise<MealRecord[]>;
  loadCoachMeals: () => Promise<void>;
  /** "day|sourceMealId" of the copies already made (kept on the phone): "Copy yesterday" never offers these again. */
  copied: ReadonlySet<string>;
  /** Undo of a copy: these meals' copies are offered again. */
  unmarkCopies: (mealIds: readonly string[]) => Promise<void>;
  /** Leaves out the meals deleted on this phone (a list read before the delete still has them): Today's plan. */
  withoutDeleted: <T extends { id: string }>(meals: readonly T[]) => T[];
  /** The meals of one Logged meals row (MealSearchItem.key) that still wait to be sent. */
  queuedInRow: (rowKey: string, today: IsoDate) => string[];
  /** Sends what waits; true once none of these meals waits any more. */
  sendNow: (mealIds: readonly string[]) => Promise<boolean>;
};

const FoodContext = createContext<FoodState | null>(null);

export function FoodProvider({ children }: { children: ReactNode }) {
  const { session, workspace } = useSession();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  return me && workspaceId ? (
    <Loaded key={`${me}:${workspaceId}`} me={me} workspaceId={workspaceId}>
      {children}
    </Loaded>
  ) : (
    <FoodContext.Provider value={null}>{children}</FoodContext.Provider>
  );
}

const sortByTime = (meals: ShownMeal[]) =>
  [...meals].sort((a, b) => Date.parse(a.eatenAt) - Date.parse(b.eatenAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function localFiles(op: FoodOp): LocalMealPhoto[] {
  return op.kind === 'save' && op.localPhoto ? [op.localPhoto] : [];
}

function Loaded({ me, workspaceId, children }: { me: string; workspaceId: string; children: ReactNode }) {
  const [days, setDays] = useState<Record<IsoDate, DayState>>({});
  const daysRef = useRef(days);
  daysRef.current = days;
  const [targets, setTargets] = useState<MacroTargets | null>(null);
  const [targetsRead, setTargetsRead] = useState<TargetsRead>('unknown');
  const [goalSource, setGoalSource] = useState<GoalSource | null>(null);
  const [plan, setPlan] = useState<PlanState>(EMPTY_PLAN_STATE);
  const planRef = useRef<PlanState>(EMPTY_PLAN_STATE);
  const [tempsFailed, setTempsFailed] = useState(false);
  const [goalNotice, setGoalNotice] = useState<string | null>(null);
  const [ops, setOps] = useState<FoodOp[]>([]);
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(() => new Set());
  const [history, setHistory] = useState<HistoryMeal[]>([]);
  const [coachMeals, setCoachMeals] = useState<CoachMeal[]>([]);
  const coach = useCoachProfile();
  const coachName = coach ? (coach.name.trim().split(/\s+/)[0] ?? null) : null;
  const boxRef = useRef<FoodQueue | null>(null);
  const [copied, setCopied] = useState<ReadonlySet<string>>(() => new Set());
  const marks = useMemo(() => createCopyMarks(AsyncStorage, copyMarksKey(me, workspaceId), setCopied), [me, workspaceId]);
  useEffect(() => {
    void marks.load().catch(() => undefined);
  }, [marks]);
  const loadedDays = useRef(new Set<IsoDate>());
  // Audit 3: only the newest read of a day lands (an older, slower one could bring back a meal deleted since).
  const tickets = useRef(createDayTickets());

  const refreshDay = useCallback(
    async (day: IsoDate) => {
      const ticket = tickets.current.next(day);
      try {
        const meals = await fetchMealsOn(me, workspaceId, day);
        if (!tickets.current.isCurrent(day, ticket)) return;
        void keepDayCopy(me, workspaceId, day, meals);
        setDays((d) => ({ ...d, [day]: { meals, status: 'ready' } }));
      } catch {
        if (!tickets.current.isCurrent(day, ticket)) return;
        // Audit 11: no copy at all is "failed" (Couldn't load), not an empty day.
        setDays((d) => ({ ...d, [day]: dayAfterFailedLoad(d[day]) }));
      }
    },
    [me, workspaceId],
  );

  const refreshHistory = useCallback(async () => {
    try {
      setHistory(await fetchMealHistory(me, workspaceId, historySince(localToday())));
    } catch {
      // the saved copy stays
    }
  }, [me, workspaceId]);

  const loadCoachMeals = useCallback(async () => {
    try {
      setCoachMeals(await fetchCoachMealsCached(me, workspaceId));
    } catch {
      // offline: the last loaded list stays
    }
  }, [me, workspaceId]);

  useEffect(() => {
    const box = createFoodQueue({
      storage: AsyncStorage,
      userId: me,
      workspaceId,
      send: sendAsOutbox(me, sendFoodOp),
      onChange: setOps,
      onSent: (op) => {
        // Audit 2: into the days first, in the same render the queue drops it (no flash back, no ghost on a failed read).
        setDays((d) => applySentOp(d, op));
        if (op.kind === 'delete') setDeleted((ids) => new Set(ids).add(op.mealId));
        setHistory((h) => historyWithOps(h, [op]));
        deletePhotoFiles(localFiles(op));
        // The saved copy replaces the queued one: read its day again (and the day it moved from, if any).
        for (const day of loadedDays.current) void refreshDay(day);
        void refreshHistory();
      },
      onRemoved: (op) => deletePhotoFiles(localFiles(op)),
    });
    boxRef.current = box;
    void box.load().then(() => box.flush());
    return () => {
      box.stop();
      boxRef.current = null;
    };
  }, [me, workspaceId, refreshDay, refreshHistory]);

  // N3 weekly plan: the saved copy first, then the server; offline keeps the copy (none = no plan, today's view).
  const putPlan = useCallback(
    (change: (s: PlanState) => PlanState) => {
      const next = change(planRef.current);
      planRef.current = next;
      setPlan(next);
      void writePlanCache(me, workspaceId, next);
    },
    [me, workspaceId],
  );
  // Read once, by whichever asks first (a screen's loadDay can run before the effect below). Nothing is written before it
  // is in, so a failed read at launch can't save an empty plan over the copy.
  const savedPlan = useRef<Promise<void> | null>(null);
  const loadSavedPlan = useCallback(
    () =>
      (savedPlan.current ??= readPlanCache(me, workspaceId).then((c) => {
        planRef.current = c;
        setPlan(c);
      })),
    [me, workspaceId],
  );
  useEffect(() => void loadSavedPlan(), [loadSavedPlan]);
  const refreshPlan = useCallback(
    async (day: IsoDate) => {
      try {
        // Read together and shown together, so the day never flashes the normal goal. A failed read of either keeps its
        // saved copy and the other still lands; failed temporary weeks also show the offline mark.
        const [got, temps] = await Promise.all([
          fetchWeekPlans(me, workspaceId).catch(() => null),
          fetchTempGoals(me, workspaceId, historySince(localToday())).catch(() => null),
          loadSavedPlan(),
        ]);
        if (got || temps) putPlan((s) => withPlanRead(s, got, temps));
        setTempsFailed(temps === null);
        if (!got) return; // offline: the saved copy stays
        // Messages are independent of the plan: a failure here leaves the saved copy (and the plan above) alone.
        await fetchFeedbackState(me, workspaceId).then((feedback) => putPlan((s) => ({ ...s, feedback })), () => undefined);
        if (!needsCalendar(planRef.current)) return;
        const monday = startOfWeek(day);
        const dates = await fetchTrainingWeek(me, workspaceId, monday);
        putPlan((s) => withTrainingWeek(s, monday, dates));
      } catch {
        // offline: the saved copy stays
      }
    },
    [me, workspaceId, putPlan, loadSavedPlan],
  );

  // The saved copy first, so the tab works with no signal.
  useEffect(() => {
    let alive = true;
    void readFoodCache(me, workspaceId).then((c) => {
      if (!alive) return;
      setTargets((t) => t ?? c.targets);
      setHistory((h) => (h.length > 0 ? h : c.history));
      setCoachMeals((m) => (m.length > 0 ? m : c.coachMeals));
      setDays((d) => {
        const next = { ...d };
        for (const [day, meals] of Object.entries(c.days)) {
          // A read that already failed with no copy gets the copy now, still marked offline.
          if (!next[day]) next[day] = { meals, status: 'loading' };
          else if (next[day].status === 'failed') next[day] = { meals, status: 'offline' };
        }
        return next;
      });
    });
    return () => {
      alive = false;
    };
  }, [me, workspaceId]);

  // Back in the app: send what is waiting.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void boxRef.current?.flush();
    });
    return () => sub.remove();
  }, []);

  const loadDay = useCallback(
    async (day: IsoDate) => {
      loadedDays.current.add(day);
      void boxRef.current?.flush();
      await Promise.all([
        refreshDay(day),
        fetchTargets(me, workspaceId)
          .then((t) => {
            setTargets(t);
            setTargetsRead('read');
          })
          // A failed read keeps what was read before; with nothing read, the card must not say "no targets".
          .catch(() => setTargetsRead((s) => (s === 'read' ? s : 'failed'))),
        fetchGoalSource(me, workspaceId)
          .then(setGoalSource)
          .catch(() => undefined),
        refreshHistory(),
        loadCoachMeals(),
        refreshPlan(day),
      ]);
    },
    [me, workspaceId, refreshDay, refreshHistory, loadCoachMeals, refreshPlan],
  );

  const putAddedFood = useCallback(
    // Its read takes a newer ticket, so one that started before the add can't take the food out again.
    (day: IsoDate, added: AddedFood) => putAdded({ days: daysRef.current, setDays, loadDay }, day, added),
    [loadDay],
  );

  const value = useMemo<FoodState>(() => {
    const server = Object.values(days).flatMap((d) => d.meals);
    const shown = applyFoodOps(server, ops);
    // The meal screen still finds an emptied meal; every list and count leaves it out (audit 1, MJ 19 Dec).
    const byId = new Map(shown.map((m) => [m.id, m]));
    const counted = countedMeals(shown);
    const emptyIds = new Set(shown.filter((m) => !counted.includes(m)).map((m) => m.id));
    const shownHistory = historyWithOps(history, ops);
    return {
      dayTarget: (day) => foodDayTarget(targets, plan, day),
      dayFeedback: (day, eaten, target) => feedbackFor(plan, 'day', [{ eaten, target }], day),
      weekFeedback: (week) => weekFeedbackOf(plan, week),
      weekOf: (day, today) => foodWeekOf({ targets, plan, history: shownHistory, shown: counted, day, today, knownFrom: historySince(today) }),
      history: shownHistory,
      mealDays: mealDaysOf([...shownHistory.filter((m) => !m.empty && !emptyIds.has(m.id)), ...counted]),
      coachMeals,
      coachName,
      loadCoachMeals,
      copied,
      unmarkCopies: (ids) => marks.removeMeals(ids),
      withoutDeleted: (meals) => withoutDeleted(meals, ops, deleted),
      queuedInRow: (rowKey, today) => queuedInRow(ops, rowKey, today),
      async sendNow(ids) {
        const box = boxRef.current;
        if (!box) return false;
        await box.flush();
        return !box.items().some((o) => o.kind === 'save' && ids.includes(o.meal.id));
      },
      async logMeals(items, when) {
        const box = boxRef.current;
        if (!box) return [];
        const out = await logMealsVia({ marks, enqueue: (op) => box.enqueue(op) }, items, (item) => {
          const now = new Date();
          const at = when ? whenInstant(when) : now;
          return logAgainOp(item, { opId: randomUUID(), mealId: randomUUID(), userId: me, workspaceId, now: now.toISOString() }, when?.day ?? localDateOf(now), at);
        });
        void box.flush();
        return out;
      },
      targets,
      targetsRead,
      goalSource,
      goalNotice,
      setGoalNotice,
      mealsOn: (day) => sortByTime(counted.filter((m) => m.eatenOn === day)),
      statusOf: (day) => days[day]?.status ?? 'loading',
      offlineOn: (day) => foodOffline(days[day]?.status ?? 'loading', tempsFailed),
      loadDay,
      putAddedFood,
      findMeal: (id) => byId.get(id) ?? null,
      failed: ops.filter((o) => o.state === 'failed'),
      async save(before, draft, photo) {
        const box = boxRef.current;
        if (!box) return;
        // Move a new photo out of the cache so it survives until there is signal.
        let choice = photo;
        if (photo.kind === 'new') {
          try {
            const kept = await persistPhoto(photo.local);
            choice = { ...photo, local: { ...kept, ext: photo.local.ext } };
          } catch {
            // keep the cache copy: better than not saving
          }
        }
        const op = buildSaveOp(before, draft, choice, { opId: randomUUID(), mealId: randomUUID(), userId: me, workspaceId, now: new Date().toISOString() });
        await box.enqueue(op);
        void box.flush();
      },
      async remove(meal) {
        const box = boxRef.current;
        if (!box) return;
        await box.enqueue(buildDeleteOp(meal, randomUUID(), new Date().toISOString()));
        // Deleting a copied meal offers that copy again.
        await marks.removeMeals([meal.id]).catch(() => undefined);
        void box.flush();
      },
      async tidyMeal(mealId) {
        const op: FoodOp = { opId: randomUUID(), createdAt: new Date().toISOString(), state: 'sending', kind: 'tidy', mealId, dropPaths: [] };
        // Straight away, with the queue's own rule: only while this queue's writer is the one signed in.
        await tidyNow({ send: sendAsOutbox(me, sendFoodOp), enqueue: (o) => boxRef.current?.enqueue(o) }, op);
      },
      retry: (opId) => void boxRef.current?.retry(opId),
      discard: (opId) => void boxRef.current?.remove(opId),
    };
  }, [days, ops, deleted, targets, targetsRead, plan, goalSource, goalNotice, loadDay, putAddedFood, me, workspaceId, history, coachMeals, coachName, loadCoachMeals, copied, marks]);

  return <FoodContext.Provider value={value}>{children}</FoodContext.Provider>;
}

/** Null while there is no coach (the Food tab does not exist then). */
export function useFood(): FoodState | null {
  return useContext(FoodContext);
}
