import { describe, expect, it } from 'vitest';
import { amrapEndDraft, applyAmrapEnd, draftRounds, setRoundReps, startAmrap, tapRound, type AmrapEndDraft } from '../../src/logs/amrap';
import { draftConflicts, draftEdits } from '../../src/logs/draft-edits';
import { whereTheyAre } from '../../src/logs/live';
import { completeSet } from '../../src/logs/ops';
import { rebaseEdits } from '../../src/logs/rebase';
import { WorkoutLogDoc as LogSchema, type WorkoutLogDoc } from '../../src/logs/schema';
import { T0, amrapBlockOf, amrapLog, iso } from './amrap-fixture';

// Plan group 12 (the coach's clock, PR 10 uses these rules): a kept draft joined to a newer server copy keeps its
// rounds, clock, totals and ticks as one change; no clock with own reps; back to 0 / 0 = not started.

const MIN = 60_000;
const block = (log: WorkoutLogDoc) => amrapBlockOf(log);
const bench = (log: WorkoutLogDoc) => log.blocks[0]!.exercises[0]!.sets[0]!;

/** Bench then Cindy, with revision 5 (the server copy a device grew from). */
function serverBase() {
  const { log, blockId } = amrapLog({ withStraight: true });
  return { log: { ...log, revision: 5 }, blockId };
}

function taps(log: WorkoutLogDoc, blockId: string, atMs: number[]): WorkoutLogDoc {
  return atMs.reduce((l, t) => {
    const next = tapRound(l, blockId, T0 + t);
    if (next === l) throw new Error(`tap at ${t} refused`);
    return next;
  }, log);
}

/** Rounds, laps and totals agree, and the stored-log schema takes it. */
function agrees(log: WorkoutLogDoc) {
  const b = block(log);
  const laps = b.amrap!.state?.laps ?? [];
  expect(b.amrap!.rounds).toBe(laps.length);
  const sums = b.exercises.map((_, i) => laps.reduce((s, l) => s + l.reps[i]!, 0));
  expect(b.exercises.map((e) => e.sets[0]!.actualReps ?? 0)).toEqual(sums);
  expect(b.exercises.every((e) => (e.sets[0]!.completedAt !== null) === laps.length > 0)).toBe(true);
  expect(() => LogSchema.parse(log)).not.toThrow();
}

const merged = (base: WorkoutLogDoc, draft: WorkoutLogDoc, onto: WorkoutLogDoc) => rebaseEdits(onto, draftEdits(base, draft).edits).doc;

