import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localToday, newOwnItems, shoppingWeek, type IsoDate } from '@caltracker/shared';
import { FoodCallError } from './food-items-api';
import * as api from './shopping-api';
import { canToggleRow, shoppingRows, type ShoppingItemRow, type ShoppingListRow, type ShoppingRow, type ShoppingRows } from './shopping-logic';
import { linesOf, loadShopping, openingPick, removeRecipeFromList, savedListId, shoppingErrorText, shoppingKey, updateShopping, useShoppingSnapshot, type ShoppingData } from './shopping-store';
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
  /** Takes a whole added recipe off the open list. */
  removeRecipe: (recipeId: string) => Promise<boolean>;
  createList: (name: string) => Promise<boolean>;
  renameList: (id: string, name: string) => Promise<boolean>;
  deleteList: (id: string) => Promise<boolean>;
};

const NONE: never[] = [];

/**
 * The shopping list for the week `shoppingWeek` picks: the plan's lines and the recipes the client added (worked out
 * here, never stored) with the client's ticks, and the client's own lists and items. Ticks change at once and go back if
 * the save fails. It opens on `openingPick`'s list.
 */
export function useShoppingList(): ShoppingListState {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const monday = shoppingWeek(localToday());
  const key = userId && workspaceId ? shoppingKey(userId, workspaceId) : null;
  const { data, status, offline } = useShoppingSnapshot(key);
  const [selected, setSelected] = useState<ListPick | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const lastError = useRef<string | null>(null);
  const saving = useRef(false);
  /** The list it opened on: decided once, so taking a recipe off never moves the page to another list. */
  const opened = useRef<ListPick | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!userId || !workspaceId) return;
    setError(null);
    await loadShopping(userId, workspaceId);
  }, [userId, workspaceId]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  if (data && opened.current === null) opened.current = openingPick(data);
  const lists: ShoppingListRow[] = data?.lists ?? NONE;
  const items: ShoppingItemRow[] = data?.items ?? NONE;
  const own = lists.filter((l) => l.kind === 'own');
  // A deleted (or never loaded) own list falls back to the plan list.
  const wanted = selected ?? opened.current ?? 'plan';
  const pick: ListPick = wanted === 'plan' || own.some((l) => l.id === wanted) ? wanted : 'plan';
  const listId = data ? savedListId(data, pick) : null;
  const listItems = useMemo(() => (listId ? items.filter((i) => i.list_id === listId) : []), [items, listId]);
  const rows = useMemo(() => shoppingRows(data ? linesOf(data, pick) : [], listItems), [pick, data, listItems]);
  const onList = useMemo(() => listItems.filter((i) => i.source === 'own').map((i) => i.name), [listItems]);
  const change = useCallback((f: (d: ShoppingData) => ShoppingData) => (key ? updateShopping(key, f) : undefined), [key]);
  const setItems = useCallback((f: (xs: ShoppingItemRow[]) => ShoppingItemRow[]) => change((d) => ({ ...d, items: f(d.items) })), [change]);
  const setLists = useCallback((f: (ls: ShoppingListRow[]) => ShoppingListRow[]) => change((d) => ({ ...d, lists: f(d.lists) })), [change]);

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
      lastError.current = shoppingErrorText(e);
      if (alive.current && onPage) setError(lastError.current);
      return false;
    } finally {
      saving.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);

  const listForWrite = useCallback(async (): Promise<string> => {
    if (listId) return listId;
    if (!userId || !workspaceId) throw new FoodCallError(null, false);
    const made = await api.ensurePlanList(userId, workspaceId, monday);
    setLists((ls) => (ls.some((l) => l.id === made.id) ? ls : [...ls, made]));
    return made.id;
  }, [listId, userId, workspaceId, monday, setLists]);

  const toggle = useCallback(
    async (row: ShoppingRow) => {
      if (!canToggleRow(row, saving.current)) return;
      const checked = !row.checked;
      const before = items;
      if (row.itemId) {
        setItems((xs) => xs.map((x) => (x.id === row.itemId ? { ...x, checked } : x)));
        await run(() => api.updateItem(row.itemId!, { checked }), () => setItems(() => before), true);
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
        () => setItems(() => before),
        true,
      );
    },
    [items, listId, listForWrite, run, setItems],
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
    [run, listForWrite, onList, items, setItems],
  );

  const setAmount = useCallback(
    (itemId: string, amount: string) => {
      const a = amount.trim().slice(0, 20) || null;
      return run(async () => {
        await api.updateItem(itemId, { amount: a });
        setItems((xs) => xs.map((x) => (x.id === itemId ? { ...x, amount: a } : x)));
      });
    },
    [run, setItems],
  );
  const removeItem = useCallback(
    (itemId: string) =>
      run(async () => {
        await api.deleteItem(itemId);
        setItems((xs) => xs.filter((x) => x.id !== itemId));
      }),
    [run, setItems],
  );
  const removeRecipe = useCallback(
    (recipeId: string) =>
      run(async () => {
        if (!key || !listId) throw new FoodCallError(null, false);
        await removeRecipeFromList(key, listId, recipeId);
      }),
    [run, key, listId],
  );
  const createList = useCallback(
    (name: string) =>
      run(async () => {
        if (!userId || !workspaceId) throw new FoodCallError(null, false);
        const made = await api.createList(userId, workspaceId, name);
        setLists((ls) => [...ls, made]);
        setSelected(made.id);
      }),
    [run, userId, workspaceId, setLists],
  );
  const renameList = useCallback(
    (id: string, name: string) =>
      run(async () => {
        await api.renameList(id, name);
        setLists((ls) => ls.map((l) => (l.id === id ? { ...l, name: name.trim() } : l)));
      }),
    [run, setLists],
  );
  const deleteList = useCallback(
    (id: string) =>
      run(async () => {
        await api.deleteList(id);
        change((d) => ({ ...d, lists: d.lists.filter((l) => l.id !== id), items: d.items.filter((x) => x.list_id !== id), entries: d.entries.filter((e) => e.listId !== id) }));
        setSelected('plan');
      }),
    [run, change],
  );

  return {
    monday,
    status: data ? 'ready' : status,
    offline,
    hasPlan: data?.hasPlan ?? false,
    lists: own,
    selected: pick,
    select: (l) => {
      setError(null);
      setSelected(l);
    },
    rows,
    onList,
    recipeNames: data?.recipeNames ?? NONE,
    busy,
    error,
    lastError: () => lastError.current,
    reload,
    toggle,
    addItems,
    setAmount,
    removeItem,
    removeRecipe,
    createList,
    renameList,
    deleteList,
  };
}
