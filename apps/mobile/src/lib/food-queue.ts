// Meal saves and deletes written on the phone, kept until the server has them. The same rules as the message outbox
// (outbox.ts): the phone's copy is the truth until a send succeeds, no signal retries with backoff (5 s, 15 s, 60 s,
// then 300 s), and the queue survives a restart in AsyncStorage (injected, so tests use a map).
//
// Why a repeat is safe: a meal's id is made on the phone. A new meal's save inserts, and when the row is already there
// (an earlier try that never heard back) it updates instead; a delete of a meal that is already gone deletes nothing.
// Operations go oldest first, so "save, edit, delete" on the same meal lands in that order.
//
// An edit's save (`edit`) only updates. The one exception: while the meal's first save is still unsent, an edit is
// queued without the mark, so it can create the meal if that first save is discarded; once a save is in, the meal's
// later saves are edits.
//
// States: 'sending' retries on its own; 'failed' (the server refused, or a photo would not upload) waits for Retry or
// Discard on the Food screen.
import type { IsoDate, LabelFields, LabelKey, MealMacros, MealPhotoExt, NutrientSum } from '@caltracker/shared';
import { OUTBOX_BACKOFF_MS, OutboxSendError, type OutboxPhoto, type SendFailure } from './outbox';
import type { KeyValueStorage } from './log-store';

/** Where a meal's photo lives on the server, and its size. */
export type StoredPhoto = { path: string; thumbPath: string; width: number; height: number };

/** A meal as the phone writes it (the database fills client_id from the session). */
export type MealRecord = {
  id: string;
  workspaceId: string;
  eatenAt: string;
  eatenOn: IsoDate;
  name: string | null;
  note: string;
  macros: MealMacros;
  /** Optional label numbers typed on Type calories (only the typed ones); left out of the save when absent, so a stored value is never cleared. */
  label?: LabelFields;
  /** Label numbers an edit took off because they no longer fit: sent as empty, so the stored ones are cleared too. */
  labelOff?: LabelKey[];
  photo: StoredPhoto | null;
  /** The coach meal this was logged from (its numbers are copied, never referenced). */
  coachMealId: string | null;
  /**
   * Whether foods are attached (read with the meal). false = a plain meal (also every meal still queued on the phone), so
   * Edit never waits for the foods list; true or missing (an older cached copy) = wait until the foods are read.
   */
  hasItems?: boolean;
  /** The attached foods' names in order (for the meal's line on the Food tab); missing on an older cached copy. */
  foodNames?: string[];
  /**
   * The meal the client logged it as (stored by the database). Missing on a meal read before this field existed, or queued
   * by an older app: left out of the save then, so a stored value is never cleared.
   */
  mealType?: StoredMealType | null;
  /** Each food's kcal, same order as foodNames (null = unknown); missing on an older cached copy. */
  foodKcals?: (number | null)[];
  /** The five label numbers as read with the meal (its foods added up, or the typed ones). Never sent; missing on an older cached copy. */
  nutrients?: NutrientSum;
};

export type StoredMealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const asStoredMealType = (v: string | null | undefined): StoredMealType | null =>
  v === 'breakfast' || v === 'lunch' || v === 'dinner' || v === 'snack' ? v : null;

/** A photo still on the phone, waiting to be uploaded to `meal.photo`'s paths. */
export type LocalMealPhoto = OutboxPhoto & { ext: MealPhotoExt };

type Base = { opId: string; createdAt: string; state: 'sending' | 'failed'; error?: string | undefined };
export type FoodOp =
  | (Base & { kind: 'save'; meal: MealRecord; localPhoto: LocalMealPhoto | null; dropPaths: string[]; edit?: boolean })
  | (Base & { kind: 'delete'; mealId: string; dropPaths: string[] })
  /** Undo took a food out: the meal goes too, but only if nothing is left in it (checked by the server, not here). An app
   * version that does not know this kind drops it, so it can never become a plain delete. */
  | (Base & { kind: 'tidy'; mealId: string; dropPaths: string[] });

export const foodQueueKey = (userId: string, workspaceId: string) => `caltracker.foodQueue.${userId}.${workspaceId}`;

export type FoodQueue = {
  load(): Promise<FoodOp[]>;
  items(): FoodOp[];
  enqueue(op: FoodOp): Promise<void>;
  flush(): Promise<void>;
  retry(opId: string): Promise<void>;
  /** Discards a failed operation (it will never be sent). */
  remove(opId: string): Promise<void>;
  stop(): void;
};

export type FoodQueueDeps = {
  storage: KeyValueStorage;
  userId: string;
  workspaceId: string;
  /** Sends one operation. Throws OutboxSendError. Resolves once the server has it. */
  send: (op: FoodOp) => Promise<void>;
  onChange?: (items: FoodOp[]) => void;
  onSent?: (op: FoodOp) => void;
  onRemoved?: (op: FoodOp) => void;
  schedule?: (fn: () => void, ms: number) => () => void;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function isOp(e: unknown): e is FoodOp {
  if (!isObj(e) || typeof e.opId !== 'string' || typeof e.createdAt !== 'string') return false;
  if (e.state !== 'sending' && e.state !== 'failed') return false;
  if (!Array.isArray(e.dropPaths)) return false;
  if (e.kind === 'delete' || e.kind === 'tidy') return typeof e.mealId === 'string';
  if (e.kind !== 'save' || !isObj(e.meal)) return false;
  const m = e.meal;
  return typeof m.id === 'string' && typeof m.workspaceId === 'string' && typeof m.eatenAt === 'string' && typeof m.eatenOn === 'string' && isObj(m.macros);
}

/** A save queued by an app version before coach meals has no coachMealId: it reads as not linked. */
function withDefaults(op: FoodOp): FoodOp {
  if (op.kind !== 'save') return op;
  const link: unknown = (op.meal as { coachMealId?: unknown }).coachMealId;
  return { ...op, meal: { ...op.meal, coachMealId: typeof link === 'string' ? link : null } };
}

export function parseFoodQueue(raw: string | null): FoodOp[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter(isOp).map(withDefaults) : [];
  } catch {
    return [];
  }
}

