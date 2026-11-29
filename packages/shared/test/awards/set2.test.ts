import { describe, expect, it } from 'vitest';
import { awardBonusStickers, planAward, revealCards } from '../../src/awards/award';
import type { AwardInput, AwardResult } from '../../src/awards/award';
import type { Bonus, QueuedBonus } from '../../src/awards/bonus';
import { pickBonus } from '../../src/awards/bonus';
import {
  LANDMARK_JOURNEY,
  STICKERS,
  collectionSize,
  landmarkJourney,
  stickerSet2On,
  stickerShown,
} from '../../src/awards/catalogue';
import { awardedStickers } from '../../src/awards/history';
import { pickLadderAnimal } from '../../src/awards/ladder';
import {
  SEASON_DATES,
  firstsEarned,
  milestoneCount,
  milestoneSticker,
  nightSession,
  pickLightAnimal,
  prStickersCrossed,
  seasonalEarned,
  seasonsOn,
  thanksgivingDay,
  usedDropSet,
  usedSuperset,
} from '../../src/awards/set2';
import { journeyStep } from '../../src/awards/streak';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { mkLog, stats } from './helpers';

// Sticker set 2 (docs/superpowers/specs/2026-11-28-sticker-set-2-design.md).

const CUTOFF = '2026-09-01T00:00:00.000Z'; // before the logs' finish: the one-sticker rule applies
// A day in no seasonal window, in the morning (mkLog's own date is in Diwali week).
const plain = (log: WorkoutLogDoc): WorkoutLogDoc => ({ ...log, startedAt: '2026-09-15T10:00:00.000Z', finishedAt: '2026-09-15T11:00:00.000Z', lastActivityAt: '2026-09-15T11:00:00.000Z' });
const bodyweight = (n: number) => plain(mkLog([{ trackingType: 'reps', sets: Array.from({ length: n }, () => ({ w: 0, r: 10 })) }]));
const heavy = () => plain(mkLog([{ sets: Array.from({ length: 5 }, () => ({ w: 60, r: 10 })) }])); // 3,000 kg
const owned = (...keys: string[]) => new Map(keys.map((k) => [k, { count: 1, shiny: false }]));

const base = (over: Partial<AwardInput> = {}): AwardInput => ({
  log: heavy(),
  owned: new Map(),
  prHistory: [],
  firstLogOfExercise: new Set<string>(),
  statsBefore: stats(),
  statsAfter: stats(),
  rng: () => 0.5,
  ladderHistory: [],
  keepLadder: null,
  oneStickerFrom: CUTOFF,
  stickerSet2: true,
  timeZone: 'UTC',
  ...over,
});

let n = 0;
const queued = (b: Bonus, earnedAt = '2026-09-01T10:00:00.000Z'): QueuedBonus => ({ ...b, id: `q${++n}`, earnedLogId: `l${n}`, earnedAt, seq: n });

const withTimes = (log: WorkoutLogDoc, startedAt: string, finishedAt: string): WorkoutLogDoc => ({ ...log, startedAt, finishedAt, lastActivityAt: finishedAt });

