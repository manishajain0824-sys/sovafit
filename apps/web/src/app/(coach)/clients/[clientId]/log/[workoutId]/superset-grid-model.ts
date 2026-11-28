import { groupDropSets, liveExercises, type LogBlockDoc, type LogSetDoc } from '@caltracker/shared';

/** One box group in a superset grid row: an exercise's set in that row, or null where it has none. */
export type GridCell = { exerciseId: string; set: LogSetDoc; setIndex: number } | null;

/** One row of the superset grid: a round (its working sets side by side), a warm-up row, or a drop row. */
export type GridRow = {
  key: string;
  kind: 'warmup' | 'normal' | 'drop';
  /** The block's round (1-based group index), shared by a round and its drop rows. */
  round: number;
  /** "1", "2"… for a working round, "W" for a warm-up row, "D" for a drop row. */
  label: string;
  /** One per exercise, in the superset's order. */
  cells: GridCell[];
};

/**
 * The superset as one grid (approved logger board, 2026-11-28: Luis's grid on iPad and desktop): a row per round with
 * each exercise's set in its own columns, then a drop row for each drop in that round, filled only for the exercises
 * that have it.
 */
export function supersetGridRows(block: LogBlockDoc): GridRow[] {
  const live = liveExercises(block).map(({ exercise }) => ({ exercise, groups: groupDropSets(exercise.sets) }));
  const indexOf = (exIndex: number, set: LogSetDoc) => live[exIndex]!.exercise.sets.indexOf(set);
  const rounds = Math.max(0, ...live.map((x) => x.groups.length));
  const rows: GridRow[] = [];
  let working = 0;
  for (let r = 0; r < rounds; r += 1) {
    const mains = live.map(({ exercise, groups }, i): GridCell => {
      const g = groups[r];
      return g ? { exerciseId: exercise.id, set: g.set, setIndex: indexOf(i, g.set) } : null;
    });
    const normal = mains.some((c) => c?.set.setType === 'normal');
    if (normal) working += 1;
    const first = mains.find((c) => c !== null);
    rows.push({ key: first?.set.id ?? `round-${r}`, kind: normal ? 'normal' : 'warmup', round: r + 1, label: normal ? String(working) : 'W', cells: mains });
    const drops = Math.max(0, ...live.map(({ groups }) => groups[r]?.drops.length ?? 0));
    for (let d = 0; d < drops; d += 1) {
      const cells = live.map(({ exercise, groups }, i): GridCell => {
        const s = groups[r]?.drops[d];
        return s ? { exerciseId: exercise.id, set: s, setIndex: indexOf(i, s) } : null;
      });
      rows.push({ key: cells.find((c) => c !== null)!.set.id, kind: 'drop', round: r + 1, label: 'D', cells });
    }
  }
  return rows;
}

/** A row's tick: every set in it done, some, or none. */
export function rowTick(row: GridRow): 'done' | 'mixed' | 'open' {
  const sets = row.cells.flatMap((c) => (c ? [c.set] : []));
  const done = sets.filter((s) => s.completedAt !== null).length;
  return done === 0 ? 'open' : done === sets.length ? 'done' : 'mixed';
}
