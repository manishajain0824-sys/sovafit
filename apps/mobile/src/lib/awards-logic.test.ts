import { describe, expect, it } from 'vitest';
import { ladderHistoryBefore, pickLadderAnimal, type AwardResult, type LadderAward } from '@caltracker/shared';
import {
  LEGEND_PILL,
  NEW_PILL,
  awardOrNull,
  buildRevealCards,
  emptyLadderCache,
  ladderAwardsFrom,
  ladderCacheKey,
  parseLadderCache,
  previewLadder,
  withLocalPick,
  withServerAwards,
  withoutLocalPick,
  summaryHero,
  classifyAwardFailure,
  createRevealQueue,
  askQueuedAward,
  collectQueued,
  createSharedCalls,
  finishedLogSaved,
  type AwardCall,
  expired,
  storedOrAskedAward,
  pendingKey,
  prPills,
  summaryStickers,
  surpriseCards,
  milestoneLine,
} from './awards-logic';
import { memoryStorage, sampleLog } from './log-fixtures';

const empty: AwardResult = { ladder: null, drop: null, rare: [], landmarks: [], milestone: null, prs: [] };

// sampleLog's set is a completed or open 60 kg x 8 set; build a completed 1,440 kg log.
function weightedLog(kg: number) {
  const base = sampleLog({ status: 'completed' });
  const ex = base.blocks[0].exercises[0];
  const set = { ...ex.sets[0], actualWeightKg: kg, actualReps: 1, completedAt: '2026-11-05T09:05:00.000Z' };
  return { ...base, finishedAt: '2026-11-05T09:10:00.000Z', blocks: [{ ...base.blocks[0], exercises: [{ ...ex, sets: [set] }] }] };
}
function cardioLog() {
  const base = sampleLog({ status: 'completed' });
  const ex = base.blocks[0].exercises[0];
  const set = { ...ex.sets[0], actualWeightKg: null, actualReps: null, completedAt: '2026-11-05T09:05:00.000Z' };
  return { ...base, blocks: [{ ...base.blocks[0], exercises: [{ ...ex, trackingType: 'time' as const, sets: [set] }] }] };
}

describe('buildRevealCards', () => {
  it('shows the ladder animal from the local log with no server answer, without a pill', () => {
    const cards = buildRevealCards(weightedLog(1440), null, 'lb', []);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ type: 'ladder', lead: 'You lifted 3,175 lb', pill: null });
    expect(cards[0].card?.badge).toBeNull(); // "new" isn't known until the server answers
    expect(cards[0].headline).toMatch(/^\d+(,\d{3})*(\.\d)? .+!$/);
  });

  it('previews the same animal the server picks: same rule, same log id, same history', () => {
    const log = weightedLog(1440);
    const history: LadderAward[] = [
      { logId: 'a', finishedAt: '2026-11-01T10:00:00Z', key: 'cat' },
      { logId: 'b', finishedAt: '2026-11-02T10:00:00Z', key: 'giraffe' },
      // Finished after this log: never counts for it.
      { logId: 'z', finishedAt: '2099-01-01T00:00:00Z', key: 'rabbit' },
    ];
    const server = pickLadderAnimal(1440, ladderHistoryBefore(history, { id: log.id, finishedAt: log.finishedAt }), log.id);
    expect(previewLadder(log, history)?.sticker.key).toBe(server?.sticker.key);
    expect(buildRevealCards(log, null, 'lb', history)[0].stickerKey).toBe(server?.sticker.key);
    expect(['cat', 'giraffe']).not.toContain(previewLadder(log, history)?.sticker.key);
  });

  it('has no ladder card for a log with no weighted sets, and no crash', () => {
    expect(buildRevealCards(cardioLog(), null, 'lb', [])).toEqual([]);
    const award = { ...empty, milestone: 10 };
    // The milestone is the summary's, never a reveal card.
    expect(buildRevealCards(cardioLog(), award, 'lb', [])).toEqual([]);
    expect(milestoneLine(award)).toBe('Workout #10');
    expect(milestoneLine(empty)).toBeNull();
  });

  it('merges the server award: ladder, drop, rare, landmark in that order (no milestone card)', () => {
    const award: AwardResult = {
      ladder: { key: 'giraffe', multiple: 1.4, isNew: true, count: 1, shiny: false },
      drop: 'axolotl',
      rare: ['bison'],
      landmarks: ['petra'],
      milestone: 10,
      prs: [],
    };
    const cards = buildRevealCards(weightedLog(1440), award, 'lb', []);
    expect(cards.map((c) => c.type)).toEqual(['ladder', 'drop', 'rare', 'landmark']);
    // The headline follows the card's never-round-up rule on the workout's own weight (1,440 kg ÷ 1,200 kg = 1.2).
    expect(cards[0]).toMatchObject({ headline: '1.2 Giraffes!', pill: NEW_PILL });
    expect(cards[0].card).toMatchObject({ stickerKey: 'giraffe', pill: '3,175 lb', badge: { lines: ['NEW', 'STICKER!'] } });
    expect(cards[1].card).toMatchObject({ stickerKey: 'axolotl', badge: { lines: ['SURPRISE!'] } });
    expect(cards[3].card).toMatchObject({ stickerKey: 'petra', badge: { lines: ['LANDMARK!'] }, pill: '3 weeks' });
    expect(cards[1].pill).toBe(NEW_PILL);
  });

  it('words a repeat as Another X ×N, and shiny as Shiny X', () => {
    const repeat: AwardResult = { ...empty, ladder: { key: 'giraffe', multiple: 1.4, isNew: false, count: 4, shiny: false } };
    expect(buildRevealCards(weightedLog(1440), repeat, 'lb', [])[0]).toMatchObject({ headline: 'Another giraffe! ×4', pill: null });
    const shiny: AwardResult = { ...empty, ladder: { key: 'giraffe', multiple: 1, isNew: true, count: 1, shiny: true } };
    expect(buildRevealCards(weightedLog(1440), shiny, 'lb', [])[0]).toMatchObject({ headline: '✦ Shiny giraffe!', shiny: true });
  });
});