describe('the gate (app_config.sticker_set2_min_build)', () => {
  it('is on only once the minimum build reaches it; null, missing or bad is off', () => {
    expect(stickerSet2On({ ios_min_build: 20, sticker_set2_min_build: 20 })).toBe(true);
    expect(stickerSet2On({ ios_min_build: 21, sticker_set2_min_build: 20 })).toBe(true);
    expect(stickerSet2On({ ios_min_build: 19, sticker_set2_min_build: 20 })).toBe(false);
    expect(stickerSet2On({ ios_min_build: 20, sticker_set2_min_build: null })).toBe(false);
    expect(stickerSet2On({ ios_min_build: 20 })).toBe(false);
    expect(stickerSet2On({ ios_min_build: 20, sticker_set2_min_build: 0 })).toBe(false);
    expect(stickerSet2On(null)).toBe(false);
  });
  it('keeps the Zoo book at 60 / 104 until set 2 is on, then adds its 30', () => {
    expect(collectionSize(false)).toBe(60);
    expect(collectionSize(true)).toBe(104);
    expect(collectionSize(true, true)).toBe(134);
    expect(collectionSize(false, true)).toBe(90);
    const fox = STICKERS.find((s) => s.key === 'red-fox')!;
    expect(stickerShown(fox, true, false)).toBe(false);
    expect(stickerShown(fox, false, true)).toBe(true);
  });
  it('ends the journey at week 52 until set 2 is on', () => {
    expect(landmarkJourney(false)).toBe(LANDMARK_JOURNEY);
    expect(landmarkJourney(true).at(-1)).toEqual({ week: 104, key: 'gateway-arch' });
    expect(journeyStep(52).next).toBeNull();
    expect(journeyStep(52, true).next).toEqual({ week: 60, key: 'gateway-of-india' });
    expect(journeyStep(60, true).reached).toEqual(['gateway-of-india']);
    expect(landmarkJourney(true).slice(-6).map((j) => j.week)).toEqual([60, 68, 78, 88, 96, 104]);
    expect(journeyStep(60).reached).toEqual([]);
  });
  it('gives none of set 2 while it is off, and leaves a waiting set-2 bonus queued', () => {
    const q = [queued({ kind: 'pr', key: 'bull', value: null }), queued({ kind: 'milestone', key: 'red-fox', value: 5 })];
    const p = planAward(base({ stickerSet2: false, log: bodyweight(3), bonusQueue: q, statsBefore: stats({ prCount: 0 }), statsAfter: stats({ prCount: 1 }) }));
    expect(p.award.ladder).toBeNull();
    expect(p.award.specials).toBeUndefined();
    expect(p.fromQueue).toBeNull();
    expect(p.discard).toEqual([]);
  });
  it('keeps a waiting landmark after week 52 queued while set 2 is off, and gives it once it is on', () => {
    const q = [queued({ kind: 'landmark', key: 'gateway-of-india', value: null })];
    const off = planAward(base({ stickerSet2: false, bonusQueue: q }));
    expect(off.award.landmarks).toEqual([]);
    expect(off.award.ladder).not.toBeNull();
    expect(off.fromQueue).toBeNull();
    expect(off.discard).toEqual([]);
    const on = planAward(base({ bonusQueue: q }));
    expect(on.award.landmarks).toEqual(['gateway-of-india']);
    expect(on.award.ladder).toBeNull();
    expect(on.fromQueue).toBe(q[0]!.id);
  });
});

describe('1. light animals (completed sets)', () => {
  it('opens Hummingbird at 1 set, Mouse 3, Frog 6, Squirrel 10, Hedgehog 15', () => {
    expect(pickLightAnimal(1, [], 'a')?.key).toBe('hummingbird');
    const all = ['hummingbird', 'mouse', 'frog', 'squirrel'];
    expect(pickLightAnimal(14, all, 'a')?.key).toBe('hummingbird'); // all owned: the oldest
    expect(pickLightAnimal(15, all, 'a')?.key).toBe('hedgehog'); // the new one first
    expect(pickLightAnimal(0, [], 'a')).toBeNull();
  });
  it('is never on the volume ladder', () => {
    expect(pickLadderAnimal(1_000_000, [], 'x', null, true)?.sticker.tier).not.toBe('light');
    expect(pickLadderAnimal(0.5, [], 'x', null, true)).toBeNull();
  });
  it('gives every bodyweight workout an animal, with its sets, once set 2 is on', () => {
    const p = planAward(base({ log: bodyweight(1) }));
    expect(p.award.ladder).toMatchObject({ key: 'hummingbird', multiple: 1, sets: 1, isNew: true, count: 1 });
    expect(planAward(base({ log: bodyweight(1), stickerSet2: false })).award.ladder).toBeNull();
  });
  it('still gives a volume animal when the volume reaches one', () => {
    expect(planAward(base()).award.ladder?.key).not.toMatch(/hummingbird|mouse|frog|squirrel|hedgehog/);
  });
  it('keeps a stored light animal forever, even when a correction adds weight or the gate is off', () => {
    const stored = planAward(base({ log: bodyweight(3) })).award;
    const key = stored.ladder!.key;
    const again = planAward(base({ keepLadder: key, stored, stickerSet2: false }));
    expect(again.award.ladder).toMatchObject({ key, multiple: 1 });
  });
});

