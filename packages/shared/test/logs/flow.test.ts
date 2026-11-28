import { describe, expect, it } from 'vitest';
import { afterDone, blockRoundCount, blockSteps, currentStep, cursorStep, doneLabel, isBlockDone, nextOpenBlock, roundRestSeconds, supersetRoundSets } from '../../src/logs/flow';
import { removeLogSet } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { fixtureWorkout, uuid } from './fixture';

const NOW = '2026-11-06T10:00:00.000Z';
const fresh = () => startLogFromWorkout(fixtureWorkout(), uuid, NOW);

function tick(log: WorkoutLogDoc, ...ids: string[]): WorkoutLogDoc {
  return {
    ...log,
    blocks: log.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((e) => ({
        ...e,
        sets: e.sets.map((s) => (ids.includes(s.id) ? { ...s, completedAt: NOW } : s)),
      })),
    })),
  };
}
const tickBlock = (log: WorkoutLogDoc, bi: number) =>
  tick(log, ...log.blocks[bi]!.exercises.flatMap((e) => e.sets.map((s) => s.id)));
const withRest = (log: WorkoutLogDoc, setId: string, restSeconds: number): WorkoutLogDoc => ({
  ...log,
  blocks: log.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((e) => ({
      ...e,
      sets: e.sets.map((s) => (s.id === setId ? { ...s, target: { ...s.target, restSeconds } } : s)),
    })),
  })),
});
const ids = (log: WorkoutLogDoc, bi: number, ei: number) => log.blocks[bi]!.exercises[ei]!.sets.map((s) => s.id);

