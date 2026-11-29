import { describe, expect, it } from 'vitest';
import { LANDMARK_JOURNEY, STICKERS } from '@caltracker/shared';
import { albumCacheKey, albumCachePrefix, albumModel, parseAlbumCache, stickerSentence, workoutShareLine, type AlbumAward, type AlbumStats } from './album-logic';

const stats = (over: Partial<AlbumStats> = {}): AlbumStats => ({
  workouts: 0,
  streak: 0,
  streakWeek: null,
  bestStreak: 0,
  journeyWeek: 0,
  prCount: 0,
  lifetimeVolumeKg: 0,
  ...over,
});
const award = (key: string, over: Partial<AlbumAward> = {}): AlbumAward => ({
  key,
  count: 1,
  shiny: false,
  firstEarnedAt: '2026-11-05T10:00:00Z',
  ...over,
});

describe('albumModel', () => {
  it('an empty book has 30 locked animals, 10 locked rares, 3 mystery drops', () => {
    const m = albumModel([], null);
    expect(m.animals.items).toHaveLength(30);
    expect(m.animals.items.every((a) => !a.owned)).toBe(true);
    expect(m.animals.title).toBe('0 of 30 · Shiny 0 / 30');
    expect(m.rare.title).toBe('0 of 10');
    expect(m.drops).toHaveLength(3);
    expect(m.drops.every((d) => !d.owned)).toBe(true);
    expect(m.journey.streak).toBe(0);
  });

  it('orders animals by weight and counts owned and shiny', () => {
    const m = albumModel([award('hippo', { count: 3, shiny: true }), award('rabbit'), award('cat', { shiny: true })], null);
    const keys = m.animals.items.map((a) => a.key);
    expect(keys[0]).toBe('rabbit');
    expect(keys.indexOf('cat')).toBeLessThan(keys.indexOf('hippo'));
    expect(m.animals.title).toBe('3 of 30 · Shiny 2 / 30');
    const hippo = m.animals.items.find((a) => a.key === 'hippo');
    expect(hippo).toMatchObject({ owned: true, count: 3, shiny: true, badge: '×3' });
    expect(m.animals.items.find((a) => a.key === 'rabbit')?.badge).toBe('×1');
    expect(m.animals.items.find((a) => a.key === 'cow')).toMatchObject({ owned: false, badge: null, shiny: false });
  });

  it('shows the requirement on locked rare finds and none on owned ones', () => {
    const m = albumModel([award('okapi')], null);
    expect(m.rare.title).toBe('1 of 10');
    expect(m.rare.items.find((r) => r.key === 'okapi')).toMatchObject({ owned: true, requirement: null });
    expect(m.rare.items.find((r) => r.key === 'quokka')?.requirement).toBe('4-week streak');
    expect(m.rare.items.find((r) => r.key === 'axolotl')?.requirement).toBe('10 workouts');
    expect(m.rare.items.find((r) => r.key === 'fennec-fox')?.requirement).toBe('5 personal bests');
    expect(m.rare.items.find((r) => r.key === 'narwhal')?.requirement).toBe('1,000,000 kg lifted');
  });

  it('keeps drops hidden until found', () => {
    const m = albumModel([award('kakapo')], null);
    expect(m.drops.filter((d) => d.owned).map((d) => d.key)).toEqual(['kakapo']);
    expect(m.drops.filter((d) => !d.owned)).toHaveLength(2);
  });

  it('builds the journey from the stats: dots, next landmark, collected row', () => {
    const m = albumModel([award('chichen-itza'), award('christ-the-redeemer', { count: 2 })], stats({ streak: 2, journeyWeek: 2 }));
    expect(m.journey.streak).toBe(2);
    expect(m.journey.title).toBe('🔥 2-week streak');
    expect(m.journey.next).toEqual({ key: 'petra', name: 'Petra', week: 3 });
    expect(m.journey.nextLabel).toBe('next: Petra');
    expect(m.journey.dots).toHaveLength(LANDMARK_JOURNEY.length);
    expect(m.journey.dots.map((d) => d.reached)).toEqual(LANDMARK_JOURNEY.map((s) => s.week <= 2));
    expect(m.journey.collected.map((c) => c.key)).toEqual(['chichen-itza', 'christ-the-redeemer']);
    expect(m.journey.collected[1].badge).toBe('×2');
  });

  it('has no next landmark at the end of the journey', () => {
    const m = albumModel([], stats({ streak: 60, journeyWeek: 60 }));
    expect(m.journey.next).toBeNull();
    expect(m.journey.nextLabel).toBe('every landmark collected');
  });

  it('ignores awards whose sticker is not in the catalogue', () => {
    const m = albumModel([award('dodo')], null);
    expect(m.animals.title).toBe('0 of 30 · Shiny 0 / 30');
  });

  it('covers the whole catalogue once the new stickers and set 2 are on', () => {
    const m = albumModel([], null, 'kg', undefined, undefined, true, true);
    const n =
      m.animals.items.length + (m.dinos?.items.length ?? 0) + m.rare.items.length + (m.legends?.items.length ?? 0) + m.drops.length + (m.moments?.items.length ?? 0);
    expect(n + m.journey.dots.length).toBe(STICKERS.length);
  });
  it('leaves sticker set 2 out while it is off: 30 animals, no Moments, the journey ends at week 52', () => {
    const m = albumModel([], null, 'kg', undefined, undefined, true);
    expect(m.animals.items).toHaveLength(30);
    expect(m.moments).toBeNull();
    expect(m.journey.dots).toHaveLength(LANDMARK_JOURNEY.length);
    const on = albumModel([], null, 'kg', undefined, undefined, true, true);
    expect(on.animals.items.slice(0, 5).map((i) => i.key)).toEqual(['hummingbird', 'mouse', 'frog', 'squirrel', 'hedgehog']);
    expect(on.moments?.items.find((i) => i.key === 'red-fox')?.requirement).toBe('Workout #5');
    expect(on.moments?.items.find((i) => i.key === 'simurgh')?.tag).toBe('legend');
    expect(on.journey.dots.at(-1)).toMatchObject({ week: 104, key: 'gateway-arch' });
  });
  it('still shows a set-2 sticker the client owns while set 2 is off', () => {
    const m = albumModel([{ key: 'sova', count: 1, shiny: false, firstEarnedAt: '2026-11-28T10:00:00Z' }], null);
    expect(m.moments?.items.map((i) => i.key)).toEqual(['sova']);
  });
});

