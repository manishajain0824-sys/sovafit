import { describe, expect, it } from 'vitest';
import { applyAmrapEnd, amrapEndDraft, draftTotal, endAmrap, saveAmrap, startAmrap, tapRound } from '../../src/logs/amrap';
import { completeSet, finishLog } from '../../src/logs/ops';
import { keepServerAmraps } from '../../src/logs/draft-edits';
import { T0, amrapBlockOf, amrapLog, iso } from './amrap-fixture';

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

  it('a server value the phone itself sent (lost answer retried, or a recheck) never holds back what the client did since (fix round 1)', () => {
    const { local, blockId } = phone();
    // Ended on this phone and sent; the save landed but the answer was lost. Meanwhile: Save score.
    const sent = endAmrap(local, blockId, T0 + 4 * MIN);
    const savedNow = saveAmrap(sent, blockId, T0 + 5 * MIN);
    expect(keepServerAmraps(savedNow, sent, sent)).toEqual({ log: savedNow, held: [] });
    // ... or the reps corrected by hand.
    const corrected = applyAmrapEnd(sent, blockId, draftTotal(amrapEndDraft(amrapBlockOf(sent))!, 0, 9), T0 + 5 * MIN);
    expect(keepServerAmraps(corrected, sent, sent)).toEqual({ log: corrected, held: [] });
    // A server value that is not the one sent (ended elsewhere) still stays.
    expect(keepServerAmraps(savedNow, sent, local).held).toEqual([blockId]);
    expect(keepServerAmraps(savedNow, sent).held).toEqual([blockId]);
  });

  it('a 0-round server AMRAP never unticks the only done sets of a finished log (fix round 1)', () => {
    const { log, blockId } = amrapLog();
    const started = startAmrap(log, blockId, T0);
    const done = finishLog(tapRound(started, blockId, T0 + MIN), iso(T0 + 2 * MIN));
    expect(done.status).toBe('completed');
    const zeroThere = endAmrap(started, blockId, T0 + 30_000);
    expect(amrapBlockOf(zeroThere).amrap!.rounds).toBe(0);
    expect(keepServerAmraps(done, zeroThere)).toEqual({ log: done, held: [] });
    // With another done set in the log, the server's AMRAP stays as before.
    const two = amrapLog({ withStraight: true });
    const s2 = startAmrap(two.log, two.blockId, T0);
    const bench = completeSet(tapRound(s2, two.blockId, T0 + MIN), two.log.blocks[0]!.exercises[0]!.sets[0]!.id, iso(T0 + MIN));
    const done2 = finishLog(bench, iso(T0 + 2 * MIN));
    const r = keepServerAmraps(done2, endAmrap(s2, two.blockId, T0 + 30_000));
    expect(r.held).toEqual([two.blockId]);
    expect(r.log.blocks[0]).toBe(done2.blocks[0]);
  });
});
