import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localToday, mergeShoppingLines, newOwnItems, planShoppingLines, shoppingWeek, type IsoDate, type ShoppingLine } from '@caltracker/shared';
import { FoodCallError } from './food-items-api';
import { fetchRecipeBook } from './meal-plan-api';
import * as api from './shopping-api';
import { canToggleRow, shoppingRows, shoppingSources, weekShoppingMeals, type ShoppingItemRow, type ShoppingListRow, type ShoppingRow, type ShoppingRows } from './shopping-logic';
import { useSession } from './session';

/** 'plan' is the week's list from the meal plan; anything else is an own list's id. */
// eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents -- 'plan' documents the special value next to the list ids.
export type ListPick = 'plan' | string;

export type ShoppingListState = {
  monday: IsoDate;
  status: 'loading' | 'ready' | 'offline' | 'failed';
  /** The last read failed for want of a signal while something was already shown. */
  offline: boolean;
  /** The week has a meal plan. */
  hasPlan: boolean;
  lists: ShoppingListRow[];
  selected: ListPick;
  select: (l: ListPick) => void;
  rows: ShoppingRows;
  /** Names on the selected list (to mark Add items chips as added). */
  onList: string[];
  /** Ingredient names of the week's recipes ("From your recipes"). */
  recipeNames: string[];
  busy: boolean;
  /** The last failed change, shown under the list chips. */
  error: string | null;
  /** The text of the last failed change (for the sheet that made it). */
  lastError: () => string | null;
  reload: () => Promise<void>;
  toggle: (row: ShoppingRow) => Promise<void>;
  /** How many new rows were saved (names already on the list are skipped), or false when the save failed. */
  addItems: (names: string[]) => Promise<number | false>;
  setAmount: (itemId: string, amount: string) => Promise<boolean>;
  removeItem: (itemId: string) => Promise<boolean>;
  createList: (name: string) => Promise<boolean>;
  renameList: (id: string, name: string) => Promise<boolean>;
  deleteList: (id: string) => Promise<boolean>;
};

const errorText = (e: unknown): string =>
  e instanceof FoodCallError && e.noSignal ? 'No signal. Try again when you are back online.' : e instanceof FoodCallError && e.code === '54000' ? 'That is the most a list or the lists can hold (200 items, 20 lists).' : "Couldn't save that change. Please try again.";

/**
 * The shopping list for the week `shoppingWeek` picks: the plan's lines (worked out here, never stored) with the client's
 * ticks, and the client's own lists and items. Ticks change at once and go back if the save fails.
 */