export function createFoodQueue(deps: FoodQueueDeps): FoodQueue {
  const { storage, send } = deps;
  const key = foodQueueKey(deps.userId, deps.workspaceId);
  const schedule =
    deps.schedule ??
    ((fn, ms) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    });
  let list: FoodOp[] = [];
  let loaded = false;
  let stopped = false;
  let running: Promise<void> | null = null;
  let again = false;
  let failures = 0;
  let cancelTimer: (() => void) | null = null;

  // Writes run one after another, each building its new list from the list as it is when its turn comes. Otherwise a save
  // finishing while a new meal is still being written would write back a list without that meal (a silent loss).
  let chain: Promise<void> = Promise.resolve();
  function persist(update: (l: FoodOp[]) => FoodOp[], beforeChange?: () => void): Promise<void> {
    const p = chain.then(async () => {
      const next = update(list);
      // Storage first, memory after: if the phone cannot write, nothing changed in memory either, so a "try again" cannot
      // leave a ghost operation behind that later sends a second copy of the same meal.
      await storage.setItem(key, JSON.stringify(next));
      list = next;
      // Same tick as onChange, so the store applies a sent op and drops it from the queue in one render (audit 2).
      try {
        beforeChange?.();
      } catch {
        // the store's own problem: the queue still moves on
      }
      deps.onChange?.(list);
    });
    chain = p.catch(() => undefined);
    return p;
  }

  async function load(): Promise<FoodOp[]> {
    list = parseFoodQueue(await storage.getItem(key));
    loaded = true;
    deps.onChange?.(list);
    return list;
  }

  function armRetry() {
    cancelTimer?.();
    const ms = OUTBOX_BACKOFF_MS[Math.min(failures, OUTBOX_BACKOFF_MS.length - 1)];
    failures += 1;
    cancelTimer = schedule(() => {
      cancelTimer = null;
      void flush();
    }, ms);
  }

  async function run(): Promise<void> {
    if (!loaded) await load();
    for (;;) {
      if (stopped) return;
      // Strictly in order: a failed operation holds back later ones on the same meal, so an edit never lands
      // before the save it edits. Operations on other meals still go.
      const blocked = new Set(list.filter((o) => o.state === 'failed').map(mealOf));
      const next = list.find((o) => o.state === 'sending' && !blocked.has(mealOf(o)));
      if (!next) {
        failures = 0;
        return;
      }
      try {
        await send(next);
      } catch (e) {
        if (stopped) return;
        const kind: SendFailure = e instanceof OutboxSendError ? e.kind : 'refused';
        if (kind === 'network') {
          armRetry();
          return;
        }
        const message = e instanceof Error ? e.message : "Couldn't save. Please try again.";
        await persist((l) => l.map((o) => (o.opId === next.opId ? { ...o, state: 'failed' as const, error: message } : o)));
        continue;
      }
      if (stopped) return;
      failures = 0;
      cancelTimer?.();
      cancelTimer = null;
      await persist((l) => l.filter((o) => o.opId !== next.opId), () => deps.onSent?.(next));
      // The meal is in now: its saves still waiting are edits. After the line above, so none can be queued in between.
      const waiting = (o: FoodOp) => next.kind === 'save' && o.kind === 'save' && o.meal.id === next.meal.id && !o.edit;
      if (list.some(waiting)) await persist((l) => l.map((o) => (waiting(o) ? { ...o, edit: true } : o)));
    }
  }

  function flush(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await run();
        } while (again && !stopped);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return {
    load,
    items: () => list,
    async enqueue(op) {
      if (!loaded) await load();
      await persist((l) => {
        if (l.some((o) => o.opId === op.opId)) return l;
        const unsentFirst = op.kind === 'save' && l.some((o) => o.kind === 'save' && !o.edit && o.meal.id === op.meal.id);
        return [...l, unsentFirst ? { ...op, edit: false } : op];
      });
    },
    flush,
    async retry(opId) {
      if (!loaded) await load();
      const target = list.find((o) => o.opId === opId);
      if (!target || target.state !== 'failed') return;
      await persist((l) => l.map((o) => (o.opId === opId ? { ...o, state: 'sending' as const, error: undefined } : o)));
      await flush();
    },
    async remove(opId) {
      if (!loaded) await load();
      const target = list.find((o) => o.opId === opId);
      if (!target || target.state !== 'failed') return;
      await persist((l) => l.filter((o) => o.opId !== opId));
      deps.onRemoved?.(target);
    },
    stop() {
      stopped = true;
      cancelTimer?.();
      cancelTimer = null;
    },
  };
}

/** The meal an operation is about. */
export const mealOf = (op: FoodOp): string => (op.kind === 'save' ? op.meal.id : op.mealId);