describe('draft-edits: an AMRAP joins as one change', () => {
  it('a kept draft with rounds joins a newer server copy (bench ticked elsewhere) without losing them', () => {
    const { log: base, blockId } = serverBase();
    const draft = taps(startAmrap(base, blockId, T0), blockId, [MIN, 2 * MIN, 3 * MIN]);
    const server = { ...completeSet(base, bench(base).id, iso(T0 + 10_000)), revision: 7 };
    const out = merged(base, draft, server);
    expect(block(out).amrap).toEqual(block(draft).amrap);
    expect(block(out).exercises).toEqual(block(draft).exercises);
    expect(bench(out).completedAt).not.toBeNull();
    expect(draftConflicts(base, draft, server)).toBe(false);
    agrees(out);
  });

  it('an older save of the same clock landed: the rest of the rounds join', () => {
    const { log: base0, blockId } = serverBase();
    const base = startAmrap(base0, blockId, T0);
    const older = taps(base, blockId, [MIN, 2 * MIN]);
    const draft = taps(older, blockId, [3 * MIN, 4 * MIN]);
    const out = merged(base, draft, { ...older, revision: 9 });
    expect(block(out).amrap!.rounds).toBe(4);
    agrees(out);
  });

  it('two tabs that both counted: the server copy stays and the conflict shows', () => {
    const { log: base0, blockId } = serverBase();
    const base = startAmrap(base0, blockId, T0);
    const draft = taps(base, blockId, [MIN, 2 * MIN]);
    const server = { ...taps(base, blockId, [70_000]), revision: 8 };
    expect(draftConflicts(base, draft, server)).toBe(true);
    const out = merged(base, draft, server);
    expect(block(out)).toEqual(block(server));
    agrees(out);
  });

  it('a different clock on the server (started again elsewhere) is a conflict too', () => {
    const { log: base, blockId } = serverBase();
    const draft = taps(startAmrap(base, blockId, T0), blockId, [MIN]);
    const server = startAmrap(base, blockId, T0 + 5000);
    expect(draftConflicts(base, draft, server)).toBe(true);
    expect(block(merged(base, draft, server))).toEqual(block(server));
  });

  it('the server already has it: nothing changes', () => {
    const { log: base, blockId } = serverBase();
    const draft = taps(startAmrap(base, blockId, T0), blockId, [MIN]);
    expect(merged(base, draft, draft)).toBe(draft);
    expect(draftConflicts(base, draft, draft)).toBe(false);
  });

  it('the same tap replayed counts once (the 2-second guard)', () => {
    const { log: base, blockId } = serverBase();
    const once = taps(startAmrap(base, blockId, T0), blockId, [MIN]);
    expect(tapRound(once, blockId, T0 + MIN)).toBe(once);
  });

  it('a missing and a null amrap are the same; drafts without an AMRAP join as today', () => {
    const { log: base } = serverBase();
    const nulls: WorkoutLogDoc = { ...base, blocks: base.blocks.map((b) => (b.amrap ? b : { ...b, amrap: null })) };
    expect(draftEdits(base, nulls)).toEqual({ edits: [], complete: true });
    const ticked = completeSet(base, bench(base).id, iso(T0));
    const { edits } = draftEdits(base, ticked);
    expect(edits).toHaveLength(1);
    expect(bench(rebaseEdits(base, edits).doc).completedAt).toBe(iso(T0));
  });
});

describe('no clock (in person)', () => {
  it('rounds use the reps set before the start, not the plan', () => {
    const { log, blockId } = amrapLog();
    const own = setRoundReps(log, blockId, [3, 6, 9], T0);
    let draft = amrapEndDraft(block(own))!;
    draft = draftRounds(block(own), draft, 1);
    draft = draftRounds(block(own), draft, 1);
    expect(draft.totals).toEqual([6, 12, 18]);
  });

  it('8 rounds, then back to 0 with 0 reps = not started, so Start works', () => {
    const { log, blockId } = amrapLog();
    let draft: AmrapEndDraft = amrapEndDraft(block(log))!;
    for (let i = 0; i < 8; i += 1) draft = draftRounds(block(log), draft, 1);
    const eight = applyAmrapEnd(log, blockId, draft, T0);
    expect(block(eight).amrap!.rounds).toBe(8);
    expect(startAmrap(eight, blockId, T0 + 1000)).toBe(eight);
    let back = amrapEndDraft(block(eight))!;
    for (let i = 0; i < 8; i += 1) back = draftRounds(block(eight), back, -1);
    const zero = applyAmrapEnd(eight, blockId, back, T0 + 2000);
    expect(block(zero).amrap!.rounds).toBeNull();
    expect(block(zero).exercises.every((e) => e.sets[0]!.completedAt === null && e.sets[0]!.actualReps === null)).toBe(true);
    const started = startAmrap(zero, blockId, T0 + 3000);
    expect(started).not.toBe(zero);
    expect(block(started).amrap!.state!.startedAt).toBe(T0 + 3000);
    // Already not started: 0 / 0 again changes nothing.
    expect(applyAmrapEnd(log, blockId, { rounds: 0, laps: null, totals: [0, 0, 0], removed: [] }, T0)).toBe(log);
  });
});

describe('whereTheyAre: a running AMRAP is where they are', () => {
  it('at 0 rounds, out of order, ahead of an open bench set', () => {
    const { log: base, blockId } = serverBase();
    const started = startAmrap(base, blockId, T0);
    const at = whereTheyAre(started)!;
    expect(at.blockIndex).toBe(1);
    expect(at.exerciseId).toBe(block(started).exercises[0]!.id);
    // A bench tick after the start does not move them off the running AMRAP.
    const ticked = completeSet(started, bench(started).id, iso(T0 + 5000));
    expect(whereTheyAre(ticked)!.blockIndex).toBe(1);
  });
});
