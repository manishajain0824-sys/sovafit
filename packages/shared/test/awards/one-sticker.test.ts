import { describe, expect, it } from 'vitest';
import { oneStickerRule, planAward } from '../../src/awards/award';
import type { AwardInput, AwardResult } from '../../src/awards/award';
import type { Bonus, QueuedBonus } from '../../src/awards/bonus';
import { STICKERS } from '../../src/awards/catalogue';
import { awardedStickers } from '../../src/awards/history';
import { DROP_CHANCE, DROP_CHANCE_BEFORE_ONE_STICKER, rollDrop } from '../../src/awards/rolls';
import { mkLog, stats } from './helpers';

// One sticker per workout (product owner, 2026-11-28): a workout finished at or after app_config.one_sticker_from
// gives its ladder animal OR one bonus sticker, never both. Workouts finished before it keep the old rule.

const FINISHED = '2026-11-05T11:00:00.000Z'; // mkLog's finish time
const CUTOFF = '2026-11-05T00:00:00.000Z'; // before it: the new rule applies
const LATER_CUTOFF = '2026-11-06T00:00:00.000Z'; // after it: the old rule applies
const LEGEND = STICKERS.find((s) => s.kind === 'legend')!.key;

const landmark = (key: string): Bonus => ({ kind: 'landmark', key, value: null });
const rare = (key: string): Bonus => ({ kind: 'rare', key, value: null });
const legend = (key: string): Bonus => ({ kind: 'legend', key, value: null });

let n = 0;
const queued = (b: Bonus, earnedAt = '2026-11-01T10:00:00.000Z'): QueuedBonus => ({
  ...b,
  id: `q${++n}`,
  earnedLogId: `log-${n}`,
  earnedAt,
  seq: n,
});

const sets = (k: number, w = 60, r = 10) => Array.from({ length: k }, () => ({ w, r })); // 600 kg a set
const base = (over: Partial<AwardInput> = {}): AwardInput => ({
  log: mkLog([{ sets: sets(5) }]), // 3,000 kg, qualifying
  owned: new Map<string, { count: number; shiny: boolean }>(),
  prHistory: [],
  firstLogOfExercise: new Set<string>(),
  statsBefore: stats(),
  statsAfter: stats(),
  rng: () => 0.5,
  ladderHistory: [],
  keepLadder: null,
  oneStickerFrom: CUTOFF,
  ...over,
});

const stickerCount = (a: AwardResult) => awardedStickers(a).length;

describe('oneStickerRule', () => {
  it('applies to workouts finished at or after the cutoff, never with no cutoff', () => {
    expect(oneStickerRule(FINISHED, CUTOFF)).toBe(true);
    expect(oneStickerRule(FINISHED, FINISHED)).toBe(true);
    expect(oneStickerRule(FINISHED, LATER_CUTOFF)).toBe(false);
    expect(oneStickerRule(FINISHED, null)).toBe(false);
    expect(oneStickerRule(FINISHED, undefined)).toBe(false);
    expect(oneStickerRule(null, CUTOFF)).toBe(false);
  });
  it('reads timestamps the way Postgres sends them', () => {
    expect(oneStickerRule('2026-11-05 11:00:00.123456+00', '2026-11-05 11:00:00+00')).toBe(true);
    expect(oneStickerRule('2026-11-05 10:59:59.999+00', '2026-11-05 11:00:00+00')).toBe(false);
  });
});

