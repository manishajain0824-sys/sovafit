import { describe, expect, it } from 'vitest';
import { parseWorkoutLogDocLenient, WorkoutLogDoc as LogSchema, type WorkoutLogDoc } from '../../src/logs/schema';
import { amrapBlockOf, amrapLog } from './amrap-fixture';

// AMRAP PR 3, fix round 1, point 4: a log refuses plan reps per round over 100, exactly as the database's
// private.apply_log_amrap does (20261228100000_amrap.sql): the first set's target repsMin when it is a number, else its
// repsMax. A log the phone accepts must never be one the database refuses (the send queue would keep it forever),
// and a stored log that breaks the rule loses only its AMRAP when read (named in amrapDropped), never the whole log.

type Target = { repsMin: number | null; repsMax: number | null };

/** Cindy with the AMRAP's first exercise's target changed (a hand edit on the phone). */
function withTarget(t: Target): { log: WorkoutLogDoc; blockId: string } {
  const { log, blockId } = amrapLog();
  return {
    blockId,
    log: {
      ...log,
      blocks: log.blocks.map((b) =>
        b.id !== blockId
          ? b
          : {
              ...b,
              exercises: b.exercises.map((e, i) =>
                i !== 0 ? e : { ...e, sets: e.sets.map((s) => ({ ...s, target: { ...s.target, ...t } })) },
              ),
            },
      ),
    },
  };
}

const parses = (log: WorkoutLogDoc) => LogSchema.safeParse(JSON.parse(JSON.stringify(log)));

describe('amrap: plan reps per round in a log, as the database checks them', () => {
  it('101 is refused and 100 accepted', () => {
    const over = parses(withTarget({ repsMin: 101, repsMax: 101 }).log);
    expect(over.success).toBe(false);
    expect(over.error?.issues.map((i) => i.message)).toContain('Set the reps per round (1 to 100).');
    expect(parses(withTarget({ repsMin: 100, repsMax: 100 }).log).success).toBe(true);
  });

  it('repsMin decides when it is a number; repsMax only when repsMin is null (the database reads them so)', () => {
    expect(parses(withTarget({ repsMin: null, repsMax: 101 }).log).success).toBe(false);
    expect(parses(withTarget({ repsMin: 101, repsMax: null }).log).success).toBe(false);
    expect(parses(withTarget({ repsMin: 10, repsMax: 200 }).log).success).toBe(true);
    expect(parses(withTarget({ repsMin: null, repsMax: null }).log).success).toBe(true);
  });

  it('a normal block keeps its old limits (reps over 100 are fine there)', () => {
    const { log, blockId } = amrapLog({ withStraight: true });
    const big: WorkoutLogDoc = {
      ...log,
      blocks: log.blocks.map((b) =>
        b.id === blockId
          ? b
          : { ...b, exercises: b.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, target: { ...s.target, repsMin: 150, repsMax: 150 } })) })) },
      ),
    };
    expect(parses(big).success).toBe(true);
  });

  it('a stored log over the limit reads with only its AMRAP dropped and named, never lost whole', () => {
    const { log, blockId } = withTarget({ repsMin: 101, repsMax: 101 });
    const read = parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(log)));
    expect(read.success).toBe(true);
    expect(read.amrapDropped).toEqual([blockId]);
    const b = read.data!.blocks.find((x) => x.id === blockId)!;
    expect(b.amrap ?? null).toBeNull();
    expect(b.exercises).toEqual(amrapBlockOf(log).exercises);
  });
});