describe('blockSteps', () => {
  it('straight steps follow set order', () => {
    const steps = blockSteps(fresh().blocks[0]!);
    expect(steps.map((s) => s.kind)).toEqual(['warmup', 'normal', 'normal', 'normal', 'drop']);
    expect(steps[4]).toMatchObject({ dropNumber: 1, round: 4 });
    expect(steps[0]!.dropNumber).toBeNull();
  });

  it('superset steps go round by round', () => {
    const block = fresh().blocks[1]!;
    const steps = blockSteps(block);
    expect(steps.map((s) => s.exerciseIndex)).toEqual([0, 1, 0, 1, 0, 1]);
    expect(steps.map((s) => s.round)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(blockRoundCount(block)).toBe(3);
  });

  it('uneven superset', () => {
    let log = fresh();
    log = removeLogSet(log, log.blocks[1]!.exercises[1]!.id, ids(log, 1, 1)[2]!, NOW);
    expect(blockSteps(log.blocks[1]!).map((s) => s.exerciseIndex)).toEqual([0, 1, 0, 1, 0]);
    const a3 = ids(log, 1, 0)[2]!;
    expect(afterDone(log, 1, a3)).toEqual({ kind: 'rest', seconds: 90, round: 3 });
    expect(afterDone(tickBlock(log, 0), 1, a3)).toEqual({ kind: 'rest', seconds: 90, round: 3 });
    const done = tick(tickBlock(log, 0), ...ids(log, 1, 0).slice(0, 2), ...ids(log, 1, 1));
    expect(afterDone(done, 1, a3)).toEqual({ kind: 'last' });
  });
});

describe('currentStep', () => {
  it('goes back to a skipped set', () => {
    const log = fresh();
    const [w, s1, s2] = ids(log, 0, 0);
    const ticked = tick(log, w!, s2!);
    expect(currentStep(ticked.blocks[0]!)?.setId).toBe(s1);
  });

  it('prefers the tapped superset exercise', () => {
    const block = fresh().blocks[1]!;
    expect(currentStep(block)?.exerciseIndex).toBe(0);
    expect(currentStep(block, 1)?.exerciseIndex).toBe(1);
  });

  it('falls back when the preferred exercise is finished, and is null when done', () => {
    let log = fresh();
    log = tick(log, ...ids(log, 1, 1));
    expect(currentStep(log.blocks[1]!, 1)?.exerciseIndex).toBe(0);
    log = tickBlock(log, 1);
    expect(currentStep(log.blocks[1]!)).toBeNull();
    expect(isBlockDone(log.blocks[1]!)).toBe(true);
  });
});

describe('afterDone and doneLabel', () => {
  it('set 3 goes straight to the drop', () => {
    const log = fresh();
    const a = afterDone(log, 0, ids(log, 0, 0)[3]!);
    expect(a).toEqual({ kind: 'drop', dropNumber: 1 });
    expect(doneLabel(a, null)).toBe('Done · straight to drop 1');
  });

  it('drop chain rests with the main set rest', () => {
    const log = fresh();
    const a = afterDone(log, 0, ids(log, 0, 0)[4]!);
    expect(a).toEqual({ kind: 'rest', seconds: 90, round: null });
  });

  it('superset goes straight to the next exercise', () => {
    const log = fresh();
    const a = afterDone(log, 1, ids(log, 1, 0)[0]!);
    expect(a).toEqual({ kind: 'superset-next', exerciseIndex: 1 });
    expect(doneLabel(a, 'A')).toBe('Done · straight to A2');
  });

  it('end of round with rest', () => {
    const base = fresh();
    const log = tick(base, ids(base, 1, 0)[0]!);
    const a = afterDone(log, 1, ids(log, 1, 1)[0]!);
    expect(a).toEqual({ kind: 'rest', seconds: 90, round: 1 });
    expect(doneLabel(a, 'A')).toBe('Done round 1 · rest 1:30');
  });

  it('end of round without rest', () => {
    let log = fresh();
    log = tick(withRest(withRest(log, ids(log, 1, 0)[0]!, 0), ids(log, 1, 1)[0]!, 0), ids(log, 1, 0)[0]!);
    const a = afterDone(log, 1, ids(log, 1, 1)[0]!);
    expect(a).toEqual({ kind: 'next', round: 1, pageDone: false });
    expect(doneLabel(a, 'A')).toBe('Done round 1');
  });

  it('straight set with rest', () => {
    const log = fresh();
    const a = afterDone(log, 0, ids(log, 0, 0)[1]!);
    expect(doneLabel(a, null)).toBe('Done · start rest 1:30');
  });

  it('straight set without rest', () => {
    let log = fresh();
    const s1 = ids(log, 0, 0)[1]!;
    log = withRest(log, s1, 0);
    const a = afterDone(log, 0, s1);
    expect(a).toEqual({ kind: 'next', round: null, pageDone: false });
    expect(doneLabel(a, null)).toBe('Done · next set');
  });

  it('page finished without rest', () => {
    let log = fresh();
    const drop = ids(log, 0, 0)[4]!;
    log = withRest(tick(log, ...ids(log, 0, 0).slice(0, 4)), ids(log, 0, 0)[3]!, 0);
    const a = afterDone(log, 0, drop);
    expect(a).toEqual({ kind: 'next', round: null, pageDone: true });
    expect(doneLabel(a, null)).toBe('Done · next exercise');
  });

  it('last set', () => {
    let log = fresh();
    const lastId = ids(log, 1, 1)[2]!;
    log = tick(log, ...ids(log, 0, 0), ...ids(log, 1, 0), ...ids(log, 1, 1).slice(0, 2));
    const a = afterDone(log, 1, lastId);
    expect(a).toEqual({ kind: 'last' });
    expect(doneLabel(a, 'A')).toBe('Done · last set');
  });

  it('superset round uses the longest rest', () => {
    let log = fresh();
    const [a1, b1] = [ids(log, 1, 0)[0]!, ids(log, 1, 1)[0]!];
    const x = tick(withRest(withRest(log, a1, 0), b1, 60), a1);
    expect(afterDone(x, 1, b1)).toEqual({ kind: 'rest', seconds: 60, round: 1 });
    log = tick(withRest(withRest(log, a1, 120), b1, 0), a1);
    expect(afterDone(log, 1, b1)).toEqual({ kind: 'rest', seconds: 120, round: 1 });
  });
});

describe('afterDone edge cases', () => {
  it('goes back to A1 when A2 was ticked first', () => {
    const log = fresh();
    const a2 = ids(log, 1, 1)[0]!;
    const ticked = tick(log, a2);
    expect(afterDone(ticked, 1, a2)).toEqual({ kind: 'superset-next', exerciseIndex: 0 });
  });

  it('skips a drop that is already ticked', () => {
    const log = fresh();
    const [, , , s3, drop] = ids(log, 0, 0);
    const ticked = tick(log, drop!);
    expect(afterDone(ticked, 0, s3!)).toEqual({ kind: 'rest', seconds: 90, round: null });
  });

  it('extra round on the larger exercise rests alone', () => {
    let log = fresh();
    const bId = log.blocks[1]!.exercises[0]!.id;
    log = {
      ...log,
      blocks: log.blocks.map((b, bi) =>
        bi !== 1
          ? b
          : {
              ...b,
              exercises: b.exercises.map((e, ei) =>
                ei !== 0 ? e : { ...e, sets: [...e.sets, { ...e.sets[0]!, id: uuid(), completedAt: null }] },
              ),
            },
      ),
    };
    expect(bId).toBe(log.blocks[1]!.exercises[0]!.id);
    const block = log.blocks[1]!;
    expect(blockRoundCount(block)).toBe(4);
    expect(blockSteps(block).map((s) => s.exerciseIndex)).toEqual([0, 1, 0, 1, 0, 1, 0]);
    expect(afterDone(log, 1, block.exercises[0]!.sets[3]!.id)).toEqual({ kind: 'rest', seconds: 90, round: 4 });
  });

  it('keeps a warm-up inside a superset as its own round-1 step', () => {
    let log = fresh();
    const a1 = ids(log, 1, 0)[0]!;
    log = {
      ...log,
      blocks: log.blocks.map((b, bi) =>
        bi !== 1
          ? b
          : {
              ...b,
              exercises: b.exercises.map((e) =>
                e.id !== b.exercises[0]!.id ? e : { ...e, sets: e.sets.map((s) => (s.id === a1 ? { ...s, setType: 'warmup' as const } : s)) },
              ),
            },
      ),
    };
    const steps = blockSteps(log.blocks[1]!);
    expect(steps[0]).toMatchObject({ kind: 'warmup', exerciseIndex: 0, round: 1 });
    expect(afterDone(log, 1, a1)).toEqual({ kind: 'superset-next', exerciseIndex: 1 });
  });

  it('treats a missing rest like 0 in the round mix', () => {
    let log = fresh();
    const [a1, b1] = [ids(log, 1, 0)[0]!, ids(log, 1, 1)[0]!];
    const nullRest = (l: WorkoutLogDoc, id: string): WorkoutLogDoc => ({
      ...l,
      blocks: l.blocks.map((b) => ({
        ...b,
        exercises: b.exercises.map((e) => ({
          ...e,
          sets: e.sets.map((s) => (s.id === id ? { ...s, target: { ...s.target, restSeconds: null } } : s)),
        })),
      })),
    });
    log = tick(withRest(nullRest(log, a1), b1, 45), a1);
    expect(afterDone(log, 1, b1)).toEqual({ kind: 'rest', seconds: 45, round: 1 });
    log = tick(withRest(nullRest(log, a1), b1, 0), a1);
    expect(afterDone(log, 1, b1)).toEqual({ kind: 'next', round: 1, pageDone: false });
  });
});

describe('nextOpenBlock', () => {
  it('wraps to skipped pages', () => {
    const log = fresh();
    expect(nextOpenBlock(log, 0)).toBe(1);
    expect(nextOpenBlock(log, 1)).toBe(0);
    expect(nextOpenBlock(tickBlock(log, 1), 1)).toBe(0);
  });

  it('is null when everything is done', () => {
    const log = tickBlock(tickBlock(fresh(), 0), 1);
    expect(nextOpenBlock(log, 0)).toBeNull();
  });
});

describe('uneven supersets rest after a round no later exercise reaches', () => {
  // As the builder makes them: only the last exercise carries the round rest.
  const builderRests = (log: WorkoutLogDoc, restA: number[], restB: number[]) => {
    let out = log;
    ids(out, 1, 0).forEach((id, i) => (out = withRest(out, id, restA[i] ?? 0)));
    ids(out, 1, 1).forEach((id, i) => (out = withRest(out, id, restB[i] ?? 0)));
    return out;
  };

  it('A is longer than B: A alone in its extra round rests with the block round rest', () => {
    let log = fresh();
    log = removeLogSet(log, log.blocks[1]!.exercises[1]!.id, ids(log, 1, 1)[2]!, NOW);
    log = builderRests(log, [0, 0, 0], [60, 75]);
    const a = ids(log, 1, 0);
    expect(roundRestSeconds(log.blocks[1]!, 3)).toBe(75);
    // Before the next block (block 0 still open).
    const rest = tick(log, ...a.slice(0, 2), ...ids(log, 1, 1));
    expect(afterDone(rest, 1, a[2]!)).toEqual({ kind: 'rest', seconds: 75, round: 3 });
    expect(doneLabel(afterDone(rest, 1, a[2]!), 'A')).toBe('Done round 3 · rest 1:15');
    // Rounds B still reaches keep their own rest.
    expect(roundRestSeconds(log.blocks[1]!, 1)).toBe(60);
    // A round the coach set to 0 on purpose (B is in it) stays 0.
    const zero = builderRests(log, [0, 0, 0], [0, 75]);
    expect(roundRestSeconds(zero.blocks[1]!, 1)).toBe(0);
    // A rest the coach typed on A's extra round wins.
    expect(roundRestSeconds(withRest(log, a[2]!, 30).blocks[1]!, 3)).toBe(30);
  });

  it('in a block of three, a round the last exercise misses rests after its last exercise there', () => {
    const log = fresh();
    const ss = log.blocks[1]!;
    const b = ss.exercises[1]!;
    // C: a copy of B with two rounds; only C carries the round rest.
    const c = { ...b, id: uuid(), sets: b.sets.slice(0, 2).map((s) => ({ ...s, id: uuid(), target: { ...s.target, restSeconds: 80 } })) };
    const zero = (e: typeof b) => ({ ...e, sets: e.sets.map((s) => ({ ...s, target: { ...s.target, restSeconds: 0 } })) });
    const three: WorkoutLogDoc = { ...log, blocks: [log.blocks[0]!, { ...ss, exercises: [zero(ss.exercises[0]!), zero(b), c] }] };
    const [a3, b3] = [ids(three, 1, 0)[2]!, ids(three, 1, 1)[2]!];
    expect(afterDone(three, 1, a3)).toEqual({ kind: 'superset-next', exerciseIndex: 1 });
    expect(afterDone(tick(three, a3), 1, b3)).toEqual({ kind: 'rest', seconds: 80, round: 3 });
  });

  it('B is longer than A: B alone in its extra round rests with its own rest', () => {
    let log = fresh();
    log = removeLogSet(log, log.blocks[1]!.exercises[0]!.id, ids(log, 1, 0)[2]!, NOW);
    log = builderRests(log, [0, 0], [90, 90, 45]);
    const b = ids(log, 1, 1);
    expect(roundRestSeconds(log.blocks[1]!, 3)).toBe(45);
    expect(afterDone(log, 1, b[2]!)).toEqual({ kind: 'rest', seconds: 45, round: 3 });
    expect(afterDone(log, 1, ids(log, 1, 0)[1]!)).toEqual({ kind: 'superset-next', exerciseIndex: 1 });
  });
});

describe('roundRestSeconds', () => {
  it('is the longest main-set rest in the round, 0 when none', () => {
    const log = fresh();
    const [a, b] = [ids(log, 1, 0), ids(log, 1, 1)];
    expect(roundRestSeconds(log.blocks[1]!, 1)).toBe(90);
    const only = withRest(withRest(log, a[0]!, 0), b[0]!, 120);
    expect(roundRestSeconds(only.blocks[1]!, 1)).toBe(120);
    expect(roundRestSeconds(withRest(withRest(log, a[0]!, 0), b[0]!, 0).blocks[1]!, 1)).toBe(0);
    expect(roundRestSeconds(log.blocks[1]!, 9)).toBe(0);
  });
});

describe('cursorStep', () => {
  const at = (log: WorkoutLogDoc, iso: string, ...setIds: string[]): WorkoutLogDoc => ({
    ...log,
    blocks: log.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (setIds.includes(s.id) ? { ...s, completedAt: iso } : s)) })),
    })),
  });
  const T = (m: number) => `2026-11-06T10:${String(m).padStart(2, '0')}:00.000Z`;

  it('starts at the first open step', () => {
    const block = fresh().blocks[1]!;
    expect(cursorStep(block)).toMatchObject({ exerciseIndex: 0, round: 1 });
  });

  it('follows the set after the last tick, not the first open one', () => {
    let log = fresh();
    const [a1, a2, a3] = ids(log, 1, 0);
    const [b1, , b3] = ids(log, 1, 1);
    // Round 1 done, round 2: A2 ticked, B2 skipped; then A3 ticked.
    log = at(log, T(1), a1!, b1!);
    log = at(log, T(2), a2!);
    log = at(log, T(3), a3!);
    expect(cursorStep(log.blocks[1]!)).toMatchObject({ setId: b3, round: 3 });
    // The leftover of round 2 still counts as open for currentStep, which stays behind.
    expect(currentStep(log.blocks[1]!)).toMatchObject({ round: 2 });
  });

  it('wraps round to a skipped set once everything after the last tick is done', () => {
    let log = fresh();
    const [a1, a2, a3] = ids(log, 1, 0);
    const [b1, b2, b3] = ids(log, 1, 1);
    log = at(log, T(1), a1!, b1!, a2!);
    log = at(log, T(2), a3!, b3!);
    expect(cursorStep(log.blocks[1]!)).toMatchObject({ setId: b2, round: 2 });
  });

  it('ticking an old leftover moves on from there', () => {
    let log = fresh();
    const [a1, a2, a3] = ids(log, 1, 0);
    const [b1, b2] = ids(log, 1, 1);
    log = at(log, T(1), a1!, b1!, a2!);
    log = at(log, T(2), a3!);
    log = at(log, T(3), b2!);
    expect(cursorStep(log.blocks[1]!)).toMatchObject({ round: 3, exerciseIndex: 1 });
  });

  it('a Mark all (same time) goes on from the later step; null once all is ticked', () => {
    let log = fresh();
    const all = [...ids(log, 1, 0), ...ids(log, 1, 1)];
    log = at(log, T(1), ...all.filter((x) => x !== ids(log, 1, 1)[2]));
    expect(cursorStep(log.blocks[1]!)).toMatchObject({ exerciseIndex: 1, round: 3 });
    expect(cursorStep(at(log, T(2), ...all).blocks[1]!)).toBeNull();
  });
});