describe('buildRevealCards: an award with no animal (one sticker per workout)', () => {
  it('drops the preview animal once the award says there is none, and shows its bonus sticker alone', () => {
    const log = weightedLog(1440);
    expect(buildRevealCards(log, null, 'lb', [])[0]?.type).toBe('ladder'); // no answer in time (offline)
    const bonusOnly: AwardResult = { ...empty, rare: ['quokka'], oneSticker: true };
    const cards = buildRevealCards(log, bonusOnly, 'lb', []);
    expect(cards.map((c) => [c.type, c.stickerKey])).toEqual([['rare', 'quokka']]);
  });
  // Owner, 2 Dec 2026 ("Lower - Parv", 8,535 lb): the reveal showed a bison, then Petra, and the summary only Petra.
  // The server gave Petra in the animal's place (one sticker per workout); the bison was the phone's preview, shown
  // while the server was still being asked. An animal that may not be given must never be shown.
  it('shows no preview animal while the server is still being asked, so a landmark in its place is the only card', () => {
    const log = weightedLog(3871.5);
    expect(previewLadder(log, [])).not.toBeNull(); // the phone could preview an animal for this volume
    expect(buildRevealCards(log, null, 'lb', [], true, false, true)).toEqual([]); // asking: no card yet
    const petraOnly: AwardResult = { ...empty, landmarks: ['petra'], oneSticker: true, volumeKg: 3871.5 };
    const cards = buildRevealCards(log, petraOnly, 'lb', [], true, false, true);
    expect(cards.map((c) => [c.type, c.stickerKey])).toEqual([['landmark', 'petra']]);
    // The summary shows the same single sticker the reveal did.
    expect(summaryHero(petraOnly, 3871.5, 'lb')?.key).toBe('petra');
    expect(summaryStickers(petraOnly).map((s) => s.key)).toEqual(['petra']);
  });
  it('stops waiting when the award call fails: a rejection or a throw is "no answer", so the preview shows', async () => {
    await expect(awardOrNull(() => Promise.reject(new Error('storage full')))).resolves.toBeNull();
    await expect(
      awardOrNull(() => {
        throw new Error('sync throw');
      }),
    ).resolves.toBeNull();
    const petraOnly: AwardResult = { ...empty, landmarks: ['petra'], oneSticker: true };
    await expect(awardOrNull(() => Promise.resolve(petraOnly))).resolves.toBe(petraOnly);
  });
  it('shows the preview animal once the wait is over with no answer (offline), as before', () => {
    expect(buildRevealCards(weightedLog(3871.5), null, 'lb', [], true, false, false)[0]?.type).toBe('ladder');
  });
  it('shows nothing for an award with no sticker at all, even when the phone could preview one', () => {
    expect(buildRevealCards(weightedLog(1440), empty, 'lb', [])).toEqual([]);
  });
  it('under the old rule (the award has its animal) nothing changes: the award animal, then the bonus', () => {
    const award: AwardResult = { ...empty, ladder: { key: 'giraffe', multiple: 1.4, isNew: true, count: 1, shiny: false }, rare: ['quokka'] };
    expect(buildRevealCards(weightedLog(1440), award, 'lb', []).map((c) => c.stickerKey)).toEqual(['giraffe', 'quokka']);
  });
});

