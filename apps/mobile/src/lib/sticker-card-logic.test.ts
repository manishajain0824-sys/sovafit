import { describe, expect, it } from 'vitest';
import { KG_PER_LB } from '@caltracker/shared';
import { cardInfoText, revealCardLabel, weightDown, workoutStickerCard, zooStickerCard, type StickerCardData } from './sticker-card-logic';

const lb = (n: number) => n * KG_PER_LB;
const ctx = (volumeKg: number, units: 'lb' | 'kg' = 'lb', workoutName: string | null = 'Thursday – Upper') => ({ volumeKg, units, workoutName });
const info = (c: StickerCardData) => cardInfoText(c);

describe('weight animal cards', () => {
  it('a new animal: NEW STICKER!, the total in the pill, the comparison', () => {
    const c = workoutStickerCard({ type: 'ladder', key: 'giraffe', isNew: true, count: 1, shiny: false }, ctx(lb(3175), 'lb', 'Wednesday – Lower'));
    expect(c).toMatchObject({
      stickerKey: 'giraffe',
      badge: { lines: ['NEW', 'STICKER!'], gold: false },
      head: 'You have lifted',
      pill: '3,175 lb',
      sub: 'Wednesday – Lower',
      title: 'The Giraffe',
      gold: false,
      shiny: false,
    });
    expect(info(c)).toBe('The equivalent of a giraffe (≈ 2,600 lb) 1.2 times');
    expect(c.info.at(-1)).toEqual({ text: '1.2 times', bold: true });
  });

  it('a repeat in kg shows the count in the badge', () => {
    const c = workoutStickerCard({ type: 'ladder', key: 'bison', isNew: false, count: 4, shiny: false }, ctx(12480, 'kg', 'Tuesday – Pull'));
    expect(c.badge).toEqual({ lines: ['AGAIN!', '×4'], gold: false });
    expect(c.pill).toBe('12,480 kg');
    expect(info(c)).toBe('The equivalent of a bison (≈ 900 kg) 13 times!');
  });

  it('shiny: SHINY! badge and the shiny flag (stars and foil)', () => {
    const c = workoutStickerCard({ type: 'ladder', key: 'elephant', isNew: false, count: 2, shiny: true }, ctx(lb(31200)));
    expect(c.badge?.lines).toEqual(['SHINY!']);
    expect(c.shiny).toBe(true);
    expect(info(c)).toBe('The equivalent of an elephant (≈ 8,800 lb) 3.5 times');
  });

  it('the phone’s own preview (server not answered): no badge, since "new" is unknown', () => {
    const c = workoutStickerCard({ type: 'ladder', key: 'giraffe', isNew: false, count: 0, shiny: false }, ctx(1500, 'kg'));
    expect(c.badge).toBeNull();
  });

  it('a dinosaur keeps its abbreviation and rounds the weight up on "almost"', () => {
    const c = workoutStickerCard({ type: 'ladder', key: 't-rex', isNew: true, count: 1, shiny: false }, ctx(lb(52900)));
    expect(c.title).toBe('The T. rex');
    expect(info(c)).toBe('The equivalent of a T. rex (≈ 17,700 lb) almost 3 times');
  });

  it('no workout name: no sub line', () => {
    expect(workoutStickerCard({ type: 'ladder', key: 'giraffe', isNew: true, count: 1, shiny: false }, ctx(1500, 'kg', null)).sub).toBeNull();
  });
});

describe('the Bull (first personal best, about 1,900 lb)', () => {
  it('says why, then "almost 10 times"', () => {
    const c = workoutStickerCard({ type: 'special', key: 'bull' }, ctx(lb(18830)));
    expect(c).toMatchObject({ head: 'You have lifted', pill: '18,830 lb', title: 'The Bull', badge: { lines: ['NEW', 'STICKER!'] } });
    expect(info(c)).toBe('For your first personal best! You lifted the equivalent of a bull (≈ 1,900 lb) almost 10 times');
    expect(c.info.at(-1)).toEqual({ text: 'almost 10 times', bold: true });
  });

  it('in kg', () => {
    expect(info(workoutStickerCard({ type: 'special', key: 'bull' }, ctx(9000, 'kg')))).toBe(
      'For your first personal best! You lifted the equivalent of a bull (≈ 860 kg) 10 times!',
    );
  });

  it('a light workout: a share of a bull; a bodyweight one: the reason alone', () => {
    expect(info(workoutStickerCard({ type: 'special', key: 'bull' }, ctx(lb(500))))).toBe(
      'For your first personal best! You lifted about 20% of a bull (≈ 1,900 lb).',
    );
    const none = workoutStickerCard({ type: 'special', key: 'bull' }, ctx(0));
    expect(none.head).toBe('Your first');
    expect(none.pill).toBe('Personal best');
    expect(info(none)).toBe('For your first personal best!');
  });
});

