import { describe, expect, it } from 'vitest';
import { planAward, revealCards } from '../../src/awards/award';
import type { AwardInput } from '../../src/awards/award';
import type { QueuedBonus } from '../../src/awards/bonus';
import { BONUS_PRIORITY } from '../../src/awards/bonus';
import { STICKERS, collectionSize, newStickersOn } from '../../src/awards/catalogue';
import { awardContext, awardedStickers } from '../../src/awards/history';
import { formatMultiple, pickLadderAnimal } from '../../src/awards/ladder';
import { LEGENDS, NO_LEGEND_STATS, legendProgress, legendStatsAt, luckHit, newLegends } from '../../src/awards/legends';
import type { LegendStats } from '../../src/awards/legends';
import { EX_A, EX_B, mkLog, stats } from './helpers';

const EX_C = '00000000-0000-4000-8000-0000000000cc';
const sets = (n: number, w = 100, r = 10) => Array.from({ length: n }, () => ({ w, r }));
const at = (day: string, time = '10:00:00') => `${day}T${time}.000Z`;
/** A completed, qualifying log (5 sets) started and finished on that day (UTC). */
const logOn = (day: string, over: Parameters<typeof mkLog>[1] = {}, start = '10:00:00', w = 100) =>
  mkLog([{ sets: sets(5, w) }], { startedAt: at(day, start), finishedAt: at(day, start.replace(/^(\d\d)/, (h) => String(Math.min(23, Number(h) + 1)).padStart(2, '0'))), ...over });
const legend = (over: Partial<LegendStats> = {}): LegendStats => ({ ...NO_LEGEND_STATS, ...over });
const none = new Set<string>();

describe('the new stickers in the catalogue', () => {
  it('puts the 21 dinosaurs on the ladder at the approved weights', () => {
    const dinos = Object.fromEntries(STICKERS.filter((s) => s.tier === 'dino').map((s) => [s.key, s.weightKg]));
    expect(dinos).toEqual({
      microraptor: 1, compsognathus: 3, velociraptor: 15, pteranodon: 25, oviraptor: 35,
      dilophosaurus: 400, pachycephalosaurus: 450,
      allosaurus: 2000, parasaurolophus: 2500, iguanodon: 3000, stegosaurus: 5000, ankylosaurus: 5500, triceratops: 6000,
      'woolly-mammoth': 6500, spinosaurus: 7500, 't-rex': 8000,
      mosasaurus: 14000, diplodocus: 15000, brachiosaurus: 40000, megalodon: 50000, argentinosaurus: 70000,
    });
    for (const s of STICKERS.filter((x) => x.tier === 'dino')) expect(s.kind).toBe('ladder');
  });
  it('has the 23 Legends with the approved requirements', () => {
    const req = Object.fromEntries(LEGENDS.map((s) => [s.key, s.requirement]));
    expect(req).toEqual({
      phoenix: { kind: 'comeback', days: 14 },
      yeti: { kind: 'winter', value: 12 },
      baku: { kind: 'early', value: 10, hour: 7 },
      jackalope: { kind: 'late', value: 10, hour: 21 },
      chimera: { kind: 'prsInOneWorkout', value: 3 },
      minotaur: { kind: 'prs', value: 10 },
      griffin: { kind: 'prs', value: 50 },
      manticore: { kind: 'prs', value: 100 },
      selkie: { kind: 'streak', value: 6 },
      kelpie: { kind: 'streak', value: 16 },
      sphinx: { kind: 'streak', value: 39 },
      pegasus: { kind: 'streak', value: 52 },
      centaur: { kind: 'workouts', value: 75 },
      dragon: { kind: 'workouts', value: 100 },
      kitsune: { kind: 'workouts', value: 150 },
      qilin: { kind: 'workouts', value: 200 },
      hydra: { kind: 'workouts', value: 300 },
      cerberus: { kind: 'workouts', value: 500 },
      roc: { kind: 'volume', value: 2_500_000 },
      'loch-ness-monster': { kind: 'volume', value: 5_000_000 },
      kraken: { kind: 'volume', value: 10_000_000 },
      mermaid: { kind: 'luck', oneIn: 150 },
      unicorn: { kind: 'luck', oneIn: 200 },
    });
  });
  it('names the culture of origin in every Legend fact', () => {
    for (const s of LEGENDS) expect(s.fact, s.key).toMatch(/^In [A-Z]/);
  });
});