describe('the summary hero sticker', () => {
  it('is the animal when there is one, as before', () => {
    const award: AwardResult = { ...empty, ladder: { key: 'giraffe', multiple: 1.4, isNew: true, count: 1, shiny: true }, rare: ['quokka'] };
    expect(summaryHero(award, 1440, 'lb', 'Wednesday – Lower')).toMatchObject({
      key: 'giraffe',
      shiny: true,
      heading: 'New sticker: Giraffe',
      card: { stickerKey: 'giraffe', pill: '3,175 lb', sub: null, badge: { lines: ['SHINY!'] }, shiny: true },
    });
  });
  it('is the bonus sticker for a workout whose bonus took the place of the animal, so it can still be saved', () => {
    expect(summaryHero({ ...empty, rare: ['quokka'] }, 1440, 'lb')).toMatchObject({
      key: 'quokka',
      shiny: false,
      heading: 'New sticker: Quokka',
      card: { stickerKey: 'quokka', head: 'Your streak', pill: '4 weeks', badge: { lines: ['RARE', 'FIND!'] } },
    });
    expect(summaryHero({ ...empty, landmarks: ['petra'] }, 1440, 'kg')).toMatchObject({ key: 'petra', heading: 'Sticker: Petra' });
    expect(summaryHero({ ...empty, legends: ['phoenix'] }, 0, 'kg')).toMatchObject({ key: 'phoenix', heading: 'New Legend: Phoenix', card: { gold: true, pill: 'after 14 days off' } });
    expect(summaryHero({ ...empty, drop: 'kakapo' }, 1440, 'kg')?.card).toMatchObject({ pill: 'a surprise visitor', badge: { lines: ['SURPRISE!'] } });
    expect(summaryHero({ ...empty, specials: ['bull'] }, 8600, 'lb')?.card.info.at(-1)).toEqual({ text: 'almost 10 times', bold: true });
  });
  it('is nothing with no sticker', () => {
    expect(summaryHero(empty, 1440, 'lb')).toBeNull();
  });
});

describe('the ladder history on the phone', () => {
  const NOW = Date.parse('2026-11-06T12:00:00Z');
  const a = (logId: string, finishedAt: string, key: string): LadderAward => ({ logId, finishedAt, key });
  const s1 = a('s1', '2026-11-01T10:00:00Z', 'cat');
  const s2 = a('s2', '2026-11-02T10:00:00Z', 'goat');

  it('keeps one cache per user and coach', () => {
    expect(ladderCacheKey('u1', 'w1')).not.toBe(ladderCacheKey('u1', 'w2'));
    expect(ladderCacheKey('u1', 'w1')).not.toBe(ladderCacheKey('u2', 'w1'));
  });

  it('reads back what it wrote, and an unreadable cache as empty', () => {
    const cache = withLocalPick(withServerAwards(emptyLadderCache, [s1]), a('p1', '2026-11-06T10:00:00Z', 'pig'));
    expect(parseLadderCache(JSON.stringify(cache))).toEqual(cache);
    expect(parseLadderCache(null)).toEqual(emptyLadderCache);
    expect(parseLadderCache('{oops')).toEqual(emptyLadderCache);
    expect(parseLadderCache(JSON.stringify({ server: [{ logId: 1 }], local: 'x' }))).toEqual(emptyLadderCache);
  });

  it('counts the phone’s own previews until the server has awarded those logs', () => {
    const offline = a('p1', '2026-11-06T10:00:00Z', 'pig');
    let cache = withLocalPick(withServerAwards(emptyLadderCache, [s1, s2]), offline);
    expect(ladderAwardsFrom(cache, NOW).map((x) => x.key)).toEqual(['cat', 'goat', 'pig']);
    // The server has awarded it now (maybe another animal): its answer replaces the preview.
    cache = withServerAwards(cache, [s1, s2, a('p1', offline.finishedAt, 'horse')]);
    expect(cache.local).toEqual([]);
    expect(ladderAwardsFrom(cache, NOW).map((x) => x.key)).toEqual(['cat', 'goat', 'horse']);
  });

  it('reads microsecond Postgres timestamps when ageing previews out', () => {
    const fresh = withLocalPick(emptyLadderCache, a('p1', '2026-11-06 10:00:00.123456+00', 'pig'));
    expect(ladderAwardsFrom(fresh, NOW).map((x) => x.key)).toEqual(['pig']);
    const old = withLocalPick(emptyLadderCache, a('p0', '2026-10-20T10:00:00.999999+00:00', 'pig'));
    expect(ladderAwardsFrom(old, NOW)).toEqual([]);
  });

  it('replaces a preview for the same log, and forgets previews older than a week', () => {
    let cache = withLocalPick(emptyLadderCache, a('p1', '2026-11-06T10:00:00Z', 'pig'));
    cache = withLocalPick(cache, a('p1', '2026-11-06T10:00:00Z', 'cow'));
    expect(cache.local.map((x) => x.key)).toEqual(['cow']);
    const old = withLocalPick(emptyLadderCache, a('p0', '2026-10-20T10:00:00Z', 'pig'));
    expect(ladderAwardsFrom(old, NOW)).toEqual([]);
  });
});