describe('every other sticker type', () => {
  it('light animal: sets', () => {
    const c = workoutStickerCard({ type: 'ladder', key: 'mouse', isNew: true, count: 1, shiny: false, sets: 4 }, ctx(0));
    expect(c).toMatchObject({ head: 'You completed', pill: '4 sets', title: 'The Mouse' });
    expect(info(c)).toBe('For finishing 3 or more sets in a workout. A mouse can squeeze through a gap about as wide as a pencil.');
    expect(workoutStickerCard({ type: 'ladder', key: 'hummingbird', isNew: true, count: 1, shiny: false, sets: 1 }, ctx(0)).pill).toBe('1 set');
  });

  it('workout milestone with the next one', () => {
    const c = workoutStickerCard({ type: 'special', key: 'red-fox' }, ctx(1000, 'kg'));
    expect(c).toMatchObject({ head: 'You have done', pill: '5 workouts', title: 'The Red fox' });
    expect(info(c)).toBe('For reaching 5 workouts. Next up: the Wolf at 20.');
  });

  it('the last milestone is gold and has no next', () => {
    const c = workoutStickerCard({ type: 'special', key: 'simurgh' }, ctx(1000, 'kg'));
    expect(c.gold).toBe(true);
    expect(info(c)).toBe('For reaching 750 workouts.');
  });

  it('personal-best count', () => {
    const c = workoutStickerCard({ type: 'special', key: 'ram' }, ctx(1000, 'kg'));
    expect(c).toMatchObject({ head: 'You have set', pill: '20 personal bests' });
    expect(info(c)).toBe('For your 20th personal best. Next up: the Golden mammoth at 75.');
    expect(workoutStickerCard({ type: 'special', key: 'golden-mammoth' }, ctx(1000, 'kg')).gold).toBe(true);
  });

  it('firsts', () => {
    const w = workoutStickerCard({ type: 'special', key: 'waterfall' }, ctx(1000, 'kg'));
    expect(w).toMatchObject({ head: 'Your first', pill: 'Drop set' });
    expect(info(w)).toBe('For finishing your first drop set.');
    const s = workoutStickerCard({ type: 'special', key: 'sova' }, ctx(1000, 'kg'));
    expect(s).toMatchObject({ pill: 'Night session', title: 'Sova, the owl' });
    expect(info(s)).toMatch(/^For your first workout started from 9 pm\. Sova means 'owl'/);
    expect(workoutStickerCard({ type: 'special', key: 'otter-pair' }, ctx(1)).pill).toBe('Superset');
    expect(workoutStickerCard({ type: 'special', key: 'oxpecker-and-rhino' }, ctx(1)).pill).toBe('Coach-logged workout');
  });

  it('seasonal', () => {
    const c = workoutStickerCard({ type: 'special', key: 'diwali-diya' }, ctx(1000, 'kg'));
    expect(c).toMatchObject({ head: 'You trained for', pill: 'Diwali', title: 'The Diwali diya' });
    expect(info(c)).toBe('A seasonal sticker: once a year, for a workout around Diwali.');
  });

  it('rare finds by streak, workouts, bests and lifetime total', () => {
    const q = workoutStickerCard({ type: 'rare', key: 'quokka' }, ctx(1000, 'kg'));
    expect(q).toMatchObject({ badge: { lines: ['RARE', 'FIND!'] }, head: 'Your streak', pill: '4 weeks' });
    expect(info(q)).toBe('For training 4 weeks in a row.');
    expect(workoutStickerCard({ type: 'rare', key: 'axolotl' }, ctx(1)).pill).toBe('10 workouts');
    expect(workoutStickerCard({ type: 'rare', key: 'fennec-fox' }, ctx(1)).pill).toBe('5 personal bests');
    const n = workoutStickerCard({ type: 'rare', key: 'narwhal' }, ctx(1, 'lb'));
    // 1,000,000 kg is 2,204,622.6 lb: rounded down, never up.
    expect(n).toMatchObject({ head: 'You have lifted in total', pill: '2,204,622+ lb' });
    expect(info(n)).toBe('For passing 2,204,622 lb lifted with Sovafit.');
  });

  it('surprise drop: the total, no odds', () => {
    const c = workoutStickerCard({ type: 'drop', key: 'pink-river-dolphin' }, ctx(lb(9420)));
    expect(c).toMatchObject({ badge: { lines: ['SURPRISE!'] }, head: 'You have lifted', pill: '9,420 lb' });
    expect(info(c)).toBe('A surprise visitor. It turns up at random after a workout.');
  });

  it('landmark: the week and the next stop', () => {
    const c = workoutStickerCard({ type: 'landmark', key: 'great-pyramid' }, ctx(1000, 'kg'));
    expect(c).toMatchObject({ badge: { lines: ['LANDMARK!'] }, head: 'Your streak', pill: '12 weeks', title: 'The Great Pyramid' });
    expect(info(c)).toBe('Week 12 of your journey. Next stop: the Eiffel Tower at week 16.');
    expect(workoutStickerCard({ type: 'landmark', key: 'chichen-itza' }, ctx(1)).pill).toBe('1 week');
    expect(workoutStickerCard({ type: 'landmark', key: 'petra' }, ctx(1)).title).toBe('Petra');
    // Week 52 is the end of the journey until set 2 is on.
    expect(info(workoutStickerCard({ type: 'landmark', key: 'great-wall' }, ctx(1)))).toBe('Week 52 of your journey.');
    expect(info(workoutStickerCard({ type: 'landmark', key: 'great-wall' }, { ...ctx(1), set2: true }))).toBe(
      'Week 52 of your journey. Next stop: the Gateway of India at week 60.',
    );
  });

  it('Legends: gold, by requirement', () => {
    const d = workoutStickerCard({ type: 'legend', key: 'dragon' }, ctx(1000, 'kg'));
    expect(d).toMatchObject({ badge: { lines: ['LEGEND!'], gold: true }, gold: true, head: 'You have done', pill: '100 workouts' });
    expect(info(d)).toBe('A Legend, for 100 workouts.');
    const p = workoutStickerCard({ type: 'legend', key: 'phoenix' }, ctx(lb(11240)));
    expect(p).toMatchObject({ head: 'You have lifted', pill: '11,240 lb' });
    expect(info(p)).toBe('A Legend, for coming back after 14 or more days off.');
    expect(workoutStickerCard({ type: 'legend', key: 'selkie' }, ctx(1)).pill).toBe('6 weeks');
    expect(workoutStickerCard({ type: 'legend', key: 'chimera' }, ctx(1))).toMatchObject({ head: 'You have set', pill: '3 personal bests' });
    expect(info(workoutStickerCard({ type: 'legend', key: 'chimera' }, ctx(1)))).toBe('A Legend, for personal bests on 3 exercises in one workout.');
    expect(workoutStickerCard({ type: 'legend', key: 'kraken' }, ctx(1, 'kg'))).toMatchObject({ head: 'You have lifted in total', pill: '10,000,000+ kg' });
    expect(info(workoutStickerCard({ type: 'legend', key: 'unicorn' }, ctx(1)))).toBe('A Legend, found by luck.');
    expect(info(workoutStickerCard({ type: 'legend', key: 'baku' }, ctx(1)))).toBe('A Legend, for 10 workouts before 7 am.');
    expect(workoutStickerCard({ type: 'legend', key: 'pegasus' }, ctx(1)).title).toBe('Pegasus');
  });

  it('a Legend with no weight on a workout total falls back to "Workout done"', () => {
    expect(workoutStickerCard({ type: 'legend', key: 'unicorn' }, ctx(0)).pill).toBe('Workout done');
  });

  it('an unknown key still makes a card', () => {
    const c = workoutStickerCard({ type: 'rare', key: 'nope' }, ctx(1));
    expect(c.title).toBe('The nope');
  });
});