export function useShoppingList(): ShoppingListState {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const monday = shoppingWeek(localToday());
  const [status, setStatus] = useState<ShoppingListState['status']>('loading');
  const [offline, setOffline] = useState(false);
  const [hasPlan, setHasPlan] = useState(false);
  const [lines, setLines] = useState<ShoppingLine[]>([]);
  const [recipeNames, setRecipeNames] = useState<string[]>([]);
  const [lists, setLists] = useState<ShoppingListRow[]>([]);
  const [items, setItems] = useState<ShoppingItemRow[]>([]);
  const [selected, setSelected] = useState<ListPick>('plan');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const loaded = useRef(false);
  const lastError = useRef<string | null>(null);
  const saving = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!userId || !workspaceId) return;
    setError(null);
    try {
      const [plan, mine] = await Promise.all([api.fetchWeekPlan(userId, workspaceId, monday), api.fetchMyLists(userId, workspaceId, monday)]);
      let merged: ShoppingLine[] = [];
      let names: string[] = [];
      if (plan) {
        const picks = plan.choices.some((c) => c.kind === 'pick');
        const book = picks ? await fetchRecipeBook(plan.assignment.id) : [];
        const days = weekShoppingMeals(plan, monday, book);
        const src = shoppingSources(days);
        const { recipes, coachMeals } = await api.fetchShoppingSources(src.versionIds, src.coachMealIds);
        merged = mergeShoppingLines(planShoppingLines(days, recipes, coachMeals));
        names = Object.values(recipes).flatMap((r) => r.ingredients.map((i) => i.name));
      }
      if (!alive.current) return;
      loaded.current = true;
      setHasPlan(plan !== null);
      setLines(merged);
      setRecipeNames(names);
      setLists(mine.lists);
      setItems(mine.items);
      setOffline(false);
      setStatus('ready');
    } catch (e) {
      if (!alive.current) return;
      const off = e instanceof FoodCallError && e.noSignal;
      if (loaded.current) setOffline(off);
      else setStatus(off ? 'offline' : 'failed');
    }
  }, [userId, workspaceId, monday]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const planList = lists.find((l) => l.kind === 'plan' && l.week_start === monday) ?? null;
  const own = lists.filter((l) => l.kind === 'own');
  // A deleted (or never loaded) own list falls back to the plan list.
  const pick: ListPick = selected === 'plan' || own.some((l) => l.id === selected) ? selected : 'plan';
  const listId = pick === 'plan' ? (planList?.id ?? null) : pick;
  const listItems = useMemo(() => (listId ? items.filter((i) => i.list_id === listId) : []), [items, listId]);
  const rows = useMemo(() => shoppingRows(pick === 'plan' ? lines : [], listItems), [pick, lines, listItems]);
  const onList = useMemo(() => listItems.filter((i) => i.source === 'own').map((i) => i.name), [listItems]);

  /** Runs one change; on failure puts back what `undo` restores and shows the error. */
  const run = useCallback(async (call: () => Promise<void>, undo?: () => void, onPage = false): Promise<boolean> => {
    setBusy(true);
    saving.current = true;
    setError(null);
    lastError.current = null;
    try {
      await call();
      return true;
    } catch (e) {
      undo?.();
      lastError.current = errorText(e);
      if (alive.current && onPage) setError(lastError.current);
      return false;
    } finally {
      saving.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);

  const listForWrite = useCallback(async (): Promise<string> => {
    if (pick !== 'plan') return pick;
    if (planList) return planList.id;
    if (!userId || !workspaceId) throw new FoodCallError(null, false);
    const made = await api.ensurePlanList(userId, workspaceId, monday);
    setLists((ls) => (ls.some((l) => l.id === made.id) ? ls : [...ls, made]));
    return made.id;
  }, [pick, planList, userId, workspaceId, monday]);

  const toggle = useCallback(
    async (row: ShoppingRow) => {
      if (!canToggleRow(row, saving.current)) return;
      const checked = !row.checked;
      const before = items;
      if (row.itemId) {
        setItems((xs) => xs.map((x) => (x.id === row.itemId ? { ...x, checked } : x)));
        await run(() => api.updateItem(row.itemId!, { checked }), () => setItems(before), true);
        return;
      }
      if (!row.planKey) return;
      const temp: ShoppingItemRow = { id: `temp:${row.planKey}`, list_id: listId ?? 'temp', source: 'plan', name: row.name, amount: null, plan_key: row.planKey, checked, created_at: new Date().toISOString() };
      setItems((xs) => [...xs, temp]);
      await run(
        async () => {
          const id = await listForWrite();
          const saved = await api.tickPlanLine(id, row.planKey!, row.name.slice(0, 80), checked);
          setItems((xs) => [...xs.filter((x) => x.id !== temp.id && !(x.list_id === id && x.plan_key === saved.plan_key)), saved]);
        },
        () => setItems(before),
        true,
      );
    },
    [items, listId, listForWrite, run],
  );

  const addItems = useCallback(
    async (names: string[]): Promise<number | false> => {
      let count = 0;
      const ok = await run(async () => {
        const id = await listForWrite();
        const rowsToAdd = newOwnItems(names, onList, id, items.filter((i) => i.list_id === id).length);
        if (rowsToAdd.length === 0) return;
        const saved = await api.addOwnItems(rowsToAdd);
        count = saved.length;
        setItems((xs) => [...xs, ...saved]);
      });
      return ok ? count : false;
    },
    [run, listForWrite, onList, items],
  );

  const setAmount = useCallback(
    (itemId: string, amount: string) => {
      const a = amount.trim().slice(0, 20) || null;
      return run(async () => {
        await api.updateItem(itemId, { amount: a });
        setItems((xs) => xs.map((x) => (x.id === itemId ? { ...x, amount: a } : x)));
      });
    },
    [run],
  );
  const removeItem = useCallback(
    (itemId: string) =>
      run(async () => {
        await api.deleteItem(itemId);
        setItems((xs) => xs.filter((x) => x.id !== itemId));
      }),
    [run],
  );
  const createList = useCallback(
    (name: string) =>
      run(async () => {
        if (!userId || !workspaceId) throw new FoodCallError(null, false);
        const made = await api.createList(userId, workspaceId, name);
        setLists((ls) => [...ls, made]);
        setSelected(made.id);
      }),
    [run, userId, workspaceId],
  );
  const renameList = useCallback(
    (id: string, name: string) =>
      run(async () => {
        await api.renameList(id, name);
        setLists((ls) => ls.map((l) => (l.id === id ? { ...l, name: name.trim() } : l)));
      }),
    [run],
  );
  const deleteList = useCallback(
    (id: string) =>
      run(async () => {
        await api.deleteList(id);
        setLists((ls) => ls.filter((l) => l.id !== id));
        setItems((xs) => xs.filter((x) => x.list_id !== id));
        setSelected('plan');
      }),
    [run],
  );

  return {
    monday,
    status,
    offline,
    hasPlan,
    lists: own,
    selected: pick,
    select: (l) => {
      setError(null);
      setSelected(l);
    },
    rows,
    onList,
    recipeNames,
    busy,
    error,
    lastError: () => lastError.current,
    reload,
    toggle,
    addItems,
    setAmount,
    removeItem,
    createList,
    renameList,
    deleteList,
  };
}