describe('forgetting previews the server has answered', () => {
  const a = (logId: string, finishedAt: string, key: string): LadderAward => ({ logId, finishedAt, key });
  it('drops the preview of a log the server awarded with no animal (it is not in the ladder list)', () => {
    const preview = a('p1', '2026-11-06T10:00:00Z', 'pig');
    const cache = withLocalPick(emptyLadderCache, preview);
    expect(withServerAwards(cache, [], ['p1']).local).toEqual([]);
    expect(withServerAwards(cache, [], []).local).toEqual([preview]); // not awarded yet: kept
    expect(withServerAwards(cache, []).local).toEqual([preview]); // an older caller: only the ladder list counts
  });
  it('forgets one log’s preview, and leaves the others', () => {
    const p1 = a('p1', '2026-11-06T10:00:00Z', 'pig');
    const p2 = a('p2', '2026-11-07T10:00:00Z', 'cow');
    const cache = withLocalPick(withLocalPick(emptyLadderCache, p1), p2);
    expect(withoutLocalPick(cache, 'p1').local).toEqual([p2]);
    expect(withoutLocalPick(cache, 'nope')).toEqual(cache);
    expect(ladderAwardsFrom(withoutLocalPick(cache, 'p1'), Date.parse('2026-11-08T00:00:00Z'))).toEqual([p2]);
  });
});

describe('surpriseCards', () => {
  it('skips the ladder card unless it turned out shiny, and titles the rest Surprise!', () => {
    const award: AwardResult = {
      ...empty,
      ladder: { key: 'giraffe', multiple: 1.4, isNew: true, count: 1, shiny: false },
      drop: 'axolotl',
    };
    const cards = surpriseCards(award, 'lb', 1440);
    expect(cards.map((c) => c.type)).toEqual(['drop']);
    expect(cards[0].lead).toBe('Surprise!');
    const shiny = { ...award, ladder: { ...award.ladder!, shiny: true } };
    expect(surpriseCards(shiny, 'lb', 1440).map((c) => c.type)).toEqual(['ladder', 'drop']);
    // A milestone alone never comes back later as an unexplained surprise.
    expect(surpriseCards({ ...empty, milestone: 1 }, 'lb', 1440)).toEqual([]);
  });
});

describe('the pending reveal queue', () => {
  const entry = (logId: string, result: AwardResult | null = null) => ({ logId, at: '2026-11-05T10:00:00.000Z', volumeKg: 100, result });

  it('persists under the per-user key and survives a new queue over the same storage', async () => {
    const storage = memoryStorage();
    await createRevealQueue(storage, 'u1').add(entry('a'));
    expect(storage.map.has(pendingKey('u1'))).toBe(true);
    expect(pendingKey('u1')).toBe('caltracker.pendingReveals.u1');
    expect((await createRevealQueue(storage, 'u1').list()).map((e) => e.logId)).toEqual(['a']);
    expect(await createRevealQueue(storage, 'u2').list()).toEqual([]);
  });

  it('dedupes by logId and never replaces a known result with null', async () => {
    const q = createRevealQueue(memoryStorage(), 'u1');
    const award = { ...empty, drop: 'axolotl' };
    await Promise.all([q.add(entry('a')), q.add(entry('a', award)), q.add(entry('b'))]);
    await q.add(entry('a'));
    const list = await q.list();
    expect(list.map((e) => e.logId).sort()).toEqual(['a', 'b']);
    expect(list.find((e) => e.logId === 'a')!.result).toEqual(award);
  });

  it('removes an entry, and the key when it was the last', async () => {
    const storage = memoryStorage();
    const q = createRevealQueue(storage, 'u1');
    await q.add(entry('a'));
    await q.remove('a');
    expect(storage.map.has(pendingKey('u1'))).toBe(false);
  });

  it('treats a corrupt value as empty', async () => {
    const storage = memoryStorage();
    storage.map.set(pendingKey('u1'), '{nope');
    expect(await createRevealQueue(storage, 'u1').list()).toEqual([]);
  });

  it('expires old entries', () => {
    expect(expired(entry('a'), Date.parse('2026-11-20T00:00:00Z'))).toBe(true);
    expect(expired(entry('a'), Date.parse('2026-11-06T00:00:00Z'))).toBe(false);
  });
});

describe('classifyAwardFailure', () => {
  it('shows nothing and queues nothing for a removed client', () => {
    expect(classifyAwardFailure(403, 'not_a_client')).toBe('none');
  });
  it('retries while the finished log is not on the server yet', () => {
    expect(classifyAwardFailure(409, null)).toBe('retry');
    expect(classifyAwardFailure(404, null)).toBe('retry');
  });
  it('queues network failures and server errors', () => {
    expect(classifyAwardFailure(null, null)).toBe('later');
    expect(classifyAwardFailure(500, null)).toBe('later');
    expect(classifyAwardFailure(401, null)).toBe('later');
  });
});