describe('1b. a correction after set 2 is on (spec: "Corrections of older awards")', () => {
  it('backfills a light animal on an old award that had nothing, once, but never next to a bonus sticker', () => {
    // Awarded while set 2 was off: too light for any animal, no bonus.
    const old = planAward(base({ log: bodyweight(4), stickerSet2: false })).award;
    expect(old.ladder).toBeNull();
    const fixed = planAward(base({ log: bodyweight(4), stored: old }));
    expect(fixed.award.ladder).toMatchObject({ multiple: 1, sets: 4 });
    expect(fixed.enqueue).toEqual([]);
    // Once: the next correction keeps that animal.
    const key = fixed.award.ladder!.key;
    expect(planAward(base({ log: bodyweight(4), stored: fixed.award, keepLadder: key })).award.ladder?.key).toBe(key);
    // One per workout: an award whose bonus sticker took the animal's place gets none.
    const withBonus = planAward(base({ log: bodyweight(4), stickerSet2: false, coachLogged: true, newStickers: true, statsBefore: stats({ streak: 0 }), statsAfter: stats({ streak: 1 }) })).award;
    expect(awardBonusStickers(withBonus)).toEqual(['chichen-itza']);
    expect(planAward(base({ log: bodyweight(4), stored: withBonus })).award.ladder).toBeNull();
  });
});

describe('2. workout milestones', () => {
  const COUNTS = [1, 5, 10, 20, 40, 50, 100, 125, 250, 750];
  it('celebrates the sticker counts only with set 2; the sticker comes at counts no rare find or Legend uses', () => {
    expect(COUNTS.map((c) => milestoneCount(c, false))).toEqual([1, null, 10, null, null, 50, 100, null, null, null]);
    expect(COUNTS.map((c) => milestoneCount(c, true))).toEqual(COUNTS);
    expect(COUNTS.map((c) => milestoneSticker(c, true))).toEqual([
      null, 'red-fox', null, 'wolf', 'brown-bear', null, null, 'giant-tortoise', 'harpy-eagle', 'simurgh',
    ]);
    expect(milestoneSticker(5, false)).toBeNull();
    const taken = new Set(
      STICKERS.filter((s) => (s.kind === 'rare' || s.kind === 'legend') && s.requirement?.kind === 'workouts').map((s) => (s.requirement as { value: number }).value),
    );
    for (const s of STICKERS.filter((x) => x.kind === 'milestone')) expect(taken.has((s.requirement as { value: number }).value), s.key).toBe(false);
    const prTaken = new Set(
      STICKERS.filter((s) => (s.kind === 'rare' || s.kind === 'legend') && s.requirement?.kind === 'prs').map((s) => (s.requirement as { value: number }).value),
    );
    for (const s of STICKERS.filter((x) => x.kind === 'pr')) expect(prTaken.has((s.requirement as { value: number }).value), s.key).toBe(false);
  });
  it('gives the milestone sticker in the animal\'s place, with the celebration', () => {
    const p = planAward(base({ statsBefore: stats({ workouts: 4 }), statsAfter: stats({ workouts: 5 }) }));
    expect(p.award.milestone).toBe(5);
    expect(p.award.specials).toEqual(['red-fox']);
    expect(p.award.ladder).toBeNull();
    expect(awardedStickers(p.award)).toEqual([{ key: 'red-fox', shiny: false }]);
  });
  it('keeps #1, #10, a milestone while set 2 is off and an owned milestone sticker as a celebration with the animal', () => {
    for (const over of [
      { statsBefore: stats({ workouts: 0 }), statsAfter: stats({ workouts: 1 }) },
      { statsBefore: stats({ workouts: 9 }), statsAfter: stats({ workouts: 10 }) },
      { statsBefore: stats({ workouts: 9 }), statsAfter: stats({ workouts: 10 }), stickerSet2: false },
      { statsBefore: stats({ workouts: 4 }), statsAfter: stats({ workouts: 5 }), stickerSet2: true, owned: owned('red-fox') },
    ]) {
      const p = planAward(base(over));
      expect(p.award.milestone).not.toBeNull();
      expect(p.award.specials).toBeUndefined();
      expect(p.award.ladder).not.toBeNull();
    }
  });
  it('is not celebrated at 5 while set 2 is off', () => {
    const p = planAward(base({ stickerSet2: false, statsBefore: stats({ workouts: 4 }), statsAfter: stats({ workouts: 5 }) }));
    expect(p.award.milestone).toBeNull();
    expect(p.award.specials).toBeUndefined();
    expect(p.enqueue).toEqual([]);
  });
  it('is not given for a count already passed (no backlog)', () => {
    // 30 workouts, owning neither the Red fox (5) nor the Wolf (20): the 31st earns neither. (It owns the rare finds
    // for 10 and 25 workouts, which past history does earn.)
    const rares = owned('axolotl', 'pangolin');
    const p = planAward(base({ owned: rares, statsBefore: stats({ workouts: 30 }), statsAfter: stats({ workouts: 31 }) }));
    expect(p.award.milestone).toBeNull();
    expect(p.award.specials).toBeUndefined();
    expect(p.award.ladder).not.toBeNull();
    expect(p.enqueue).toEqual([]);
    // The 40th earns the Brown bear only, still not the passed ones.
    const at40 = planAward(base({ owned: rares, statsBefore: stats({ workouts: 39 }), statsAfter: stats({ workouts: 40 }) }));
    expect(at40.award.specials).toEqual(['brown-bear']);
    expect(at40.enqueue).toEqual([]);
  });
  it('gives a waiting milestone whose sticker the client got meanwhile as the celebration, with the animal', () => {
    const q = [queued({ kind: 'milestone', key: 'red-fox', value: 5 })];
    const p = planAward(base({ bonusQueue: q, owned: owned('red-fox'), statsBefore: stats({ workouts: 6 }), statsAfter: stats({ workouts: 7 }) }));
    expect(p.fromQueue).toBe(q[0]!.id);
    expect(p.award.milestone).toBe(5);
    expect(p.award.specials).toBeUndefined();
    expect(p.award.ladder).not.toBeNull();
    expect(p.award.oneSticker).toBe(true);
    expect(awardedStickers(p.award)).toHaveLength(1);
  });
});