describe('the Zoo book card', () => {
  it('no badge, the count in the pill, the first earned date, the fun fact', () => {
    const c = zooStickerCard(
      { key: 'giraffe', name: 'Giraffe', fact: 'Giraffes can sprint.', count: 3, shiny: false, firstEarnedAt: '2026-11-12T10:00:00Z' },
      () => '12 Nov 2026',
    );
    expect(c).toMatchObject({ badge: null, head: 'From my Zoo book', pill: 'Giraffe ×3', sub: 'First earned 12 Nov 2026', title: 'The Giraffe' });
    expect(info(c)).toBe('Giraffes can sprint.');
  });

  it('a shiny or gold one keeps its look', () => {
    const c = zooStickerCard({ key: 'dragon', name: 'Dragon', fact: 'x', count: 1, shiny: true, firstEarnedAt: null }, () => '');
    expect(c).toMatchObject({ shiny: true, gold: true, sub: null });
  });
});

describe('accessibility label', () => {
  it('reads the whole card', () => {
    const c = workoutStickerCard({ type: 'special', key: 'bull' }, ctx(lb(18830)));
    expect(c.label).toBe(
      'New sticker! You have lifted 18,830 lb. Thursday – Upper. The Bull. For your first personal best! You lifted the equivalent of a bull (≈ 1,900 lb) almost 10 times',
    );
  });
});

