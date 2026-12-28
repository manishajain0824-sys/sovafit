import { describe, expect, it } from 'vitest';
import { applyAmrapEnd, amrapEndDraft, draftTotal, endAmrap, saveAmrap, startAmrap, tapRound } from '../../src/logs/amrap';
import { keepServerAmraps } from '../../src/logs/draft-edits';
import { T0, amrapBlockOf, amrapLog } from './amrap-fixture';

const MIN = 60_000;

/** The phone's copy: Cindy started at T0, rounds at 1, 2 and 3 min. */
function phone() {
  const { log, blockId } = amrapLog({ withStraight: true });
  let l = startAmrap(log, blockId, T0);
  const one = tapRound(l, blockId, T0 + MIN);
  l = tapRound(tapRound(one, blockId, T0 + 2 * MIN), blockId, T0 + 3 * MIN);
  return { base: log, one, local: l, blockId };
}

describe('keepServerAmraps (a phone pushing over a server copy that moved on)', () => {
  it('the phone’s AMRAP wins over an unfinished earlier save of the same clock, and over one not started', () => {
    const { base, one, local } = phone();
    expect(keepServerAmraps(local, one)).toEqual({ log: local, held: [] });
    expect(keepServerAmraps(local, base)).toEqual({ log: local, held: [] });
    expect(keepServerAmraps(local, local)).toEqual({ log: local, held: [] });
  });

  it('a server copy ended elsewhere stays: its AMRAP and totals are kept, and the block is named', () => {
    const { one, local, blockId } = phone();
    const endedThere = endAmrap(one, blockId, T0 + 90_000);
    const r = keepServerAmraps(local, endedThere);
    expect(r.held).toEqual([blockId]);
    expect(amrapBlockOf(r.log).amrap).toEqual(amrapBlockOf(endedThere).amrap);
    expect(amrapBlockOf(r.log).exercises.map((e) => e.sets[0]!.actualReps)).toEqual(amrapBlockOf(endedThere).exercises.map((e) => e.sets[0]!.actualReps));
    // Everything else is the phone's (the push keeps its revision and its other sets).
    expect(r.log.revision).toBe(local.revision);
    expect(r.log.blocks[0]).toBe(local.blocks[0]);
  });

  it('a server copy saved, or corrected by hand, elsewhere stays', () => {
    const { one, local, blockId } = phone();
    const ended = endAmrap(one, blockId, T0 + 90_000);
    const saved = saveAmrap(ended, blockId, T0 + 2 * MIN);
    expect(keepServerAmraps(local, saved).held).toEqual([blockId]);
    const draft = draftTotal(amrapEndDraft(amrapBlockOf(ended))!, 0, 9);
    const corrected = applyAmrapEnd(ended, blockId, draft, T0 + 2 * MIN);
    expect(keepServerAmraps(local, corrected).held).toEqual([blockId]);
  });

  it('a clock started again elsewhere (another start) stays', () => {
    const { base, local, blockId } = phone();
    const other = startAmrap(base, blockId, T0 + 30_000);
    expect(keepServerAmraps(local, other).held).toEqual([blockId]);
  });
});