describe('3. PR stickers', () => {
  it('is earned in the workout where the count crosses, once', () => {
    expect(prStickersCrossed(0, 1, new Set())).toEqual(['bull']);
    expect(prStickersCrossed(18, 21, new Set())).toEqual(['ram']);
    expect(prStickersCrossed(0, 80, new Set())).toEqual(['bull', 'ram', 'golden-mammoth']);
    expect(prStickersCrossed(20, 22, new Set())).toEqual([]);
    expect(prStickersCrossed(0, 1, new Set(['bull']))).toEqual([]);
  });
  it('comes before the Minotaur in the same workout; the Legend waits', () => {
    const p = planAward(base({ newStickers: true, statsBefore: stats({ prCount: 9 }), statsAfter: stats({ prCount: 20 }), owned: owned('fennec-fox') }));
    expect(p.award.specials).toEqual(['ram']);
    expect(p.enqueue).toEqual([{ kind: 'legend', key: 'minotaur', value: null }]);
  });
});

describe('4 and 7. firsts and the Sova owl', () => {
  const tz = 'Asia/Kolkata';
  it('spots a completed drop set and a done superset', () => {
    const drop = mkLog([{ sets: [{ w: 50, r: 10 }, { w: 40, r: 10, type: 'drop' }] }]);
    expect(usedDropSet(drop)).toBe(true);
    const undone = mkLog([{ sets: [{ w: 50, r: 10 }, { w: 40, r: 10, type: 'drop', done: false }] }]);
    expect(usedDropSet(undone)).toBe(false);
    const two = mkLog([{ sets: [{ w: 50, r: 10 }] }, { sets: [{ w: 20, r: 10 }] }]);
    const superset: WorkoutLogDoc = { ...two, blocks: [{ ...two.blocks[0]!, kind: 'superset', exercises: [...two.blocks[0]!.exercises, ...two.blocks[1]!.exercises] }] };
    expect(usedSuperset(superset)).toBe(true);
    const half: WorkoutLogDoc = { ...superset, blocks: [{ ...superset.blocks[0]!, exercises: [superset.blocks[0]!.exercises[0]!, { ...superset.blocks[0]!.exercises[1]!, sets: superset.blocks[0]!.exercises[1]!.sets.map((s) => ({ ...s, completedAt: null })) }] }] };
    expect(usedSuperset(half)).toBe(false);
    expect(usedSuperset(two)).toBe(false);
  });
  it('counts a session started from 9 pm in the client\'s zone (the Jackalope\'s hour)', () => {
    expect(nightSession({ startedAt: '2026-11-05T15:30:00.000Z' }, tz)).toBe(true); // 9:00 pm in India
    expect(nightSession({ startedAt: '2026-11-05T15:29:00.000Z' }, tz)).toBe(false); // 8:59 pm
    expect(nightSession({ startedAt: '2026-11-05T15:30:00.000Z' }, 'UTC')).toBe(false);
  });
  it('earns each first once', () => {
    const log = withTimes(mkLog([{ sets: [{ w: 50, r: 10 }, { w: 40, r: 10, type: 'drop' }] }]), '2026-11-05T21:10:00.000Z', '2026-11-05T22:00:00.000Z');
    expect(firstsEarned(log, { coachLogged: true, timeZone: 'UTC' }, new Set())).toEqual(['waterfall', 'oxpecker-and-rhino', 'sova']);
    expect(firstsEarned(log, { coachLogged: false, timeZone: 'UTC' }, new Set(['waterfall', 'sova']))).toEqual([]);
  });
  it('gives the Sova to the first night workout, not only qualifying ones', () => {
    const log = withTimes(bodyweight(1), '2026-09-15T21:10:00.000Z', '2026-09-15T21:40:00.000Z');
    const p = planAward(base({ log }));
    expect(p.award.specials).toEqual(['sova']);
    expect(planAward(base({ log, owned: owned('sova') })).award.specials).toBeUndefined();
  });
  it('gives a coach-logged session the oxpecker', () => {
    expect(planAward(base({ coachLogged: true })).award.specials).toEqual(['oxpecker-and-rhino']);
    expect(planAward(base({ coachLogged: false })).award.specials).toBeUndefined();
  });
});

