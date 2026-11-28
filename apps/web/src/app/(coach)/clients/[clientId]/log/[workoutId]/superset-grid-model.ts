import { groupDropSets, liveExercises, type LogBlockDoc, type LogSetDoc } from '@caltracker/shared';

/** One box group in a superset grid row: an exercise's set in that row, or null where it has none. */
export type GridCell = { exerciseId: string; set: LogSetDoc; setIndex: number } | null;

/** One row of the superset grid: a round (its working sets side by side), a warm-up row, or a drop row. */
export type GridRow = {
  key: string;
  kind: 'warmup' | 'normal' | 'drop';
  /** The working round (1-based; each exercise's n-th working set), shared by a round and its drop rows; null for warm-ups. */
  round: number | null;
  /** "1", "2"… for a working round, "W" for a warm-up row, "D" for a drop row. */
  label: string;
  /** One per exercise, in the superset's order. */
  cells: GridCell[];
};

type Group = { set: LogSetDoc; drops: LogSetDoc[] };

/**
 * The superset as one grid (approved logger board, 2026-11-28: Luis's grid on iPad and desktop). Warm-ups first, one
 * row per warm-up; then a row per working round, each exercise's n-th working set in its own columns (warm-ups never
 * shift the rounds), then a drop row for each drop in that round, filled only for the exercises that have it.
 */
export function supersetGridRows(block: LogBlockDoc): GridRow[] {
  const live = liveExercises(block).map(({ exercise }) => {
    const groups = groupDropSets(exercise.sets);
    return { exercise, warmups: groups.filter((g) => g.set.setType === 'warmup'), working: groups.filter((g) => g.set.setType === 'normal') };
  });
  const rows: GridRow[] = [];
  const cellOf = (i: number, set: LogSetDoc | undefined): GridCell => {
    if (!set) return null;
    const ex = live[i]!.exercise;
    return { exerciseId: ex.id, set, setIndex: ex.sets.indexOf(set) };
  };
  const addRows = (pick: (x: (typeof live)[number]) => Group | undefined, kind: 'warmup' | 'normal', round: number | null, label: string) => {
    const mains = live.map((x, i) => cellOf(i, pick(x)?.set));
    const first = mains.find((c) => c !== null);
    if (!first) return;
    rows.push({ key: first.set.id, kind, round, label, cells: mains });
    const drops = Math.max(0, ...live.map((x) => pick(x)?.drops.length ?? 0));
    for (let d = 0; d < drops; d += 1) {
      const cells = live.map((x, i) => cellOf(i, pick(x)?.drops[d]));
      rows.push({ key: cells.find((c) => c !== null)!.set.id, kind: 'drop', round, label: 'D', cells });
    }
  };
  const warmups = Math.max(0, ...live.map((x) => x.warmups.length));
  for (let w = 0; w < warmups; w += 1) addRows((x) => x.warmups[w], 'warmup', null, 'W');
  const rounds = Math.max(0, ...live.map((x) => x.working.length));
  for (let r = 0; r < rounds; r += 1) addRows((x) => x.working[r], 'normal', r + 1, String(r + 1));
  return rows;
}

/** A row's tick: every set in it done, some, or none. */
export function rowTick(row: GridRow): 'done' | 'mixed' | 'open' {
  const sets = row.cells.flatMap((c) => (c ? [c.set] : []));
  const done = sets.filter((s) => s.completedAt !== null).length;
  return done === 0 ? 'open' : done === sets.length ? 'done' : 'mixed';
}

/** The row to focus after this one goes: the next row, else the one before (null when it was the only one). */
export function neighbourRowKey(rows: readonly GridRow[], key: string, gone: readonly string[] = [key]): string | null {
  const at = rows.findIndex((r) => r.key === key);
  const left = rows.filter((r, i) => i !== at && !r.cells.some((c) => c && gone.includes(c.set.id)));
  const after = left.find((r) => rows.indexOf(r) > at);
  return (after ?? left.filter((r) => rows.indexOf(r) < at).pop())?.key ?? null;
}