describe('planAward: one sticker per workout', () => {
  it('no bonus due: the ladder animal, as before', () => {
    const a = planAward(base()).award;
    expect(a.ladder).toMatchObject({ isNew: true, count: 1 });
    expect(stickerCount(a)).toBe(1);
  });

  it('a bonus earned now replaces the animal; the rest it earned wait', () => {
    const p = planAward(base({ statsBefore: stats({ streak: 3 }), statsAfter: stats({ streak: 4 }) }));
    expect(p.award.ladder).toBeNull();
    expect(p.award.landmarks).toEqual(['colosseum']);
    expect(awardedStickers(p.award)).toEqual([{ key: 'colosseum', shiny: false }]);
  });

  it('marks the award when the rule applied, and only then', () => {
    expect(planAward(base()).award.oneSticker).toBe(true);
    expect(planAward(base({ oneStickerFrom: LATER_CUTOFF })).award).not.toHaveProperty('oneSticker');
    expect(planAward(base({ oneStickerFrom: null })).award).not.toHaveProperty('oneSticker');
  });

  it('several stickers due at once (no milestone): one is given, the rest wait, no animal', () => {
    const q = [queued(rare('quokka')), queued(landmark('petra'))];
    const p = planAward(base({ bonusQueue: q, statsBefore: stats({ workouts: 3, streak: 3 }), statsAfter: stats({ workouts: 4, streak: 4 }) }));
    expect(p.award.milestone).toBeNull();
    expect(p.award.ladder).toBeNull();
    expect(p.award.landmarks).toEqual(['petra']); // the waiting landmark before the new one, both before the rare find
    expect(p.fromQueue).toBe(q[1]!.id);
    expect(p.enqueue).toEqual([landmark('colosseum')]);
    expect(awardedStickers(p.award)).toEqual([{ key: 'petra', shiny: false }]);
  });

  it('a waiting bonus replaces the animal and comes off the queue', () => {
    const q = [queued(rare('quokka'))];
    const p = planAward(base({ bonusQueue: q }));
    expect(p.award.ladder).toBeNull();
    expect(p.award.rare).toEqual(['quokka']);
    expect(p.fromQueue).toBe(q[0]!.id);
  });

  it('drains the queue one per workout, then the animals come back', () => {
    let queue: QueuedBonus[] = [queued(landmark('petra')), queued(rare('quokka')), queued(rare('axolotl'))];
    const given: string[] = [];
    for (let k = 0; k < 4; k++) {
      const log = mkLog([{ sets: sets(5) }], { finishedAt: `2026-11-0${5 + k}T11:00:00.000Z` });
      const p = planAward(base({ log, bonusQueue: queue }));
      expect(stickerCount(p.award)).toBe(1);
      given.push(p.award.ladder ? 'animal' : awardedStickers(p.award)[0]!.key);
      queue = queue.filter((q) => q.id !== p.fromQueue);
    }
    expect(given).toEqual(['petra', 'quokka', 'axolotl', 'animal']);
  });

  it('a milestone is not a sticker: the animal stays, and a waiting sticker keeps waiting', () => {
    const q = [queued(rare('quokka'))];
    const p = planAward(base({ bonusQueue: q, statsBefore: stats({ workouts: 0 }), statsAfter: stats({ workouts: 1 }) }));
    expect(p.award.milestone).toBe(1);
    expect(p.award.ladder).not.toBeNull();
    expect(p.award.rare).toEqual([]);
    expect(p.fromQueue).toBeNull();
    expect(stickerCount(p.award)).toBe(1);
  });

  it('a random drop replaces the animal, and no shiny is rolled for an animal not given', () => {
    let calls = 0;
    const p = planAward(base({ rng: () => (calls++, 0.001) }));
    expect(p.award.drop).toBe('pink-river-dolphin');
    expect(p.award.ladder).toBeNull();
    expect(calls).toBe(2); // the drop roll and which drop: no shiny roll
    expect(stickerCount(p.award)).toBe(1);
  });

  it('no drop hit: the animal, with its shiny roll', () => {
    const p = planAward(base({ rng: () => 0.04 })); // misses the drop, hits the 1-in-20 shiny
    expect(p.award.drop).toBeNull();
    expect(p.award.ladder?.shiny).toBe(true);
  });

  it('drops are rarer under the new rule: a roll that hit before misses now', () => {
    const roll = (DROP_CHANCE + DROP_CHANCE_BEFORE_ONE_STICKER) / 2;
    expect(planAward(base({ rng: () => roll })).award.drop).toBeNull();
    expect(planAward(base({ rng: () => roll, oneStickerFrom: null })).award.drop).not.toBeNull();
  });

  it('never gives more than one sticker, whatever is earned and waiting', () => {
    const q = [queued(rare('quokka')), queued(landmark('petra')), queued(legend(LEGEND))];
    for (const rng of [() => 0.001, () => 0.5, () => 0.99]) {
      const p = planAward(
        base({ rng, bonusQueue: q, newStickers: true, statsBefore: stats({ workouts: 9, streak: 3 }), statsAfter: stats({ workouts: 10, streak: 4 }) }),
      );
      expect(stickerCount(p.award)).toBeLessThanOrEqual(1);
    }
  });

  it('a waiting Legend replaces the animal only while the new stickers are on', () => {
    const q = [queued(legend(LEGEND))];
    const on = planAward(base({ bonusQueue: q, newStickers: true }));
    expect(on.award.legends).toEqual([LEGEND]);
    expect(on.award.ladder).toBeNull();
    const off = planAward(base({ bonusQueue: q, newStickers: false }));
    expect(off.award.legends).toBeUndefined();
    expect(off.award.ladder).not.toBeNull();
    expect(off.fromQueue).toBeNull();
    expect(off.discard).toEqual([]); // still waiting for when they are on
  });

  it('a workout below the lightest animal still gets its bonus', () => {
    const log = mkLog([{ trackingType: 'distance', sets: sets(6) }]);
    const p = planAward(base({ log, bonusQueue: [queued(rare('quokka'))] }));
    expect(p.award).toMatchObject({ ladder: null, rare: ['quokka'] });
  });
});

