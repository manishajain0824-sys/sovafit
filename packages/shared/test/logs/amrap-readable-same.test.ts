import { describe, expect, it } from 'vitest';
import { amrapLogRepsOver, parseWorkoutLogDocLenient } from '../../src/logs/schema';
import { readableAmrapLog } from '../../src/logs/tree';
import { startAmrap } from '../../src/logs/amrap';
import { T0, amrapLog } from './amrap-fixture';

// PR 5 point 2: the stored-log read (withReadableAmrap) and the server-row read (readableAmrapLog) must agree on what
// an unreadable AMRAP is, so a log can't be readable one way and dropped the other.

type Raw = { blocks: Array<Record<string, unknown> & { exercises: Array<{ sets: unknown[] }> }> };
const fresh = (): Raw => {
  const { log, blockId } = amrapLog({});
  const started = startAmrap(log, blockId, T0);
  return JSON.parse(JSON.stringify(started)) as Raw;
};
const amrapIndex = (raw: Raw) => raw.blocks.findIndex((b) => b.amrap);

const cases: Array<[string, (raw: Raw) => void, boolean]> = [
  ['a good AMRAP', () => undefined, true],
  ['a clock that never started but has laps', (r) => { const st = r.blocks[amrapIndex(r)]!.amrap as { state: { startedAt: null; laps: unknown[] } }; st.state.startedAt = null; st.state.laps = [{ ms: 1000, reps: [5, 5, 5] }]; }, false],
  ['a pick-one group', (r) => { r.blocks[amrapIndex(r)]!.kind = 'choice'; }, false],
  ['two sets on an exercise', (r) => { const ex = r.blocks[amrapIndex(r)]!.exercises[0]!; ex.sets = [...ex.sets, ...ex.sets]; }, false],
  ['plan reps over 100', (r) => { const s = r.blocks[amrapIndex(r)]!.exercises[0]!.sets[0] as { target: { repsMin: number | null; repsMax: number | null } }; s.target = { ...s.target, repsMin: 101, repsMax: 101 }; }, false],
  ['an unreadable clock', (r) => { (r.blocks[amrapIndex(r)]!.amrap as { state: unknown }).state = { startedAt: 'x' }; }, false],
];

describe('readableAmrapLog and the lenient log read agree', () => {
  for (const [name, mutate, readable] of cases) {
    it(name, () => {
      const raw = fresh();
      mutate(raw);
      const b = raw.blocks[amrapIndex(raw)]!;
      const viaRow = readableAmrapLog(b.amrap, b.kind, b.exercises.map((e) => e.sets.length), amrapLogRepsOver(b.exercises.map((e) => ({ target: (e.sets[0] as { target: { repsMin: number | null; repsMax: number | null } }).target }))) );
      const viaStored = parseWorkoutLogDocLenient(raw);
      expect(viaRow !== null).toBe(readable);
      expect(viaStored.amrapDropped.length === 0).toBe(readable);
    });
  }
});