describe('a lifetime threshold is rounded down', () => {
  it('never shows more than the threshold', () => {
    expect(weightDown(lb(9420), 'lb')).toBe('9,420 lb');
    expect(weightDown(1000.9, 'kg')).toBe('1,000 kg');
    expect(weightDown(100, 'lb')).toBe('220 lb'); // 220.46
    expect(workoutStickerCard({ type: 'legend', key: 'roc' }, ctx(1, 'lb')).pill).toBe('5,511,556+ lb'); // 5,511,556.6
  });
});

describe('collected later (Surprise!)', () => {
  it('says SURPRISE! in the badge, keeping SHINY! and a Legend’s gold badge', () => {
    const s = { ...ctx(1000, 'kg'), surprise: true };
    expect(workoutStickerCard({ type: 'rare', key: 'quokka' }, s).badge).toEqual({ lines: ['SURPRISE!'], gold: false });
    expect(workoutStickerCard({ type: 'landmark', key: 'petra' }, s).badge?.lines).toEqual(['SURPRISE!']);
    expect(workoutStickerCard({ type: 'ladder', key: 'giraffe', isNew: false, count: 2, shiny: true }, s).badge?.lines).toEqual(['SURPRISE!', 'SHINY!']);
    expect(workoutStickerCard({ type: 'legend', key: 'dragon' }, s).badge).toEqual({ lines: ['LEGEND!'], gold: true });
    expect(workoutStickerCard({ type: 'rare', key: 'quokka' }, s).label).toMatch(/^Surprise! /);
  });
});

describe('revealCardLabel', () => {
  it('reads the headline then the card, not saying the top line twice', () => {
    const later = workoutStickerCard({ type: 'rare', key: 'quokka' }, { ...ctx(1000, 'kg'), surprise: true });
    expect(revealCardLabel('Surprise!', 'Quokka!', later)).toBe('Quokka! Your streak 4 weeks. Thursday – Upper. The Quokka. For training 4 weeks in a row.');
    const fresh = workoutStickerCard({ type: 'rare', key: 'quokka' }, ctx(1000, 'kg'));
    expect(revealCardLabel('Rare find!', 'Quokka!', fresh)).toBe('Quokka! Your streak 4 weeks. Thursday – Upper. The Quokka. For training 4 weeks in a row.');
    // A different top line keeps the badge's words.
    expect(revealCardLabel('Milestone!', 'Quokka!', fresh)).toMatch(/^Quokka! Rare find! Your streak/);
  });
});
