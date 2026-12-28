import { randomUUID } from 'expo-crypto';
import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localToday, startOfWeek, addDays, type IsoDate } from '@caltracker/shared';
import { FoodCallError } from './food-items-api';
import { tapHaptic } from './log-notifications';
import { clearPlanChoice, fetchEatenRows, fetchPlanData, fetchRecipeBook, logPlannedItem, swapPlannedItem } from './meal-plan-api';
import { dayView, logBlockReason, planErrorText, type BookRecipe, type DayView, type EatenRow, type PlanData } from './meal-plan-logic';
import { useSession } from './session';
import { useFood } from './use-food';

export type MealPlanState = {
  /** Null while loading, with no plan for the day, or offline with nothing read yet. */
  data: PlanData | null;
  view: DayView | null;
  eaten: EatenRow[];
  status: 'loading' | 'ready' | 'offline' | 'failed';
  today: IsoDate;
  reload: () => Promise<void>;
  /** The item being logged or swapped right now (its buttons wait), and the last failure's text. */
  busy: string | null;
  error: string | null;
  clearError: () => void;
  /** Logs the slot's choice or planned meal (today or past). `itemId`: the chosen meal's id, the pick item's id or a planned item. */
  log: (slot: string, itemId: string) => Promise<boolean>;
  /** Saves the swap for this day and slot (any day of the plan); nothing is logged. */
  swap: (slot: string, itemId: string) => Promise<boolean>;
  /** Undo: back to the planned meal (or an empty pick slot). */
  undo: (slot: string) => Promise<boolean>;
  /** My recipe book, read when a pick choice needs the recipes' names (empty until then). */
  book: BookRecipe[];
};

/**
 * The meal plan for one day (and the coach's day changes for its week). Loads each time the screen is shown. Log
 * sends a fixed meal id per tap target, so a second tap after a dropped signal never logs twice. Swap and Undo only save or
 * clear the choice.
 */
export function useMealPlan(day: IsoDate): MealPlanState {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const food = useFood();
  const loadFoodDay = food?.loadDay;
  const [data, setData] = useState<PlanData | null>(null);
  const [read, setEaten] = useState<EatenRow[]>([]);
  // A meal deleted here leaves the plan at once, not at the next read.
  const hideDeleted = food?.withoutDeleted;
  const eaten = useMemo(() => hideDeleted?.(read) ?? read, [hideDeleted, read]);
  const [status, setStatus] = useState<MealPlanState['status']>('loading');
  const [book, setBook] = useState<BookRecipe[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A failed save's error belongs to its day: a new day starts without it (PR 714 review).
  const [errorDay, setErrorDay] = useState(day);
  if (errorDay !== day) {
    setErrorDay(day);
    setError(null);
  }
  const ids = useRef(new Map<string, string>());
  const alive = useRef(true);
  const today = localToday();
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const monday = startOfWeek(day);
  const reload = useCallback(async () => {
    if (!userId || !workspaceId) return;
    // A reload (coming back to the screen, pull to refresh) starts fresh: the last failure's error goes.
    setError(null);
    try {
      const [plan, rows] = await Promise.all([fetchPlanData(userId, workspaceId, day, monday, addDays(monday, 6)), fetchEatenRows(userId, workspaceId, day)]);
      if (!alive.current) return;
      setData(plan);
      setEaten(rows);
      setStatus('ready');
    } catch (e) {
      if (alive.current) setStatus(e instanceof FoodCallError && e.noSignal ? 'offline' : 'failed');
    }
  }, [userId, workspaceId, day, monday]);
  // A day with picks shows their names: read the recipe book once the plan says so.
  const assignmentId = data?.assignment.id ?? null;
  const hasPicks = data?.choices.some((c) => c.kind === 'pick') ?? false;
  useEffect(() => {
    if (!assignmentId || !hasPicks) return;
    void fetchRecipeBook(assignmentId).then((b) => alive.current && setBook(b), () => undefined);
  }, [assignmentId, hasPicks, data]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const view = useMemo(() => (data ? dayView(data, day, today, eaten) : null), [data, day, today, eaten]);

  const run = useCallback(
    async (key: string, call: (mealId: string) => Promise<void>, logs: boolean): Promise<boolean> => {
      // "Log this" never logs ahead of its day (the buttons say so; this is the backstop). Swap, Pick and Undo work on any day.
      if (busy || (logs && logBlockReason(day, today))) return false;
      // Try again repeats the first try's meal id, so a save that did land is not made twice. Not once that meal was deleted
      // here: under its old id the plan would go on hiding the new one, and "Log this" would be offered again.
      // Per plan and day: the same meal can be in the plan on another day too, and that one is a meal of its own.
      const idKey = `${assignmentId}:${day}:${key}`;
      const kept = ids.current.get(idKey);
      const mealId = kept && (hideDeleted?.([{ id: kept }]).length ?? 1) > 0 ? kept : randomUUID();
      ids.current.set(idKey, mealId);
      setBusy(key);
      setError(null);
      try {
        await call(mealId);
        ids.current.delete(idKey);
        if (logs) tapHaptic();
        await Promise.all([reload(), logs ? loadFoodDay?.(day) : undefined]);
        return true;
      } catch (e) {
        if (alive.current) setError(e instanceof FoodCallError ? planErrorText(e.code, e.noSignal) : planErrorText(null, false));
        return false;
      } finally {
        if (alive.current) setBusy(null);
      }
    },
    [busy, reload, loadFoodDay, hideDeleted, assignmentId, day, today],
  );

  const log = useCallback(
    (slot: string, itemId: string) => (data ? run(`log:${slot}:${itemId}`, (mealId) => logPlannedItem({ mealId, assignmentId: data.assignment.id, day, itemId, slot }), true) : Promise.resolve(false)),
    [data, run, day],
  );
  const swap = useCallback(
    (slot: string, itemId: string) => (data ? run(`swap:${slot}:${itemId}`, () => swapPlannedItem({ assignmentId: data.assignment.id, day, slot, itemId }), false) : Promise.resolve(false)),
    [data, run, day],
  );
  const undo = useCallback(
    (slot: string) => (data ? run(`undo:${slot}`, () => clearPlanChoice({ assignmentId: data.assignment.id, day, slot }), false) : Promise.resolve(false)),
    [data, run, day],
  );

  return { data, view, eaten, status, today, reload, busy, error, clearError: () => setError(null), log, swap, undo, book };
}
