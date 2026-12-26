import type { HiddenItem, HiddenKind } from '@caltracker/shared';

/**
 * The rows removed from the Food lists (hidden_food_items), as the Add food sheet holds them. A Remove or Undo shows at
 * once and is written behind it, one write at a time per row. Reads never undo a change made while they were on their
 * way. No React and no Supabase here, so the ordering is unit tested.
 */
export type HiddenMarksState = { items: HiddenItem[]; /** The first read has landed or failed: the lists may be drawn. */ ready: boolean };

type MarkRef = { kind: HiddenKind; key: string };
type Row = { ref: MarkRef; now: HiddenItem | null; server: HiddenItem | null; change: number; writing: number; chain: Promise<void> };

/** done: saved. replaced: a newer change of the same row took over. failed: not saved, and the row is as it was before. */
export type MarkResult = { kind: 'done' } | { kind: 'replaced' } | { kind: 'failed'; error: unknown };

export type HiddenMarks = {
  load(): Promise<void>;
  /** `prepare` runs before the write and may give a later mark (a meal that had to be sent first). */
  hide(item: HiddenItem, prepare?: () => Promise<HiddenItem>): Promise<MarkResult>;
  show(ref: MarkRef): Promise<MarkResult>;
};

/** How long the lists wait for the first read before they are drawn without it. */
export const MARKS_WAIT_MS = 4000;

export function createHiddenMarks(deps: {
  /** Null when it could not be read. */
  read: () => Promise<HiddenItem[] | null>;
  hide: (item: HiddenItem) => Promise<void>;
  show: (ref: MarkRef) => Promise<void>;
  onChange: (state: HiddenMarksState) => void;
  /** Waited for before a read starts (writes of another page); the lists' own wait starts after it. */
  before?: () => Promise<void>;
  waitMs?: number;
}): HiddenMarks {
  const rows = new Map<string, Row>();
  let ready = false;
  // Counts every change and every finished write: a read only speaks for rows untouched since it started.
  let clock = 0;
  let reads = 0;
  const id = (r: MarkRef) => `${r.kind}|${r.key}`;
  const emit = () => deps.onChange({ items: [...rows.values()].flatMap((r) => (r.now ? [r.now] : [])), ready });

  function rowOf(ref: MarkRef): Row {
    const found = rows.get(id(ref));
    if (found) return found;
    const row: Row = { ref: { kind: ref.kind, key: ref.key }, now: null, server: null, change: 0, writing: 0, chain: Promise.resolve() };
    rows.set(id(ref), row);
    return row;
  }

  function change(ref: MarkRef, next: HiddenItem | null, prepare?: () => Promise<HiddenItem>): Promise<MarkResult> {
    const row = rowOf(ref);
    const mine = (clock += 1);
    row.change = mine;
    row.now = next;
    row.writing += 1;
    emit();
    const run = async (): Promise<MarkResult> => {
      // Only the newest change of a row is worth writing.
      if (row.change !== mine) return { kind: 'replaced' };
      let item = next;
      try {
        if (prepare) {
          item = await prepare();
          if (row.change !== mine) return { kind: 'replaced' };
          row.now = item;
          emit();
        }
        if (item) await deps.hide(item);
        else await deps.show(row.ref);
        row.server = item;
        return row.change === mine ? { kind: 'done' } : { kind: 'replaced' };
      } catch (error) {
        if (row.change !== mine) return { kind: 'replaced' };
        row.now = row.server;
        emit();
        return { kind: 'failed', error };
      }
    };
    const result = row.chain.then(run).finally(() => {
      row.writing -= 1;
      if (row.change === mine) row.change = clock += 1;
    });
    row.chain = result.then(() => undefined);
    return result;
  }

  return {
    async load() {
      if (deps.before) await deps.before();
      const startedAt = clock;
      const read = (reads += 1);
      const open = () => {
        if (ready) return;
        ready = true;
        emit();
      };
      const timer = setTimeout(open, deps.waitMs ?? MARKS_WAIT_MS);
      const got = await deps.read().catch(() => null);
      clearTimeout(timer);
      // A newer read has the say; a failed one leaves what is known.
      if (got && read === reads) {
        const byId = new Map(got.map((m) => [id(m), m]));
        for (const m of got) rowOf(m);
        for (const [k, row] of rows) {
          if (row.writing > 0 || row.change > startedAt) continue;
          row.server = row.now = byId.get(k) ?? null;
        }
        ready = true;
        emit();
      } else open();
    },
    hide: (item, prepare) => change(item, item, prepare),
    show: (ref) => change(ref, null),
  };
}