describe('planAward: the cutoff', () => {
  const busy = { statsBefore: stats({ streak: 3 }), statsAfter: stats({ streak: 4 }) };

  it('a workout finished before the cutoff keeps the old rule: animal plus one bonus', () => {
    const a = planAward(base({ ...busy, oneStickerFrom: LATER_CUTOFF })).award;
    expect(a.ladder).not.toBeNull();
    expect(a.landmarks).toEqual(['colosseum']);
    expect(stickerCount(a)).toBe(2);
  });

  it('no cutoff given at all (how the rule ships: app_config.one_sticker_from null): the old rule', () => {
    const withoutCutoff = base(busy);
    delete withoutCutoff.oneStickerFrom;
    const a = planAward(withoutCutoff).award;
    expect(a.ladder).not.toBeNull();
    expect(a.landmarks).toEqual(['colosseum']);
    expect(stickerCount(a)).toBe(2);
  });

  it('no cutoff (null): the old rule for every workout, with the old drop chance', () => {
    const a = planAward(base({ ...busy, oneStickerFrom: null })).award;
    expect(stickerCount(a)).toBe(2);
    const lucky = planAward(base({ rng: () => 0.001, oneStickerFrom: null })).award;
    expect(lucky.ladder?.shiny).toBe(true);
    expect(lucky.drop).toBe('pink-river-dolphin');
  });
});

describe('planAward: re-awards (a correction, a re-finish)', () => {
  const stored = (over: Partial<AwardResult>): AwardResult => ({
    ladder: null,
    drop: null,
    rare: [],
    landmarks: [],
    milestone: null,
    prs: [],
    volumeKg: 3000,
    ...over,
  });
  const rhino = { key: 'rhino', multiple: 1.3, isNew: true, count: 1, shiny: false };

  it('a rule workout whose bonus replaced the animal never gets an animal later', () => {
    const p = planAward(base({ stored: stored({ rare: ['quokka'], oneSticker: true }), keepLadder: null }));
    expect(p.award.ladder).toBeNull();
    expect(p.award.oneSticker).toBe(true);
    expect(p.award.rare).toEqual(['quokka']);
  });

  it('a rule re-award keeps the stored bonus and leaves the queue alone', () => {
    const q = [queued(landmark('petra'))];
    const p = planAward(base({ stored: stored({ rare: ['quokka'], oneSticker: true }), bonusQueue: q, rng: () => 0.001 }));
    expect(p.award).toMatchObject({ ladder: null, rare: ['quokka'], landmarks: [], drop: null });
    expect([p.fromQueue, p.enqueue, p.discard]).toEqual([null, [], []]);
  });

  it('follows the stored rule, not the cutoff now: moving or clearing the cutoff never adds a skipped animal', () => {
    const skipped = stored({ rare: ['quokka'], oneSticker: true });
    for (const oneStickerFrom of [null, LATER_CUTOFF, CUTOFF]) {
      expect(planAward(base({ stored: skipped, keepLadder: null, oneStickerFrom })).award.ladder).toBeNull();
    }
  });

  it('a workout first awarded under the old rule keeps it, even if a cutoff now covers it', () => {
    const p = planAward(base({ stored: stored({ rare: ['quokka'] }), keepLadder: null, oneStickerFrom: CUTOFF }));
    expect(p.award.ladder).not.toBeNull();
    expect(p.award).not.toHaveProperty('oneSticker');
  });

  it('a rule workout keeps its animal, even with a bonus due now', () => {
    const p = planAward(base({ stored: stored({ ladder: rhino, oneSticker: true }), keepLadder: 'rhino', bonusQueue: [queued(rare('quokka'))] }));
    expect(p.award.ladder?.key).toBe('rhino');
  });

  it('a too-light rule workout with no bonus gets its animal when corrected up, whatever is waiting', () => {
    const p = planAward(base({ stored: stored({ volumeKg: 0, oneSticker: true }), keepLadder: null, bonusQueue: [queued(rare('quokka'))] }));
    expect(p.award.ladder).not.toBeNull();
    expect(stickerCount(p.award)).toBe(1);
  });

  it('an old workout (finished before the cutoff) is worked out exactly as before', () => {
    const over = { ...{ statsBefore: stats({ streak: 3 }), statsAfter: stats({ streak: 4 }) }, stored: stored({ ladder: rhino, landmarks: ['colosseum'] }), keepLadder: 'rhino' };
    const before = planAward(base({ ...over, oneStickerFrom: null }));
    const after = planAward(base({ ...over, oneStickerFrom: LATER_CUTOFF }));
    expect(after).toEqual(before);
    expect(after.award.ladder?.key).toBe('rhino');
    expect(after.award.landmarks).toEqual(['colosseum']);
  });
});

describe('rollDrop', () => {
  it('uses the chance it is given, the new one by default', () => {
    expect(DROP_CHANCE).toBe(1 / 200);
    expect(DROP_CHANCE_BEFORE_ONE_STICKER).toBe(1 / 100);
    expect(rollDrop(() => 0.007, new Set())).toBeNull();
    expect(rollDrop(() => 0.007, new Set(), DROP_CHANCE_BEFORE_ONE_STICKER)).not.toBeNull();
    expect(rollDrop(() => DROP_CHANCE, new Set())).not.toBeNull();
  });
});