describe('albumModel: dinosaurs and Legends', () => {
  it('hides both sections while the server does not grant them yet, and keeps the animals at 30', () => {
    const m = albumModel([], null);
    expect(m.dinos).toBeNull();
    expect(m.legends).toBeNull();
    expect(m.animals.items).toHaveLength(30);
  });
  it('shows 21 dinosaurs by weight with the DINO tag, and 23 Legends with the LEGEND tag', () => {
    const m = albumModel([award('t-rex', { shiny: true }), award('dragon')], stats(), 'kg', undefined, undefined, true);
    expect(m.dinos?.items.map((i) => i.key).slice(0, 3)).toEqual(['microraptor', 'compsognathus', 'velociraptor']);
    expect(m.dinos?.title).toBe('1 of 21 · Shiny 1 / 21');
    expect(m.dinos?.items.every((i) => i.tag === 'dino')).toBe(true);
    expect(m.legends?.title).toBe('1 of 23');
    expect(m.legends?.items.every((i) => i.tag === 'legend')).toBe(true);
    expect(m.animals.items.every((i) => i.tag === null)).toBe(true);
  });
  it('shows a locked Legend with its requirement and progress where the phone knows it', () => {
    const m = albumModel([], stats({ workouts: 42, prCount: 3, bestStreak: 5, lifetimeVolumeKg: 120_000 }), 'kg', undefined, 2, true);
    const req = new Map(m.legends?.items.map((i) => [i.key, i.requirement]));
    expect(req.get('dragon')).toBe("100 workouts · you're at 42");
    expect(req.get('selkie')).toBe("6-week streak · you're at 5");
    expect(req.get('minotaur')).toBe("10 personal bests · you're at 3");
    expect(req.get('roc')).toMatch(/^2,500,000 kg.* · you're at 120,000 kg$/);
    expect(req.get('phoenix')).toBe('Back after 14+ days off');
    expect(req.get('yeti')).toBe('12 workouts in one winter');
    expect(req.get('baku')).toBe('10 workouts before 7 am');
    expect(req.get('jackalope')).toBe('10 workouts after 9 pm');
    expect(req.get('chimera')).toBe('Bests on 3 exercises in one workout');
    expect(req.get('unicorn')).toBe('1-in-200 lucky find');
  });
  it('says a reached Legend comes with the next workout (past history counts)', () => {
    const m = albumModel([], stats({ workouts: 120 }), 'kg', undefined, 0, true);
    expect(m.legends?.items.find((i) => i.key === 'dragon')?.requirement).toBe('100 workouts · comes with your next workout');
  });
  it('still shows a section the client owns a sticker of, even while off', () => {
    expect(albumModel([award('dragon')], null).legends?.title).toBe('1 of 23');
  });
});

describe('albumModel streak as of this week', () => {
  it('keeps a streak whose last week is this week or last week', () => {
    expect(albumModel([], stats({ streak: 3, streakWeek: '2026-11-02' }), 'kg', '2026-11-02').journey.streak).toBe(3);
    expect(albumModel([], stats({ streak: 3, streakWeek: '2026-10-26' }), 'kg', '2026-11-02').journey.streak).toBe(3);
  });
  it('shows 0 once a whole week went by without a workout', () => {
    const m = albumModel([], stats({ streak: 3, bestStreak: 3, streakWeek: '2026-10-19' }), 'kg', '2026-11-02');
    expect(m.journey.streak).toBe(0);
    expect(m.journey.title).toBe('A new journey');
    expect(m.journey.line).toMatch(/landmarks stay in your book/);
    expect(m.journey.dots.every((d) => !d.reached)).toBe(true);
  });
});

describe('albumModel streak from the shared facts', () => {
  it('uses the streak it is given, so the book matches Today and Progress', () => {
    expect(albumModel([], stats({ streak: 3, streakWeek: '2026-10-19' }), 'kg', '2026-11-02', 2).journey).toMatchObject({ streak: 2, title: '🔥 2-week streak', line: null });
    expect(albumModel([], null, 'kg', '2026-11-02', 0).journey.title).toBe('Your journey starts here');
  });
});

describe('albumCacheKey', () => {
  it('keeps one copy per coach, all under the user prefix', () => {
    expect(albumCacheKey('u1', 'wsA')).not.toBe(albumCacheKey('u1', 'wsB'));
    expect(albumCacheKey('u1', 'wsA').startsWith(`${albumCachePrefix('u1')}.`)).toBe(true);
  });
});

describe('parseAlbumCache', () => {
  it('reads an old copy without a streak week as having none', () => {
    const old = { awards: [], stats: { workouts: 1, streak: 2, bestStreak: 2, journeyWeek: 2, prCount: 0, lifetimeVolumeKg: 0 } };
    expect(parseAlbumCache(JSON.stringify(old))?.stats?.streakWeek).toBeNull();
  });
  it('round-trips and rejects junk', () => {
    const data = { awards: [award('cat')], stats: stats({ streak: 1, streakWeek: '2026-11-02' }) };
    expect(parseAlbumCache(JSON.stringify(data))).toEqual(data);
    expect(parseAlbumCache('nope')).toBeNull();
    expect(parseAlbumCache(null)).toBeNull();
    expect(parseAlbumCache(JSON.stringify({ awards: 3 }))).toBeNull();
  });
});

describe('stickerSentence', () => {
  it('says the weight and about how many animals', () => {
    expect(stickerSentence(1440, 'lb', 1.2, 'Giraffe')).toBe('3,175 lb is about 1.2 giraffes.');
  });
});

describe('workoutShareLine', () => {
  it('joins the volume and the multiple', () => {
    expect(workoutShareLine(1440, 'lb', 1.2, 'Giraffe')).toBe('3,175 lb ≈ 1.2 Giraffes');
    expect(workoutShareLine(1500, 'kg', 1, 'Hippo')).toBe('1,500 kg ≈ 1 Hippo');
  });
});