describe('dinosaurs on the weight ladder', () => {
  it('are left out until the new stickers are on', () => {
    expect(pickLadderAnimal(1.9, [], 'x')).toBeNull();
    expect(pickLadderAnimal(1.9, [], 'x', null, true)?.sticker.key).toBe('microraptor');
  });
  it('share the one ladder sticker per workout with the animals: new first, then the longest ago', () => {
    // 2 kg reaches the microraptor and the rabbit: one each, then the older one again.
    const first = pickLadderAnimal(2, [], 'seed-a', null, true)!.sticker.key;
    expect(['microraptor', 'rabbit']).toContain(first);
    const second = pickLadderAnimal(2, [first], 'seed-b', null, true)!.sticker.key;
    expect(new Set([first, second])).toEqual(new Set(['microraptor', 'rabbit']));
    expect(pickLadderAnimal(2, [first, second], 'seed-c', null, true)!.sticker.key).toBe(first);
  });
  it('keeps a stored dinosaur even while the new stickers are off', () => {
    expect(pickLadderAnimal(9000, [], 'x', 't-rex')?.sticker.key).toBe('t-rex');
  });
  it('reads well in the plural', () => {
    expect(formatMultiple(2, 'T. rex')).toBe('≈ 2 T. rexes');
    expect(formatMultiple(2, 'Pachycephalosaurus')).toBe('≈ 2 Pachycephalosauruses');
    expect(formatMultiple(2, 'Woolly mammoth')).toBe('≈ 2 Woolly mammoths');
    expect(formatMultiple(2.5, 'Walrus')).toBe('≈ 2.5 Walruses');
  });
});

describe('legendStatsAt', () => {
  const tz = 'UTC';
  it('counts a qualifying workout after at least 14 whole days off as a comeback, never the first', () => {
    expect(legendStatsAt([logOn('2026-11-01')], tz, new Map()).comebacks).toBe(0);
    // Back on the 15th: only 13 days off.
    expect(legendStatsAt([logOn('2026-11-01'), logOn('2026-11-15')], tz, new Map()).comebacks).toBe(0);
    // Back on the 16th: 14 whole days off.
    expect(legendStatsAt([logOn('2026-11-01'), logOn('2026-11-16')], tz, new Map()).comebacks).toBe(1);
  });
  it('needs the comeback workout to qualify, and any completed workout ends the break', () => {
    const short = mkLog([{ sets: sets(4) }], { startedAt: at('2026-11-20'), finishedAt: at('2026-11-20', '11:00:00') });
    expect(legendStatsAt([logOn('2026-11-01'), short], tz, new Map()).comebacks).toBe(0);
    expect(legendStatsAt([logOn('2026-11-01'), short, logOn('2026-11-21')], tz, new Map()).comebacks).toBe(0);
  });
  it('counts the best winter, December to February in the client zone', () => {
    const logs = ['2025-12-01', '2026-01-10', '2026-02-28', '2026-03-01', '2026-12-31'].map((d) => logOn(d));
    expect(legendStatsAt(logs, tz, new Map()).bestWinter).toBe(3);
    // 1 March 00:30 in UTC is still 28 February in New York.
    const edge = logOn('2026-03-01', {}, '00:30:00');
    expect(legendStatsAt([edge], 'America/New_York', new Map()).bestWinter).toBe(1);
    expect(legendStatsAt([edge], tz, new Map()).bestWinter).toBe(0);
  });
  it('counts workouts started before 7 am and from 9 pm, local time', () => {
    const logs = [logOn('2026-11-01', {}, '06:59:00'), logOn('2026-11-02', {}, '07:00:00'), logOn('2026-11-03', {}, '21:00:00'), logOn('2026-11-04', {}, '20:59:00')];
    expect(legendStatsAt(logs, tz, new Map())).toMatchObject({ early: 1, late: 1 });
    // 06:30 UTC is 1:30 am in New York (early), 21:30 UTC is 4:30 pm there (not late).
    expect(legendStatsAt([logOn('2026-11-05', {}, '21:30:00')], 'America/New_York', new Map()).late).toBe(0);
  });
  it('counts only qualifying workouts (5+ completed sets) for the winter, early and late counts', () => {
    const short = (day: string, start: string) => mkLog([{ sets: sets(4) }], { startedAt: at(day, start), finishedAt: at(day, start) });
    const logs = [short('2026-12-01', '06:59:00'), short('2026-12-02', '21:30:00'), logOn('2026-12-03', {}, '06:00:00')];
    expect(legendStatsAt(logs, tz, new Map())).toMatchObject({ early: 1, late: 0, bestWinter: 1 });
  });
  it('keeps the most different exercises that set a best in one workout', () => {
    const a = logOn('2026-11-01');
    const pr = (exerciseId: string) => ({ exerciseId, kind: 'heaviest' as const, valueKg: 1, reps: 1, logId: a.id, achievedAt: a.finishedAt! });
    const prs = new Map([[a.id, [pr(EX_A), pr(EX_A), pr(EX_B), pr(EX_C)]]]);
    expect(legendStatsAt([a], tz, prs).bestPrExercises).toBe(3);
  });
});