describe('the summary asks for an award the server has not stored yet (owner, 26 Dec 2026: Share never got ready)', () => {
  const award = { logId: 'L1', prs: [] } as unknown as AwardResult;

  it('uses the stored award and asks nothing', async () => {
    let asked = 0;
    const r = await storedOrAskedAward(
      () => Promise.resolve(award),
      () => {
        asked += 1;
        return Promise.resolve({ kind: 'later' as const });
      },
    );
    expect(r).toEqual({ award, gone: false });
    expect(asked).toBe(0);
  });

  it('asks award-workout when none is stored (the reveal gave up: no signal, or the upload was slow)', async () => {
    const r = await storedOrAskedAward(
      () => Promise.resolve(null),
      () => Promise.resolve({ kind: 'ok' as const, result: award }),
    );
    expect(r).toEqual({ award, gone: false });
  });

  it('keeps asking while the log is still uploading or the server cannot be reached', async () => {
    for (const kind of ['retry', 'later'] as const) {
      expect(await storedOrAskedAward(() => Promise.resolve(null), () => Promise.resolve({ kind }))).toEqual({ award: null, gone: false });
    }
  });

  it('stops for a removed client: no award will ever come', async () => {
    expect(await storedOrAskedAward(() => Promise.resolve(null), () => Promise.resolve({ kind: 'none' as const }))).toEqual({ award: null, gone: true });
  });
});

describe('the summary row', () => {
  it('lists the ladder animal with its count, then the other stickers', () => {
    const award: AwardResult = {
      ...empty,
      ladder: { key: 'giraffe', multiple: 1.4, isNew: true, count: 1, shiny: false },
      drop: 'axolotl',
      landmarks: ['petra'],
    };
    expect(summaryStickers(award).map((s) => s.label)).toEqual(['Giraffe ×1', expect.any(String), expect.any(String)]);
    expect(summaryStickers(empty)).toEqual([]);
  });

  it('words a personal best with the exercise name', () => {
    const log = weightedLog(100);
    const ex = log.blocks[0].exercises[0];
    const award: AwardResult = {
      ...empty,
      prs: [{ exerciseId: ex.exerciseId, kind: 'heaviest', valueKg: 100, reps: 1, logId: log.id, achievedAt: log.startedAt }],
    };
    expect(prPills(award, log)).toEqual(['Bench press: heaviest']);
  });
});

describe('Legends and dinosaurs on the reveal', () => {
  it('shows a Legend after the ladder card with the gold NEW LEGEND pill, why it came and its fact', () => {
    const award: AwardResult = { ...empty, ladder: { key: 'cat', multiple: 2, isNew: false, count: 2, shiny: false }, legends: ['phoenix'] };
    const cards = buildRevealCards(weightedLog(8), award, 'kg', []);
    expect(cards.map((c) => c.type)).toEqual(['ladder', 'legend']);
    expect(cards[1]).toMatchObject({ stickerKey: 'phoenix', headline: 'Phoenix!', pill: LEGEND_PILL });
    expect(cards[1].card?.info.map((p) => p.text).join('')).toBe('A Legend, for coming back after 14 or more days off.');
    expect(cards[1].fact).toMatch(/^In Greek and Egyptian legend/);
    expect(summaryStickers(award).map((s) => s.label)).toEqual(['Cat ×2', 'Phoenix']);
  });
  it('words a volume Legend in the client’s units, and comes back as a surprise', () => {
    const award: AwardResult = { ...empty, legends: ['roc'] };
    const card = surpriseCards(award, 'kg', 0)[0];
    expect(card).toMatchObject({ type: 'legend', lead: 'Surprise!' });
    expect(card?.card).toMatchObject({ pill: '2,500,000+ kg', badge: { lines: ['LEGEND!'] } });
    expect(surpriseCards(award, 'lb', 0)[0].card?.pill).toMatch(/\+ lb$/);
    // A later rare find says SURPRISE! on the card itself.
    expect(surpriseCards({ ...empty, rare: ['quokka'] }, 'kg', 0)[0].card?.badge?.lines).toEqual(['SURPRISE!']);
  });
  it('previews a dinosaur only once the server grants them', () => {
    const log = weightedLog(1); // 1 kg: only the microraptor reaches
    expect(buildRevealCards(log, null, 'kg', [])).toEqual([]);
    expect(buildRevealCards(log, null, 'kg', [], true)[0]?.stickerKey).toBe('microraptor');
  });
});

describe('sticker set 2 on the reveal and the summary', () => {
  it('previews a light animal for a cardio workout only once set 2 is on', () => {
    expect(previewLadder(cardioLog(), [])).toBeNull();
    expect(previewLadder(cardioLog(), [], false, true)?.sticker.key).toBe('hummingbird');
    const cards = buildRevealCards(cardioLog(), null, 'lb', [], false, true);
    expect(cards[0]).toMatchObject({ stickerKey: 'hummingbird', headline: 'Hummingbird!', lead: 'You did 1 set' });
  });
  it('shows a light animal by its sets, not a weight multiple', () => {
    const award: AwardResult = { ...empty, ladder: { key: 'squirrel', multiple: 1, isNew: true, count: 1, shiny: false, sets: 12 } };
    expect(buildRevealCards(cardioLog(), award, 'lb', [], false, true)[0]).toMatchObject({ headline: 'Squirrel!', lead: 'You did 12 sets', pill: NEW_PILL });
    expect(summaryHero(award, 0, 'kg')).toMatchObject({ key: 'squirrel', card: { head: 'You completed', pill: '12 sets' } });
  });
  it('shows a special as its own card, gold ones with the Legend pill', () => {
    const fox: AwardResult = { ...empty, milestone: 5, specials: ['red-fox'] };
    const foxCards = buildRevealCards(weightedLog(1440), fox, 'lb', []);
    expect(foxCards).toHaveLength(1);
    expect(foxCards[0]).toMatchObject({ type: 'special', stickerKey: 'red-fox', lead: 'Milestone!', pill: NEW_PILL, card: { pill: '5 workouts' } });
    const simurgh: AwardResult = { ...empty, milestone: 750, specials: ['simurgh'] };
    expect(buildRevealCards(weightedLog(1440), simurgh, 'lb', [])[0]).toMatchObject({ pill: LEGEND_PILL });
    expect(summaryStickers(fox)).toEqual([{ key: 'red-fox', label: 'Red fox', shiny: false }]);
    expect(summaryHero(fox, 1440, 'kg')).toMatchObject({ key: 'red-fox', heading: 'New sticker: Red fox' });
  });
});