describe('superset rounds count working sets (warm-ups ride in round 1)', () => {
  const warmSuperset = (): WorkoutLogDoc => {
    const log = fresh();
    const block = log.blocks[1]!;
    // Give the superset's first exercise a warm-up in front.
    const first = block.exercises[0]!;
    const warm = { ...first.sets[0]!, id: 'warm-1', setType: 'warmup' as const, target: { ...first.sets[0]!.target, restSeconds: 0 } };
    return {
      ...log,
      blocks: log.blocks.map((b, i) => (i === 1 ? { ...b, exercises: b.exercises.map((e, ei) => (ei === 0 ? { ...e, sets: [warm, ...e.sets] } : e)) } : b)),
    };
  };

  it('blockRoundCount ignores warm-ups; the warm-up is done first, in round 1', () => {
    const plain = fresh();
    const log = warmSuperset();
    expect(blockRoundCount(log.blocks[1]!)).toBe(blockRoundCount(plain.blocks[1]!));
    const steps = blockSteps(log.blocks[1]!);
    expect(steps[0]).toMatchObject({ setId: 'warm-1', kind: 'warmup', round: 1 });
    expect(steps[1]).toMatchObject({ kind: 'normal', round: 1, exerciseIndex: 0 });
  });

  it('roundRestSeconds for round 1 uses the working sets, not the warm-up', () => {
    const plain = fresh();
    const log = warmSuperset();
    expect(roundRestSeconds(log.blocks[1]!, 1)).toBe(roundRestSeconds(plain.blocks[1]!, 1));
  });

  it('a straight exercise keeps its warm-up as its own step group', () => {
    const log = fresh();
    expect(blockSteps(log.blocks[0]!)[0]).toMatchObject({ kind: 'warmup', round: 1 });
    expect(blockSteps(log.blocks[0]!)[1]).toMatchObject({ kind: 'normal', round: 2 });
  });
});