describe('newLegends', () => {
  const log = mkLog([{ sets: sets(5) }]);
  it('gives every count Legend the client has reached and does not own, history included', () => {
    const got = newLegends(stats({ workouts: 120, prCount: 12, bestStreak: 7, lifetimeVolumeKg: 3_000_000 }), legend(), none, log).map((s) => s.key);
    expect(got).toEqual(expect.arrayContaining(['minotaur', 'selkie', 'centaur', 'dragon', 'roc']));
    expect(got).not.toContain('kitsune');
    expect(got).not.toContain('griffin');
  });
  it('never gives one the client owns', () => {
    expect(newLegends(stats({ workouts: 100 }), legend(), new Set(['centaur', 'dragon']), log).map((s) => s.key)).not.toContain('dragon');
  });
  it('gives the special ones from their counts', () => {
    const got = newLegends(stats(), legend({ comebacks: 1, bestWinter: 12, early: 10, late: 10, bestPrExercises: 3 }), none, log).map((s) => s.key);
    expect(got.filter((k) => ['phoenix', 'yeti', 'baku', 'jackalope', 'chimera'].includes(k)).sort()).toEqual(['baku', 'chimera', 'jackalope', 'phoenix', 'yeti']);
    expect(newLegends(stats(), legend({ bestWinter: 11, early: 9, late: 9, bestPrExercises: 2 }), none, log)).toEqual(
      LEGENDS.filter((s) => s.requirement?.kind === 'luck' && luckHit(s.key, s.requirement.oneIn, log.id)),
    );
  });
  it('rolls luck per qualifying workout, seeded by the log id: the same answer every time', () => {
    for (let i = 0; i < 50; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      expect(luckHit('unicorn', 200, id)).toBe(luckHit('unicorn', 200, id));
    }
    // Roughly 1 in 150 over many ids.
    let hits = 0;
    for (let i = 0; i < 30000; i++) if (luckHit('mermaid', 150, `log-${i}`)) hits++;
    expect(hits).toBeGreaterThan(130);
    expect(hits).toBeLessThan(280);
    // A workout under 5 sets never gets luck.
    const hit = Array.from({ length: 5000 }, (_, i) => `log-${i}`).find((id) => luckHit('mermaid', 150, id))!;
    const short = { ...mkLog([{ sets: sets(4) }]), id: hit };
    expect(newLegends(stats(), legend(), none, short).map((s) => s.key)).not.toContain('mermaid');
    expect(newLegends(stats(), legend(), none, { ...mkLog([{ sets: sets(5) }]), id: hit }).map((s) => s.key)).toContain('mermaid');
  });
  it('shows progress for the counted ones', () => {
    expect(legendProgress({ kind: 'workouts', value: 100 }, stats({ workouts: 42 }), legend())).toBe(42);
    expect(legendProgress({ kind: 'winter', value: 12 }, stats(), legend({ bestWinter: 5 }))).toBe(5);
    expect(legendProgress({ kind: 'comeback', days: 14 }, stats(), legend())).toBeNull();
    expect(legendProgress({ kind: 'luck', oneIn: 200 }, stats(), legend())).toBeNull();
  });
});