// Owner decision, 27 Dec 2026 (Manager chat): after an offline finish the queued ask went out again only when Today
// came back into view; a client who stayed on Today saw "Updating…" until the server's 15-minute job. The queued ask
// now goes out as soon as the server has the finished workout.
describe('the queued award ask right after the finished workout uploads', () => {
  const entry = (logId: string, result: AwardResult | null = null) => ({ logId, at: '2026-11-05T10:00:00.000Z', volumeKg: 100, result });
  const award: AwardResult = { ...empty, drop: 'axolotl' };
  const now = () => Date.parse('2026-11-05T10:05:00.000Z');
  /** An ask whose answer the test gives when it chooses. */
  function heldAsk() {
    const calls: string[] = [];
    const waiting = new Map<string, (r: AwardCall) => void>();
    const ask = (logId: string) => {
      calls.push(logId);
      return new Promise<AwardCall>((resolve) => waiting.set(logId, resolve));
    };
    return { ask, calls, answer: (logId: string, r: AwardCall) => waiting.get(logId)!(r) };
  }
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  /** An ask that answers `r` at once and notes which workout it was for. */
  const says =
    (r: AwardCall, asked: string[] = []) =>
    (id: string): Promise<AwardCall> => {
      asked.push(id);
      return Promise.resolve(r);
    };

  it('only counts a save the server applied and holds as finished', () => {
    expect(finishedLogSaved({ applied: true, status: 'completed' })).toBe(true);
    expect(finishedLogSaved({ applied: false, status: 'completed' })).toBe(false);
    expect(finishedLogSaved({ applied: true, status: 'in_progress' })).toBe(false);
    expect(finishedLogSaved({ applied: true, status: 'discarded' })).toBe(false);
    // The coach logs it now: the phone's reveal is not the one that shows it.
    expect(finishedLogSaved({ applied: true, status: 'completed', loggedByOther: true })).toBe(false);
  });

  it('online after offline: asks once for the uploaded workout and keeps the answer in the queue', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('a'));
    const asked: string[] = [];
    const out = await askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask: says({ kind: 'ok', result: award }, asked) });
    expect(out).toBe('answered');
    expect(asked).toEqual(['a']);
    expect(await queue.list()).toEqual([entry('a', award)]);
    // A second upload answer for the same workout (a later edit's save) asks nothing more.
    expect(await askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask: says({ kind: 'ok', result: award }, asked) })).toBe('nothing-queued');
    expect(asked).toEqual(['a']);
  });

  it('asks nothing for a workout whose award is not waiting (the reveal already showed it, or never asked)', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('other'));
    const asked: string[] = [];
    expect(await askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask: says({ kind: 'ok', result: award }, asked) })).toBe('nothing-queued');
    expect(asked).toEqual([]);
    expect(await queue.list()).toEqual([entry('other')]);
  });

  it('two waiting workouts: each is asked once and neither answer loses the other', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('a'));
    await queue.add(entry('b'));
    const held = heldAsk();
    const both = Promise.all([
      askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask: held.ask }),
      askQueuedAward({ logId: 'b', queue, signedIn: () => true, ask: held.ask }),
    ]);
    await tick();
    held.answer('b', { kind: 'ok', result: empty });
    held.answer('a', { kind: 'ok', result: award });
    expect(await both).toEqual(['answered', 'answered']);
    expect(held.calls.sort()).toEqual(['a', 'b']);
    expect(await queue.list()).toEqual([entry('a', award), entry('b', empty)]);
  });

  it('a failed ask stays queued, unanswered, and is asked again the next time Today looks', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('a'));
    for (const kind of ['later', 'retry'] as const) {
      expect(await askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask: says({ kind }) })).toBe('kept');
      expect(await queue.list()).toEqual([entry('a')]);
    }
    const ready = await collectQueued({ queue, ask: says({ kind: 'ok', result: award }), now });
    expect(ready).toEqual([entry('a', award)]);
  });

  it('a removed client: nothing will ever be awarded, so the entry leaves the queue (as when Today asks)', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('a'));
    expect(await askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask: says({ kind: 'none' }) })).toBe('removed');
    expect(await queue.list()).toEqual([]);
  });

  it('sign-out before the ask: nothing is asked and the entry waits for its owner', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('a'));
    const asked: string[] = [];
    expect(await askQueuedAward({ logId: 'a', queue, signedIn: () => false, ask: says({ kind: 'ok', result: award }, asked) })).toBe('signed-out');
    expect(asked).toEqual([]);
    expect(await queue.list()).toEqual([entry('a')]);
  });

  it('sign-out while the ask is on its way: the answer is not kept and the entry is not removed', async () => {
    for (const answer of [{ kind: 'ok', result: award }, { kind: 'none' }] as AwardCall[]) {
      const queue = createRevealQueue(memoryStorage(), 'u1');
      await queue.add(entry('a'));
      let signedIn = true;
      const held = heldAsk();
      const run = askQueuedAward({ logId: 'a', queue, signedIn: () => signedIn, ask: held.ask });
      await tick();
      signedIn = false;
      held.answer('a', answer);
      expect(await run).toBe('signed-out');
      expect(await queue.list()).toEqual([entry('a')]);
    }
  });

  it('Today coming back at the same moment: one request, shared, and the surprise is ready for Today as before', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('a'));
    const held = heldAsk();
    const shared = createSharedCalls<AwardCall>();
    const ask = (logId: string) => shared(logId, () => held.ask(logId));
    const upload = askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask });
    const today = collectQueued({ queue, ask, now });
    await tick();
    expect(held.calls).toEqual(['a']);
    held.answer('a', { kind: 'ok', result: award });
    expect(await upload).toBe('answered');
    expect(await today).toEqual([entry('a', award)]);
    expect(await queue.list()).toEqual([entry('a', award)]);
    expect(held.calls).toEqual(['a']);
  });

  it('never puts back an entry that was shown and removed while the ask was on its way', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('a'));
    const held = heldAsk();
    const run = askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask: held.ask });
    await tick();
    await queue.remove('a');
    held.answer('a', { kind: 'ok', result: award });
    expect(await run).toBe('nothing-queued');
    expect(await queue.list()).toEqual([]);
  });

  describe('joining an older request (one sent before the workout was on the server)', () => {
    /** The older request is on its way under the shared calls; the ask after the upload then joins it. */
    async function joined(older: AwardCall, next: AwardCall | null, signedIn: () => boolean = () => true) {
      const queue = createRevealQueue(memoryStorage(), 'u1');
      await queue.add(entry('a'));
      const held = heldAsk();
      const shared = createSharedCalls<AwardCall>();
      const ask = (logId: string) => shared(logId, () => held.ask(logId));
      const reveal = ask('a'); // e.g. the reveal's own ask, sent while the workout was still uploading
      const upload = askQueuedAward({ logId: 'a', queue, signedIn, ask, joins: shared.going });
      await tick();
      expect(held.calls).toEqual(['a']);
      held.answer('a', older);
      await reveal;
      await tick();
      if (next && held.calls.length === 2) held.answer('a', next);
      return { out: await upload, calls: held.calls, queue };
    }

    for (const kind of ['retry', 'later'] as const) {
      it(`asks once more when that request ends in "${kind}", and keeps the new answer`, async () => {
        const { out, calls, queue } = await joined({ kind }, { kind: 'ok', result: award });
        expect(out).toBe('answered');
        expect(calls).toEqual(['a', 'a']);
        expect(await queue.list()).toEqual([entry('a', award)]);
      });
    }

    it('asks no third time: a second "not yet" leaves the entry for Today', async () => {
      const { out, calls, queue } = await joined({ kind: 'retry' }, { kind: 'retry' });
      expect(out).toBe('kept');
      expect(calls).toEqual(['a', 'a']);
      expect(await queue.list()).toEqual([entry('a')]);
    });

    it('the second answer "none" removes the entry, as a first one does', async () => {
      const { out, queue } = await joined({ kind: 'later' }, { kind: 'none' });
      expect(out).toBe('removed');
      expect(await queue.list()).toEqual([]);
    });

    it('uses the older request\'s answer when it is a real one', async () => {
      const { out, calls, queue } = await joined({ kind: 'ok', result: award }, null);
      expect(out).toBe('answered');
      expect(calls).toEqual(['a']);
      expect(await queue.list()).toEqual([entry('a', award)]);
    });

    it('asks no second time after a sign-out', async () => {
      let signed = true;
      const queue = createRevealQueue(memoryStorage(), 'u1');
      await queue.add(entry('a'));
      const held = heldAsk();
      const shared = createSharedCalls<AwardCall>();
      const ask = (logId: string) => shared(logId, () => held.ask(logId));
      void ask('a');
      const upload = askQueuedAward({ logId: 'a', queue, signedIn: () => signed, ask, joins: shared.going });
      await tick();
      signed = false;
      held.answer('a', { kind: 'retry' });
      expect(await upload).toBe('signed-out');
      expect(held.calls).toEqual(['a']);
      expect(await queue.list()).toEqual([entry('a')]);
    });

    it('its own request that ends in "retry" or "later" is not asked again (Today retries, as before)', async () => {
      for (const kind of ['retry', 'later'] as const) {
        const queue = createRevealQueue(memoryStorage(), 'u1');
        await queue.add(entry('a'));
        const asked: string[] = [];
        const shared = createSharedCalls<AwardCall>();
        const ask = (logId: string) => shared(logId, () => says({ kind }, asked)(logId));
        expect(await askQueuedAward({ logId: 'a', queue, signedIn: () => true, ask, joins: shared.going })).toBe('kept');
        expect(asked).toEqual(['a']);
      }
    });
  });

  it('shared calls: know whether a request for a workout is on its way', async () => {
    const shared = createSharedCalls<number>();
    let done: (n: number) => void = () => undefined;
    expect(shared.going('a')).toBe(false);
    const run = shared('a', () => new Promise<number>((resolve) => (done = resolve)));
    expect(shared.going('a')).toBe(true);
    expect(shared.going('b')).toBe(false);
    done(1);
    await run;
    expect(shared.going('a')).toBe(false);
  });

  it('shared calls: asks at the same moment for one workout are one request; a later ask is a new one', async () => {
    const shared = createSharedCalls<number>();
    let n = 0;
    const fn = () => Promise.resolve(++n);
    expect(await Promise.all([shared('a', fn), shared('a', fn), shared('b', fn)])).toEqual([1, 1, 2]);
    expect(await shared('a', fn)).toBe(3);
    // A request that fails is forgotten too.
    await expect(shared('a', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    expect(await shared('a', fn)).toBe(4);
  });

  it('what Today collects is unchanged: answered entries, newly answered ones, expired or removed-client ones dropped', async () => {
    const queue = createRevealQueue(memoryStorage(), 'u1');
    await queue.add(entry('have', award));
    await queue.add(entry('ok'));
    await queue.add(entry('gone'));
    await queue.add(entry('wait'));
    await queue.add({ ...entry('old'), at: '2026-10-01T10:00:00.000Z' });
    const answers: Record<string, AwardCall> = { ok: { kind: 'ok', result: empty }, gone: { kind: 'none' }, wait: { kind: 'retry' }, old: { kind: 'later' } };
    const ready = await collectQueued({ queue, ask: (id) => Promise.resolve(answers[id]), now });
    expect(ready).toEqual([entry('have', award), entry('ok', empty)]);
    expect((await queue.list()).map((e) => e.logId)).toEqual(['have', 'ok', 'wait']);
  });

  // Today's ask can take seconds. Its answer only fills in an entry that is still waiting: it never puts one back.
  describe("Today's answer comes after a slow ask", () => {
    it('removed during the ask: it stays removed and is not shown', async () => {
      const queue = createRevealQueue(memoryStorage(), 'u1');
      await queue.add(entry('a'));
      await queue.add(entry('b', award));
      const held = heldAsk();
      const today = collectQueued({ queue, ask: held.ask, now });
      await tick();
      // Shown and put away through another look, or the server said "no client" to another ask.
      await queue.remove('a');
      held.answer('a', { kind: 'ok', result: award });
      expect(await today).toEqual([entry('b', award)]);
      expect(await queue.list()).toEqual([entry('b', award)]);
    });

    it('still waiting: the answer is filled in and shown', async () => {
      const queue = createRevealQueue(memoryStorage(), 'u1');
      await queue.add(entry('a'));
      const held = heldAsk();
      const today = collectQueued({ queue, ask: held.ask, now });
      await tick();
      held.answer('a', { kind: 'ok', result: award });
      expect(await today).toEqual([entry('a', award)]);
      expect(await queue.list()).toEqual([entry('a', award)]);
    });

    it('answered by another ask meanwhile: shown once, with the answer that is stored', async () => {
      const queue = createRevealQueue(memoryStorage(), 'u1');
      await queue.add(entry('a'));
      const held = heldAsk();
      const today = collectQueued({ queue, ask: held.ask, now });
      await tick();
      const first: AwardResult = { ...empty, drop: 'quokka' };
      expect(await queue.answer('a', first)).toBe(true);
      held.answer('a', { kind: 'ok', result: award });
      expect(await today).toEqual([entry('a', first)]);
      expect(await queue.list()).toEqual([entry('a', first)]);
    });

    it('the app restarted during the ask: nothing is lost, the next look asks again', async () => {
      const storage = memoryStorage();
      const before = createRevealQueue(storage, 'u1');
      await before.add(entry('a'));
      const never = heldAsk();
      void collectQueued({ queue: before, ask: never.ask, now });
      await tick();
      // The app is closed here: that ask's answer never arrives. A new start reads the same stored queue.
      const after = createRevealQueue(storage, 'u1');
      expect(await after.list()).toEqual([entry('a')]);
      expect(await collectQueued({ queue: after, ask: () => Promise.resolve({ kind: 'ok', result: award }), now })).toEqual([entry('a', award)]);
      expect(await after.list()).toEqual([entry('a', award)]);
    });
  });
});
