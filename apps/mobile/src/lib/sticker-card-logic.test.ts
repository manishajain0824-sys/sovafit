import { describe, expect, it } from 'vitest';
import { KG_PER_LB, STICKERS } from '@caltracker/shared';
import { INFO_HIT, capFirst, cardInfoSheet, cardInfoText, feedStickerCard, revealCardLabel, weightDown, workoutStickerCard, zooStickerCard, type StickerCardData } from './sticker-card-logic';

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

describe('the workout’s total weight on the card (head coach feedback, 8 Dec)', () => {
  it('adds "18,860 lb lifted" under the name when the pill says something else', () => {
    const c = workoutStickerCard({ type: 'legend', key: 'minotaur' }, ctx(lb(18860), 'lb', 'Monday Upper'));
    expect(c.pill).toBe('10 personal bests');
    expect(c.sub).toBe('Monday Upper · 18,860 lb lifted');
    expect(c.label).toContain('18,860 lb lifted');
  });

  it('says it in kg for a kg lifter', () => {
    expect(workoutStickerCard({ type: 'legend', key: 'minotaur' }, ctx(8555, 'kg', 'Monday Upper')).sub).toBe('Monday Upper · 8,555 kg lifted');
  });

  it('leaves it out when the pill already is the total', () => {
    expect(workoutStickerCard({ type: 'ladder', key: 'giraffe', isNew: true, count: 1, shiny: false }, ctx(lb(3175), 'lb', 'Wednesday – Lower')).sub).toBe(
      'Wednesday – Lower',
    );
  });

  it('leaves it out for a bodyweight-only workout', () => {
    expect(workoutStickerCard({ type: 'legend', key: 'minotaur' }, ctx(0, 'lb', 'Monday Upper')).sub).toBe('Monday Upper');
  });

  it('shortens a long name so the total always fits', () => {
    const sub = workoutStickerCard({ type: 'legend', key: 'minotaur' }, ctx(lb(18860), 'lb', 'A very long workout name that goes on and on and on')).sub!;
    expect(sub).toBe('A very long workout name that goes on a… · 18,860 lb lifted');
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

  it('capFirst: the pill starts with a capital, the rest is untouched', () => {
    expect(capFirst('by luck')).toBe('By luck');
    expect(capFirst('a surprise visitor')).toBe('A surprise visitor');
    expect(capFirst('25,160 lb')).toBe('25,160 lb');
    expect(capFirst('')).toBe('');
  });

  it('surprise drop: what happened, no weight and no odds', () => {
    const c = workoutStickerCard({ type: 'drop', key: 'pink-river-dolphin' }, ctx(lb(9420)));
    expect(c).toMatchObject({ badge: { lines: ['SURPRISE!'] }, head: 'You found', pill: 'a surprise visitor' });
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
    expect(p).toMatchObject({ head: 'You came back', pill: 'after 14 days off' });
    expect(info(p)).toBe('A Legend, for coming back after 14 or more days off.');
    expect(workoutStickerCard({ type: 'legend', key: 'selkie' }, ctx(1)).pill).toBe('6 weeks');
    expect(workoutStickerCard({ type: 'legend', key: 'chimera' }, ctx(1))).toMatchObject({ head: 'You set', pill: '3 personal bests in one workout' });
    expect(info(workoutStickerCard({ type: 'legend', key: 'chimera' }, ctx(1)))).toBe('A Legend, for personal bests on 3 exercises in one workout.');
    expect(workoutStickerCard({ type: 'legend', key: 'kraken' }, ctx(1, 'kg'))).toMatchObject({ head: 'You have lifted in total', pill: '10,000,000+ kg' });
    expect(info(workoutStickerCard({ type: 'legend', key: 'unicorn' }, ctx(1)))).toBe('A Legend, found by luck.');
    expect(info(workoutStickerCard({ type: 'legend', key: 'baku' }, ctx(1)))).toBe('A Legend, for 10 workouts before 7 am.');
    expect(workoutStickerCard({ type: 'legend', key: 'pegasus' }, ctx(1)).title).toBe('Pegasus');
  });

  it('a Legend that is not about weight never mentions it, even with no weight at all', () => {
    expect(workoutStickerCard({ type: 'legend', key: 'unicorn' }, ctx(0))).toMatchObject({ head: 'You found it', pill: 'by luck' });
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
    expect(revealCardLabel('Surprise!', 'Quokka!', later)).toBe('Quokka! Your streak 4 weeks. Thursday – Upper · 1,000 kg lifted. The Quokka. For training 4 weeks in a row.');
    const fresh = workoutStickerCard({ type: 'rare', key: 'quokka' }, ctx(1000, 'kg'));
    expect(revealCardLabel('Rare find!', 'Quokka!', fresh)).toBe('Quokka! Your streak 4 weeks. Thursday – Upper · 1,000 kg lifted. The Quokka. For training 4 weeks in a row.');
    // A different top line keeps the badge's words.
    expect(revealCardLabel('Milestone!', 'Quokka!', fresh)).toMatch(/^Quokka! Rare find! Your streak/);
  });
});

describe('feedStickerCard (a sticker post in the Community feed, approved mock-up 2026-12-04)', () => {
  const post = (
    stickerKey: string,
    extra: { volumeKg?: number | null; setCount?: number | null; shiny?: boolean; count?: number; numbersFrom?: 'latest' | 'first' | null } = {},
  ) => ({
    kind: 'sticker' as const,
    stickerKey,
    shiny: extra.shiny ?? false,
    count: extra.count ?? 1,
    ...('volumeKg' in extra ? { volumeKg: extra.volumeKg } : {}),
    ...('setCount' in extra ? { setCount: extra.setCount } : {}),
    ...('numbersFrom' in extra ? { numbersFrom: extra.numbersFrom } : {}),
  });

  it('a first: about the poster, for readers, with no workout name', () => {
    const c = feedStickerCard(post('waterfall', { volumeKg: 1000, setCount: 9 }), 'lb', 'Parv Jain')!;
    expect(c).toMatchObject({ head: 'Parv’s first', pill: 'Drop set', title: 'The Waterfall', sub: null, badge: { lines: ['NEW', 'STICKER!'] } });
    expect(info(c)).toBe('For finishing a first drop set.');
    expect(c.label).toBe('New sticker! Parv’s first Drop set. The Waterfall. For finishing a first drop set.');
  });

  it('the Bull: what the poster lifted, never rounded up, in the reader’s units', () => {
    const c = feedStickerCard(post('bull', { volumeKg: lb(18830), setCount: 20 }), 'lb', 'Luis')!;
    expect(c).toMatchObject({ head: 'Luis lifted', pill: '18,830 lb', title: 'The Bull' });
    expect(info(c)).toBe('For a first personal best. Luis lifted the equivalent of a bull (≈ 1,900 lb) almost 10 times');
    const kg = feedStickerCard(post('bull', { volumeKg: lb(18830), setCount: 20 }), 'kg', 'Luis')!;
    expect(kg.pill).toBe('8,541 kg');
    expect(info(kg)).toBe('For a first personal best. Luis lifted the equivalent of a bull (≈ 870 kg) almost 10 times');
  });

  it('the Bull on an older post (no volume) still says why', () => {
    const c = feedStickerCard(post('bull'), 'lb', 'Luis')!;
    expect(c).toMatchObject({ head: 'Luis’s first', pill: 'Personal best' });
    expect(info(c)).toBe('For a first personal best.');
  });

  it('a weight animal: the earning workout’s total and the comparison', () => {
    const c = feedStickerCard(post('giraffe', { volumeKg: lb(3175), setCount: 18 }), 'lb', 'Vaishali Kohli')!;
    expect(c).toMatchObject({ head: 'Vaishali lifted', pill: '3,175 lb', badge: { lines: ['NEW', 'STICKER!'] } });
    expect(info(c)).toBe('The equivalent of a giraffe (≈ 2,600 lb) 1.2 times');
    expect(feedStickerCard(post('giraffe', { volumeKg: lb(3175), shiny: true, count: 1 }), 'lb', 'Vaishali')!.badge?.lines).toEqual(['SHINY!']);
  });

  it('a repeat never shows a count and never claims NEW: SHINY! if shiny, else no bubble', () => {
    const again = feedStickerCard(post('giraffe', { volumeKg: lb(4000), count: 3, numbersFrom: 'latest' }), 'lb', 'Vaishali')!;
    expect(again.badge).toBeNull();
    expect(again).toMatchObject({ head: 'Vaishali lifted', pill: '4,000 lb' });
    expect(again.label).not.toMatch(/×|again|new sticker/i);
    expect(feedStickerCard(post('giraffe', { volumeKg: lb(4000), count: 3, shiny: true }), 'lb', 'Vaishali')!.badge?.lines).toEqual(['SHINY!']);
  });

  it('a repeat whose numbers are the first earning says so', () => {
    const c = feedStickerCard(post('giraffe', { volumeKg: lb(3175), count: 3, numbersFrom: 'first' }), 'lb', 'Vaishali')!;
    expect(c.head).toBe('The first time, Vaishali lifted');
    expect(c.badge).toBeNull();
    // The composer's own preview: past tense, as in the line above ("you lifted", not "you have lifted").
    const own = feedStickerCard(post('giraffe', { volumeKg: lb(3175), count: 3, numbersFrom: 'first' }), 'lb', 'You')!;
    expect(own.head).toBe('The first time, you lifted');
    // Once only, or a sticker whose card has no workout numbers: nothing to say.
    expect(feedStickerCard(post('giraffe', { volumeKg: lb(3175), count: 1, numbersFrom: 'first' }), 'lb', 'Vaishali')!.head).toBe('Vaishali lifted');
  });

  it('a light animal: the sets', () => {
    const c = feedStickerCard(post('mouse', { volumeKg: 0, setCount: 4 }), 'kg', 'Pat')!;
    expect(c).toMatchObject({ head: 'Pat completed', pill: '4 sets' });
  });

  it('other types in the third person', () => {
    expect(feedStickerCard(post('red-fox'), 'kg', 'Pat')).toMatchObject({ head: 'Pat has done', pill: '5 workouts' });
    const ram = feedStickerCard(post('ram'), 'kg', 'Pat')!;
    expect(ram.head).toBe('Pat has set');
    expect(info(ram)).toBe('For a 20th personal best. Next up: the Golden mammoth at 75.');
    expect(feedStickerCard(post('quokka'), 'kg', 'Pat')).toMatchObject({ head: 'Pat’s streak', badge: { lines: ['RARE', 'FIND!'] } });
    expect(feedStickerCard(post('narwhal'), 'lb', 'Pat')!.head).toBe('Pat has lifted in total');
    expect(feedStickerCard(post('diwali-diya'), 'kg', 'Pat')!.head).toBe('Pat trained for');
    expect(info(feedStickerCard(post('great-pyramid'), 'kg', 'Pat')!)).toBe('Week 12 of Pat’s journey. Next stop: the Eiffel Tower at week 16.');
    expect(info(feedStickerCard(post('oxpecker-and-rhino'), 'kg', 'Pat')!)).toBe('For a first workout logged with a coach.');
    expect(feedStickerCard(post('dragon'), 'kg', 'Pat')).toMatchObject({ badge: { lines: ['LEGEND!'], gold: true }, head: 'Pat has done' });
    expect(feedStickerCard(post('pink-river-dolphin'), 'lb', 'Pat')).toMatchObject({ head: 'Pat found', pill: 'a surprise visitor' });
    expect(feedStickerCard(post('phoenix'), 'lb', 'Pat')).toMatchObject({ head: 'Pat came back', pill: 'after 14 days off' });
  });

  it('a name ending in s: Luis’s; the composer’s own preview ("You") keeps the shipped words', () => {
    expect(feedStickerCard(post('waterfall'), 'kg', 'Luis Ortega')!.head).toBe('Luis’s first');
    const mine = feedStickerCard(post('waterfall'), 'kg', 'You')!;
    expect(mine.head).toBe('Your first');
    expect(info(mine)).toBe('For finishing your first drop set.');
    expect(feedStickerCard(post('bull', { volumeKg: lb(18830) }), 'lb', 'You')!.head).toBe('You have lifted');
  });

  it('falls back (null: the older card) when a number it needs is missing', () => {
    expect(feedStickerCard(post('giraffe'), 'lb', 'Pat')).toBeNull();
    expect(feedStickerCard(post('giraffe', { volumeKg: null, setCount: 4 }), 'lb', 'Pat')).toBeNull();
    expect(feedStickerCard(post('mouse', { volumeKg: 0 }), 'lb', 'Pat')).toBeNull();
    expect(feedStickerCard(post('not-a-sticker', { volumeKg: 1, setCount: 1 }), 'lb', 'Pat')).toBeNull();
  });
});

describe('feed cards say what earned a sticker that is not about weight', () => {
  const post = (stickerKey: string) => ({ kind: 'sticker' as const, stickerKey, shiny: false, count: 1 });
  const said = (key: string) => {
    const c = feedStickerCard(post(key), 'lb', 'Luis Ortega')!;
    return `${c.head} ${c.pill}`;
  };
  it('Chimera: Luis set 3 personal bests in one workout (no workout numbers needed)', () => {
    expect(said('chimera')).toBe('Luis set 3 personal bests in one workout');
  });
  it('every other requirement kind, with no weight at all', () => {
    expect(said('phoenix')).toBe('Luis came back after 14 days off');
    expect(said('yeti')).toBe('Luis did 12 workouts in one winter');
    expect(said('baku')).toBe('Luis did 10 workouts before 7 am');
    expect(said('jackalope')).toBe('Luis did 10 workouts from 9 pm');
    expect(said('mermaid')).toBe('Luis found it by luck');
    expect(said('pink-river-dolphin')).toBe('Luis found a surprise visitor');
  });
});

describe('feedStickerCard for a workout post that carries a sticker (shared from the reveal)', () => {
  const workoutPost = (stickerKey: string | null, extra: Record<string, unknown> = {}) =>
    ({
      kind: 'workout' as const,
      logId: '00000000-0000-4000-8000-000000000001',
      workoutName: 'Parv - Lower',
      finishedAt: null,
      exerciseCount: 11,
      setCount: 25,
      stickerKey,
      multiple: null,
      shiny: false,
      volumeKg: 2854.5,
      ...extra,
    }) as Parameters<typeof feedStickerCard>[0];

  it('Otter pair, first superset: NEW STICKER!, third person, no workout name', () => {
    const c = feedStickerCard(workoutPost('otter-pair', { firstEarn: true }), 'lb', 'Parv Jain')!;
    expect(c).toMatchObject({ head: 'Parv’s first', pill: 'Superset', sub: null, badge: { lines: ['NEW', 'STICKER!'] } });
    expect(info(c)).toBe('For finishing a first superset.');
    expect(c.label).not.toMatch(/Lower|6,293/);
  });

  it('Chimera: why earned', () => {
    const c = feedStickerCard(workoutPost('chimera', { firstEarn: true }), 'lb', 'Ece K')!;
    expect(c).toMatchObject({ head: 'Ece set', pill: '3 personal bests in one workout' });
  });

  it('a weight sticker uses the workout’s own total and sets', () => {
    const c = feedStickerCard(workoutPost('giraffe', { firstEarn: true, volumeKg: lb(3175) }), 'lb', 'Vaishali K')!;
    expect(c).toMatchObject({ head: 'Vaishali lifted', pill: '3,175 lb', badge: { lines: ['NEW', 'STICKER!'] } });
  });

  it('a shiny repeat: SHINY!, never NEW or a count', () => {
    const c = feedStickerCard(workoutPost('giraffe', { firstEarn: false, shiny: true, volumeKg: lb(4000) }), 'lb', 'Vaishali K')!;
    expect(c.badge?.lines).toEqual(['SHINY!']);
    expect(feedStickerCard(workoutPost('giraffe', { firstEarn: false, volumeKg: lb(4000) }), 'lb', 'Vaishali K')!.badge).toBeNull();
  });

  it('an older post without firstEarn shows no NEW bubble; one without a volume or a sticker keeps the older card', () => {
    expect(feedStickerCard(workoutPost('giraffe', { volumeKg: lb(4000) }), 'lb', 'Vaishali K')!.badge).toBeNull();
    expect(feedStickerCard(workoutPost('giraffe', { volumeKg: null }), 'lb', 'Vaishali K')).toBeNull();
    expect(feedStickerCard(workoutPost(null), 'lb', 'Vaishali K')).toBeNull();
    expect(feedStickerCard({ kind: 'pr', logId: '00000000-0000-4000-8000-000000000001', workoutName: 'x', finishedAt: null, prs: [{ exerciseName: 'Squat', prKind: 'heaviest', valueKg: 100, reps: null }] }, 'lb', 'V')).toBeNull();
  });

  it('the composer’s preview ("You") keeps the owner’s words', () => {
    expect(feedStickerCard(workoutPost('otter-pair', { firstEarn: true }), 'lb', 'You')!.head).toBe('Your first');
  });
});

describe('the info sheet behind the card\u2019s "i"', () => {
  it('shows the card title and its info line as plain text', () => {
    expect(cardInfoSheet({ title: 'Landmark', info: [{ text: 'Four weeks in a row, ' }, { text: 'nice', bold: true }] })).toEqual({
      title: 'Landmark',
      body: 'Four weeks in a row, nice',
    });
  });
});

describe('the info sheet\u2019s fun fact', () => {
  const info = [{ text: 'For reaching 10 workouts' }];
  it('adds the catalogue fact under the meaning for a known sticker', () => {
    const s = STICKERS.find((x) => x.key === 'axolotl')!;
    expect(cardInfoSheet({ title: 'The Axolotl', info, stickerKey: 'axolotl' }).body).toBe(`For reaching 10 workouts\n\n${s.fact}`);
  });
  it('every sticker in the catalogue has a fact the sheet shows', () => {
    for (const s of STICKERS) {
      expect(s.fact.length, s.key).toBeGreaterThan(0);
      expect(cardInfoSheet({ title: s.name, info, stickerKey: s.key }).body, s.key).toContain(s.fact);
    }
  });
  it('does not repeat a fact the info line already ends with (real card output: a light animal, Sova)', () => {
    for (const key of ['mouse', 'sova']) {
      const card = feedStickerCard({ kind: 'sticker', stickerKey: key, shiny: false, count: 1, volumeKg: 0, setCount: 4 }, 'kg', 'Pat')!;
      const fact = STICKERS.find((x) => x.key === key)!.fact;
      const body = cardInfoSheet(card).body;
      expect(card.info.map((p) => p.text).join(''), key).toContain(fact);
      expect(body.split(fact).length - 1, key).toBe(1);
    }
  });
  it('an unknown or missing sticker falls back to the info line alone', () => {
    expect(cardInfoSheet({ title: 'x', info, stickerKey: 'nope' }).body).toBe('For reaching 10 workouts');
    expect(cardInfoSheet({ title: 'x', info }).body).toBe('For reaching 10 workouts');
  });
});

describe('the info sheet says why the sticker was awarded, then the fun fact', () => {
  const sheet = (stickerKey: string, extra: object = {}, name = 'Pat') =>
    cardInfoSheet(feedStickerCard({ kind: 'sticker', stickerKey, shiny: false, count: 1, volumeKg: 1440, setCount: 4, ...extra } as never, 'lb', name)!).body;
  const fact = (key: string) => STICKERS.find((x) => x.key === key)!.fact;
  it('a heavy animal: the lifted total is the reason, not the comparison', () => {
    const body = sheet('giraffe');
    expect(body).toBe(`For lifting 3,175 lb in one workout.\n\n${fact('giraffe')}`);
    expect(body).not.toContain('equivalent');
  });
  it('a light animal: the sets are the reason and the fact appears once', () => {
    const body = sheet('mouse');
    expect(body).toMatch(new RegExp(`^For finishing (1 set|\\d+ or more sets) in a workout\\.\\n\\n${fact('mouse').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    expect(body.split(fact('mouse')).length - 1).toBe(1);
  });
  it('Sova: the night session is the reason, then its fact once', () => {
    expect(sheet('sova')).toBe(`For a first workout started from 9 pm.\n\n${fact('sova')}`);
  });
  it('a first and a milestone lead with their reason', () => {
    expect(sheet('waterfall')).toMatch(/^For finishing a first drop set\.\n\n/);
    expect(sheet('wolf')).toMatch(/^For reaching 20 workouts\./);
  });
  it('a first personal best keeps only its reason, not the comparison', () => {
    const body = sheet('bull');
    expect(body.startsWith('For a first personal best.\n\n')).toBe(true);
    expect(body).not.toContain('equivalent');
  });
  it('a legend and a landmark say what earned them', () => {
    expect(sheet('unicorn')).toMatch(/^A Legend, found by luck\./);
    expect(sheet('great-pyramid')).toMatch(/^Week 12 of Pat’s journey\./);
  });
  it('a custom sticker with no wording of its own still gets a reason first and the fact after', () => {
    const body = cardInfoSheet({ title: 'T', info: [{ text: 'x' }], reason: 'For something.', stickerKey: 'axolotl' }).body;
    expect(body).toBe(`For something.\n\n${fact('axolotl')}`);
  });
  it('every catalogue sticker puts a reason ahead of its fact', () => {
    for (const s of STICKERS) {
      const c = workoutStickerCard(s.kind === 'ladder' ? { type: 'ladder', key: s.key, isNew: true, count: 0, shiny: false, sets: 4 } : { type: s.kind === 'legend' || s.kind === 'rare' || s.kind === 'drop' || s.kind === 'landmark' ? s.kind : 'special', key: s.key }, { volumeKg: 1440, units: 'lb', workoutName: null });
      expect(c.reason.length, s.key).toBeGreaterThan(0);
      expect(cardInfoSheet(c).body.startsWith(c.reason), s.key).toBe(true);
    }
  });
});

describe('the "i" tap area', () => {
  it('is at least 44 pt each way around the 0.88-scaled 26 pt icon', () => {
    const icon = Math.round(26 * 0.88);
    expect(icon + INFO_HIT.left + INFO_HIT.right).toBeGreaterThanOrEqual(44);
    expect(icon + INFO_HIT.top + INFO_HIT.bottom).toBeGreaterThanOrEqual(44);
  });
});