describe('planAward with the new stickers', () => {
  const base = (over: Partial<AwardInput> = {}): AwardInput => ({
    log: mkLog([{ sets: sets(5, 2, 10) }], { id: '00000000-0000-4000-8000-00000000a001' }), // 100 kg, 5 sets
    owned: new Map(),
    prHistory: [],
    firstLogOfExercise: new Set<string>(),
    statsBefore: stats({ workouts: 100 }),
    statsAfter: stats({ workouts: 101 }),
    rng: () => 0.99,
    ladderHistory: [],
    ...over,
  });

  it('gives no Legend and no dinosaur while they are off', () => {
    const p = planAward(base({ log: mkLog([{ sets: sets(5, 0.2, 1) }]), statsBefore: stats(), statsAfter: stats({ workouts: 500, prCount: 100 }), owned: new Map(['axolotl', 'pangolin', 'white-tiger', 'fennec-fox', 'snowy-owl'].map((k) => [k, { count: 1, shiny: false }])) })); // 1 kg: only the microraptor reaches
    expect(p.award.ladder).toBeNull();
    expect(p.award.legends).toBeUndefined();
    expect(p.enqueue).toEqual([]);
  });
  it('gives the Dragon to a client already past 100 workouts, on top of the ladder sticker', () => {
    const p = planAward(base({ newStickers: true, owned: new Map([['centaur', { count: 1, shiny: false }]]) }));
    expect(p.award.ladder).not.toBeNull();
    expect(p.award.legends).toEqual(['dragon']);
    expect(awardedStickers(p.award).map((s) => s.key)).toContain('dragon');
    expect(revealCards(p.award).map((c) => c.type)).toEqual(['ladder', 'legend']);
  });
  it('gives one bonus per workout: several Legends wait in the queue, one per later workout', () => {
    const p = planAward(base({ newStickers: true }));
    expect(p.award.legends).toEqual(['centaur']);
    // Highest priority first: the Dragon waits ahead of the rare finds the 101 workouts also earned.
    expect(p.enqueue[0]).toEqual({ kind: 'legend', key: 'dragon', value: null });
    expect(p.enqueue.filter((b) => b.kind === 'legend')).toHaveLength(1);
  });
  it('ranks a Legend after the milestone and before landmarks, rare finds and drops', () => {
    expect(BONUS_PRIORITY.filter((k) => ['milestone', 'legend', 'landmark', 'rare', 'drop'].includes(k))).toEqual(['milestone', 'legend', 'landmark', 'rare', 'drop']);
    const p = planAward(base({ newStickers: true, statsBefore: stats({ workouts: 99 }), statsAfter: stats({ workouts: 100 }), owned: new Map([['centaur', { count: 1, shiny: false }]]) }));
    expect(p.award.milestone).toBe(100);
    expect(p.award.legends).toBeUndefined();
    expect(p.enqueue[0]).toEqual({ kind: 'legend', key: 'dragon', value: null });
  });
  it('leaves a waiting Legend in the queue while the new stickers are off', () => {
    const q: QueuedBonus = { id: 'q1', kind: 'legend', key: 'dragon', value: null, earnedLogId: 'other', earnedAt: '2026-11-01T10:00:00.000Z', seq: 1 };
    const off = planAward(base({ statsBefore: stats(), statsAfter: stats(), bonusQueue: [q] }));
    expect(off.award.legends).toBeUndefined();
    expect(off.fromQueue).toBeNull();
    expect(off.discard).toEqual([]);
    const on = planAward(base({ newStickers: true, statsBefore: stats(), statsAfter: stats(), bonusQueue: [q] }));
    expect(on.award.legends).toEqual(['dragon']);
    expect(on.fromQueue).toBe('q1');
  });
});

describe('awardContext', () => {
  it('works out the Legend counts up to and including the log', () => {
    const a = logOn('2026-11-01');
    const b = logOn('2026-11-20', {}, '05:00:00');
    const later = logOn('2026-12-24', {}, '22:00:00');
    const ctx = awardContext([a, b, later], b.id, 'UTC', '2026-12-25T00:00:00.000Z');
    expect(ctx.legendStats).toMatchObject({ comebacks: 1, early: 1, late: 0, bestWinter: 0 });
  });
});

describe('the new-stickers switch', () => {
  it('is on once the minimum build reaches the first build with the new stickers', () => {
    expect(newStickersOn({ ios_min_build: 14, new_stickers_min_build: 14 })).toBe(true);
    expect(newStickersOn({ ios_min_build: 15, new_stickers_min_build: 14 })).toBe(true);
    expect(newStickersOn({ ios_min_build: 13, new_stickers_min_build: 14 })).toBe(false);
  });
  it('is off when switched off or unreadable', () => {
    expect(newStickersOn({ ios_min_build: 14, new_stickers_min_build: null })).toBe(false);
    expect(newStickersOn({ ios_min_build: 14 })).toBe(false);
    expect(newStickersOn(null)).toBe(false);
    expect(newStickersOn('x')).toBe(false);
  });
  it('sizes the collection: 60 while off, 104 once on', () => {
    expect(collectionSize(false)).toBe(60);
    expect(collectionSize(true)).toBe(104);
  });
});
