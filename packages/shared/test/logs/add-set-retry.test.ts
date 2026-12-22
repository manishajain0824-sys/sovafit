import { describe, expect, it } from 'vitest';
import { addLogDrop, addLogSet } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import { fixtureWorkout, uuid } from './fixture';

// A save whose reply is lost is retried by re-applying the page's edits on the server's copy. An edit that already
// landed must not add its set a second time (coach website, 22 Dec).
const T = '2026-12-22T10:00:00.000Z';
const fresh = () => startLogFromWorkout(fixtureWorkout(), uuid, T);

describe('adding a set is idempotent by its id', () => {
  it('the same edit applied twice adds one set', () => {
    const l = fresh();
    const ex = l.blocks[0]!.exercises[0]!;
    const id = uuid();
    const once = addLogSet(l, ex.id, () => id, T);
    const twice = addLogSet(once, ex.id, () => id, T);
    expect(once.blocks[0]!.exercises[0]!.sets).toHaveLength(ex.sets.length + 1);
    expect(twice.blocks[0]!.exercises[0]!.sets).toHaveLength(ex.sets.length + 1);
    expect(twice).toBe(once);
  });
  it('two different taps still add two sets', () => {
    const l = fresh();
    const ex = l.blocks[0]!.exercises[0]!;
    const two = addLogSet(addLogSet(l, ex.id, uuid, T), ex.id, uuid, T);
    expect(two.blocks[0]!.exercises[0]!.sets).toHaveLength(ex.sets.length + 2);
  });
  it('the same drop applied twice adds one drop row', () => {
    const l = fresh();
    const ex = l.blocks[0]!.exercises[0]!;
    const parent = ex.sets.find((s) => s.setType !== 'drop')!.id;
    const id = uuid();
    const once = addLogDrop(l, ex.id, parent, () => id, T);
    const twice = addLogDrop(once, ex.id, parent, () => id, T);
    expect(twice.blocks[0]!.exercises[0]!.sets).toHaveLength(once.blocks[0]!.exercises[0]!.sets.length);
  });
});