describe('5. seasonal', () => {
  it('works out Thanksgiving, matching the table years', () => {
    expect([2026, 2027, 2028, 2029, 2030, 2031].map(thanksgivingDay)).toEqual([
      '2026-11-26', '2027-11-25', '2028-11-23', '2029-11-22', '2030-11-28', '2031-11-27',
    ]);
    expect(Object.keys(SEASON_DATES.diwali)).toEqual(['2026', '2027', '2028', '2029', '2030', '2031']);
  });
  it('finds the windows of a day, New Year week belonging to the January\'s year', () => {
    expect(seasonsOn('2026-12-31')).toEqual([{ key: 'new-year-fireworks', year: 2027 }]);
    expect(seasonsOn('2027-01-04')).toEqual([{ key: 'new-year-fireworks', year: 2027 }]);
    expect(seasonsOn('2027-01-05')).toEqual([]);
    expect(seasonsOn('2026-11-28')).toEqual([{ key: 'thanksgiving-turkey', year: 2026 }]);
    expect(seasonsOn('2026-11-05')).toEqual([{ key: 'diwali-diya', year: 2026 }]);
    expect(seasonsOn('2026-11-12')).toEqual([]);
    expect(seasonsOn('2027-10-30')).toEqual([{ key: 'halloween-bat', year: 2027 }, { key: 'diwali-diya', year: 2027 }]);
    expect(seasonsOn('2028-01-29')).toEqual([{ key: 'lunar-new-year-lantern', year: 2028 }]);
    expect(seasonsOn('2026-12-21')).toEqual([{ key: 'winter-solstice-snowman', year: 2026 }]);
    expect(seasonsOn('2032-11-03')).toEqual([]); // past the table: no Diwali window
  });
  it('uses the client\'s local date', () => {
    const log = { finishedAt: '2026-10-31T20:00:00.000Z' }; // 1:30 am on Nov 1 in India
    expect(seasonalEarned(log, 'UTC', [])).toEqual([{ key: 'halloween-bat', year: 2026 }]);
    expect(seasonalEarned(log, 'Asia/Kolkata', [])).toEqual([]);
  });
  it('is earned once per season year', () => {
    const log = withTimes(heavy(), '2026-11-27T10:00:00.000Z', '2026-11-27T11:00:00.000Z');
    const first = planAward(base({ log }));
    expect(first.award).toMatchObject({ specials: ['thanksgiving-turkey'], seasonYear: 2026, ladder: null });
    const again = planAward(base({ log, owned: owned('thanksgiving-turkey'), seasonsEarned: [{ key: 'thanksgiving-turkey', year: 2026 }] }));
    expect(again.award.specials).toBeUndefined();
    // A new year: owned last year, earned again.
    const nextYear = withTimes(heavy(), '2027-11-25T10:00:00.000Z', '2027-11-25T11:00:00.000Z');
    const p = planAward(base({ log: nextYear, owned: owned('thanksgiving-turkey'), seasonsEarned: [{ key: 'thanksgiving-turkey', year: 2026 }] }));
    expect(p.award).toMatchObject({ specials: ['thanksgiving-turkey'], seasonYear: 2027 });
  });
  it('is not queued twice for the same year, and a waiting one is given later', () => {
    const w = queued({ kind: 'seasonal', key: 'halloween-bat', value: 2026 });
    const p = pickBonus({ earned: [{ kind: 'seasonal', key: 'halloween-bat', value: 2026 }], queue: [w], logId: 'x', finishedAt: '2026-11-05T11:00:00.000Z', owned: new Set() });
    expect(p.fromQueue).toBe(w.id);
    expect(p.enqueue).toEqual([]);
    const later = planAward(base({ bonusQueue: [w] }));
    expect(later.award).toMatchObject({ specials: ['halloween-bat'], seasonYear: 2026 });
    expect(later.fromQueue).toBe(w.id);
  });
});