describe('superset rounds: every warm-up rides in round 1 (review S1)', () => {
  /** The fixture's superset with its first exercise's sets replaced by these types. */
  const shaped = (types: Array<'warmup' | 'normal'>): WorkoutLogDoc => {
    const log = fresh();
    const first = log.blocks[1]!.exercises[0]!;
    const sets = types.map((t, i) => ({ ...first.sets[0]!, id: `s${i}`, setType: t, completedAt: null }));
    return { ...log, blocks: log.blocks.map((b, i) => (i === 1 ? { ...b, exercises: b.exercises.map((e, ei) => (ei === 0 ? { ...e, sets } : e)) } : b)) };
  };

  it('a warm-up between working sets joins round 1, not a round of its own', () => {
    const log = shaped(['normal', 'warmup', 'normal']);
    const block = log.blocks[1]!;
    const second = block.exercises[1]!;
    expect(blockRoundCount(block)).toBe(Math.max(2, second.sets.length));
    const mine = blockSteps(block).filter((s) => s.exerciseIndex === 0);
    expect(mine.map((s) => [s.setId, s.round])).toEqual([
      ['s1', 1],
      ['s0', 1],
      ['s2', 2],
    ]);
    expect(supersetRoundSets(block)[0]!.entries[0]).toEqual({ exerciseIndex: 0, setIndexes: [1, 0] });
    expect(supersetRoundSets(block)[1]!.entries[0]).toEqual({ exerciseIndex: 0, setIndexes: [2] });
  });

  it('an exercise with only warm-ups is all in round 1', () => {
    const log = shaped(['warmup', 'warmup']);
    const block = log.blocks[1]!;
    const mine = blockSteps(block).filter((s) => s.exerciseIndex === 0);
    expect(mine.map((s) => s.round)).toEqual([1, 1]);
    expect(supersetRoundSets(block)[0]!.entries[0]).toEqual({ exerciseIndex: 0, setIndexes: [0, 1] });
    expect(blockRoundCount(block)).toBe(block.exercises[1]!.sets.length);
  });
});