describe('priority and one sticker per workout', () => {
  it('gives the milestone first, then seasonal, PR, Legend, first, landmark, rare', () => {
    const log = withTimes(heavy(), '2026-11-27T21:30:00.000Z', '2026-11-27T22:00:00.000Z'); // Thanksgiving, night
    const p = planAward(
      base({
        log,
        newStickers: true,
        coachLogged: true,
        statsBefore: stats({ workouts: 4, prCount: 0, streak: 0 }),
        statsAfter: stats({ workouts: 5, prCount: 1, streak: 1 }),
      }),
    );
    expect(p.award.specials).toEqual(['red-fox']);
    expect(p.award.ladder).toBeNull();
    expect(p.enqueue.map((b) => `${b.kind}:${b.key}`)).toEqual([
      'seasonal:thanksgiving-turkey',
      'pr:bull',
      'first:oxpecker-and-rhino',
      'first:sova',
      'landmark:chichen-itza',
    ]);
    expect(awardedStickers(p.award)).toHaveLength(1);
  });
  it('gives the old rule (animal plus one bonus) before the cutoff', () => {
    const p = planAward(base({ oneStickerFrom: null, coachLogged: true }));
    expect(p.award.specials).toEqual(['oxpecker-and-rhino']);
    expect(p.award.ladder).not.toBeNull();
  });
  it('keeps the stored special on a re-award under the rule', () => {
    const first = planAward(base({ coachLogged: true })).award;
    const again = planAward(base({ stored: first, coachLogged: false }));
    expect(again.award.specials).toEqual(['oxpecker-and-rhino']);
    expect(again.award.ladder).toBeNull();
    expect(again.enqueue).toEqual([]);
  });
  it('shows a special on the reveal and counts it as a bonus sticker', () => {
    const r: AwardResult = { ladder: null, drop: null, rare: [], landmarks: [], milestone: 5, prs: [], specials: ['red-fox'] };
    expect(revealCards(r)).toEqual([{ type: 'special', key: 'red-fox' }, { type: 'milestone', value: 5 }]);
    expect(awardBonusStickers(r)).toEqual(['red-fox']);
  });
});
