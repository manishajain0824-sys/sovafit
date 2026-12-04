import { describe, expect, it } from 'vitest';
import {
  CARD_REFERENCE_WEIGHT_KG,
  cardAnimalName,
  cardReferenceKg,
  equivalenceParts,
  equivalenceText,
  multipleText,
  readingWeight,
  timesWording,
} from '../../src/awards/card-wording';
import { STICKERS } from '../../src/awards/catalogue';
import { KG_PER_LB } from '../../src/units/units';

const lb = (n: number) => n * KG_PER_LB;
/** The words of a 'times' wording, or its kind. */
const wordsFor = (r: number) => {
  const t = timesWording(r);
  return t.kind === 'times' ? t.text : t.kind;
};
const weightOf = (key: string) => STICKERS.find((s) => s.key === key)!.weightKg!;

describe('timesWording: never round up', () => {
  it('says "almost N" within 0.1 below a whole number, at any size', () => {
    expect(timesWording(2.9994)).toEqual({ kind: 'times', text: 'almost 3 times', almost: true });
    expect(timesWording(9.91)).toEqual({ kind: 'times', text: 'almost 10 times', almost: true });
    expect(timesWording(23.95)).toEqual({ kind: 'times', text: 'almost 24 times', almost: true });
    expect(timesWording(1.95)).toEqual({ kind: 'times', text: 'almost 2 times', almost: true });
    // Exactly 0.1 below still counts (2.9 is "almost 3"), despite 3 - 2.9 being 0.10000000000000009 in floating point.
    expect(wordsFor(2.9)).toBe('almost 3 times');
    expect(wordsFor(1499.95)).toBe('almost 1,500 times');
  });

  it('rounds down to one decimal from 1.1 to 10', () => {
    expect(timesWording(1.51)).toEqual({ kind: 'times', text: '1.5 times', almost: false });
    expect(timesWording(1.2)).toEqual({ kind: 'times', text: '1.2 times', almost: false });
    expect(timesWording(3.47)).toEqual({ kind: 'times', text: '3.4 times', almost: false });
    expect(timesWording(2.89)).toEqual({ kind: 'times', text: '2.8 times', almost: false });
    expect(timesWording(9.89)).toEqual({ kind: 'times', text: '9.8 times', almost: false });
    // 0.3 * 10 is 2.9999… in floating point: one tenth must not be lost.
    expect(wordsFor(2.3)).toBe('2.3 times');
  });

  it('adds "!" when the one decimal lands on a whole number', () => {
    expect(timesWording(3.0005)).toEqual({ kind: 'times', text: '3 times!', almost: false });
    expect(timesWording(2)).toEqual({ kind: 'times', text: '2 times!', almost: false });
    expect(wordsFor(4.04)).toBe('4 times!');
  });

  it('treats a ratio a hair under a whole number from floating point as that number, not "almost"', () => {
    expect(wordsFor(2.9999999999999996)).toBe('3 times!');
    expect(timesWording(0.9999999999999998)).toEqual({ kind: 'whole' });
  });

  it('rounds down to whole numbers from 10 up', () => {
    expect(timesWording(13.87)).toEqual({ kind: 'times', text: '13 times!', almost: false });
    expect(wordsFor(23.2)).toBe('23 times!');
    expect(wordsFor(10)).toBe('10 times!');
    expect(wordsFor(10.05)).toBe('10 times!');
    expect(wordsFor(19.89)).toBe('19 times!');
  });

  it('groups thousands on huge ratios', () => {
    expect(wordsFor(12345.6)).toBe('12,345 times!');
    expect(wordsFor(1_000_000.2)).toBe('1,000,000 times!');
  });

  it('says "a whole" from 1 to just under 1.1', () => {
    expect(timesWording(1)).toEqual({ kind: 'whole' });
    expect(timesWording(1.09)).toEqual({ kind: 'whole' });
    expect(timesWording(1.1).kind).toBe('times');
    expect(wordsFor(1.1)).toBe('1.1 times');
  });

  it('rounds a part down to the nearest 10 % under 1, and says "less than 10%" under 0.1', () => {
    expect(timesWording(0.85)).toEqual({ kind: 'part', pct: 80 });
    expect(timesWording(0.99)).toEqual({ kind: 'part', pct: 90 });
    expect(timesWording(0.3)).toEqual({ kind: 'part', pct: 30 });
    expect(timesWording(0.1)).toEqual({ kind: 'part', pct: 10 });
    expect(timesWording(0.099)).toEqual({ kind: 'part', pct: 0 });
    expect(timesWording(0.0001)).toEqual({ kind: 'part', pct: 0 });
    expect(timesWording(0)).toEqual({ kind: 'part', pct: 0 });
  });
});

describe('readingWeight', () => {
  it('rounds down in steps of 1, 10, 50, 100, 1,000', () => {
    expect(readingWeight(26.46, false)).toBe(26);
    expect(readingWeight(992, false)).toBe(990);
    expect(readingWeight(2645.5, false)).toBe(2600);
    expect(readingWeight(8818.5, false)).toBe(8800);
    expect(readingWeight(66138.7, false)).toBe(66100);
    expect(readingWeight(330693, false)).toBe(330000);
  });

  it('rounds up on an "almost" card', () => {
    expect(readingWeight(17637, true)).toBe(17700);
    expect(readingWeight(1896, true)).toBe(1900);
    expect(readingWeight(26.46, true)).toBe(27);
  });

  it('keeps a weight already on a step (floating point included)', () => {
    expect(readingWeight(1900, false)).toBe(1900);
    expect(readingWeight(1900, true)).toBe(1900);
    expect(readingWeight(lb(1900) / KG_PER_LB, false)).toBe(1900);
    expect(readingWeight(lb(1900) / KG_PER_LB, true)).toBe(1900);
  });

  it('keeps weights under 1 visible (a light animal never reaches the card, but nothing prints "≈ 0")', () => {
    expect(readingWeight(0.044, false)).toBe(0.04);
    expect(readingWeight(0.5, false)).toBe(0.5);
  });
});

describe('cardAnimalName', () => {
  it('lower-cases a common name but keeps a genus abbreviation', () => {
    expect(cardAnimalName('Giraffe')).toBe('giraffe');
    expect(cardAnimalName('Humpback whale')).toBe('humpback whale');
    expect(cardAnimalName('T. rex')).toBe('T. rex');
  });
});

describe('equivalenceText (the info row of a weight card)', () => {
  it('the Bull at about 1,900 lb: "almost 10 times"', () => {
    const e = equivalenceParts(lb(18830), cardReferenceKg('bull')!, 'Bull', 'lb', { lead: 'you' });
    expect(e.parts).toEqual([
      { text: 'You lifted the equivalent of a bull (≈ 1,900 lb) ' },
      { text: 'almost 10 times', bold: true },
    ]);
  });

  it('matches the mockup examples in lb', () => {
    expect(equivalenceText(lb(40), weightOf('corgi'), 'Corgi', 'lb')).toBe('The equivalent of a corgi (≈ 26 lb) 1.5 times');
    expect(equivalenceText(lb(3175), weightOf('giraffe'), 'Giraffe', 'lb')).toBe('The equivalent of a giraffe (≈ 2,600 lb) 1.2 times');
    expect(equivalenceText(lb(26460), weightOf('elephant'), 'Elephant', 'lb')).toBe('The equivalent of an elephant (≈ 8,800 lb) 3 times!');
    expect(equivalenceText(lb(31200), weightOf('elephant'), 'Elephant', 'lb')).toBe('The equivalent of an elephant (≈ 8,800 lb) 3.5 times');
    expect(equivalenceText(lb(104250), weightOf('humpback-whale'), 'Humpback whale', 'lb')).toBe(
      'The equivalent of a humpback whale (≈ 66,100 lb) 1.5 times',
    );
  });

  it('just under 3: "almost 3", with the weight rounded up so the sum still reads under 3', () => {
    // 52,900 lb ÷ 8,000 kg (17,637 lb) = 2.9994.
    expect(equivalenceText(lb(52900), 8000, 'T. rex', 'lb')).toBe('The equivalent of a T. rex (≈ 17,700 lb) almost 3 times');
  });

  it('a 10+ "almost": 23.95 times', () => {
    expect(equivalenceText(23.95 * 900, 900, 'Bison', 'kg')).toBe('The equivalent of a bison (≈ 900 kg) almost 24 times');
  });

  it('kg: 12,480 kg ÷ 900 kg = 13.87, rounded down to 13', () => {
    expect(equivalenceText(12480, 900, 'Bison', 'kg')).toBe('The equivalent of a bison (≈ 900 kg) 13 times!');
  });

  it('lb and kg give the same ratio (the maths is in kg)', () => {
    const inLb = equivalenceParts(lb(18830), 860, 'Bull', 'lb');
    const inKg = equivalenceParts(lb(18830), 860, 'Bull', 'kg');
    expect(inLb.ratio).toBe(inKg.ratio);
    expect(inKg.parts.at(-1)).toEqual({ text: 'almost 10 times', bold: true });
    expect(inKg.parts[0]!.text).toBe('The equivalent of a bull (≈ 860 kg) ');
  });

  it('a whole one', () => {
    expect(equivalenceText(1250, 1200, 'Giraffe', 'kg')).toBe('That’s a whole giraffe (≈ 1,200 kg)!');
    expect(equivalenceText(lb(1950), cardReferenceKg('bull')!, 'Bull', 'lb', { lead: 'you' })).toBe('You lifted a whole bull (≈ 1,900 lb)!');
  });

  it('under 1 (a corrected workout keeps its animal): rounded down to 10 %, then "Less than 10%"', () => {
    expect(equivalenceText(425, 500, 'Horse', 'kg')).toBe('About 80% of a horse (≈ 500 kg).');
    expect(equivalenceText(40, 500, 'Horse', 'kg')).toBe('Less than 10% of a horse (≈ 500 kg).');
    expect(equivalenceText(lb(500), cardReferenceKg('bull')!, 'Bull', 'lb', { lead: 'you' })).toBe(
      'You lifted about 20% of a bull (≈ 1,900 lb).',
    );
    expect(equivalenceText(lb(50), cardReferenceKg('bull')!, 'Bull', 'lb', { lead: 'you' })).toBe(
      'You lifted less than 10% of a bull (≈ 1,900 lb).',
    );
  });

  it('names someone else for readers of a shared card (the feed): same never-round-up wording', () => {
    const bull = cardReferenceKg('bull')!;
    expect(equivalenceText(lb(18830), bull, 'Bull', 'lb', { lead: 'you', who: 'Luis' })).toBe(
      'Luis lifted the equivalent of a bull (≈ 1,900 lb) almost 10 times',
    );
    expect(equivalenceText(lb(1950), bull, 'Bull', 'lb', { lead: 'you', who: 'Luis' })).toBe('Luis lifted a whole bull (≈ 1,900 lb)!');
    expect(equivalenceText(lb(500), bull, 'Bull', 'lb', { lead: 'you', who: 'Luis' })).toBe('Luis lifted about 20% of a bull (≈ 1,900 lb).');
    expect(equivalenceText(lb(50), bull, 'Bull', 'lb', { lead: 'you', who: 'Luis' })).toBe(
      'Luis lifted less than 10% of a bull (≈ 1,900 lb).',
    );
  });

  it('tiny totals against the lightest animals', () => {
    expect(equivalenceText(1.2, 1, 'Microraptor', 'kg')).toBe('The equivalent of a microraptor (≈ 1 kg) 1.2 times');
    expect(equivalenceText(lb(3), 1, 'Microraptor', 'lb')).toBe('The equivalent of a microraptor (≈ 2 lb) 1.3 times');
  });

  it('huge totals against the blue whale and the rabbit', () => {
    expect(equivalenceText(lb(2_205_410), 150000, 'Blue whale', 'lb')).toBe('The equivalent of a blue whale (≈ 330,000 lb) 6.6 times');
    expect(equivalenceText(1_000_000, 2, 'Rabbit', 'kg')).toBe('The equivalent of a rabbit (≈ 2 kg) 500,000 times!');
    expect(equivalenceText(3999.9, 2, 'Rabbit', 'kg')).toBe('The equivalent of a rabbit (≈ 2 kg) almost 2,000 times');
  });

  it('uses "an" before a vowel', () => {
    expect(equivalenceText(13000, 6000, 'Orca', 'kg')).toMatch(/^The equivalent of an orca/);
    expect(equivalenceText(70, 30, 'Emperor penguin', 'kg')).toMatch(/^The equivalent of an emperor penguin/);
  });

  it('no total or no reference weight: no comparison', () => {
    expect(equivalenceParts(0, 860, 'Bull', 'lb').parts).toEqual([]);
    expect(equivalenceParts(100, 0, 'Bull', 'lb').parts).toEqual([]);
    expect(equivalenceParts(Number.NaN, 860, 'Bull', 'lb').parts).toEqual([]);
  });
});

describe('multipleText (the reveal headline, same rule as the card)', () => {
  it('never rounds up', () => {
    expect(multipleText(9.91, 'Bull')).toBe('Almost 10 Bulls');
    expect(multipleText(1.51, 'Giraffe')).toBe('1.5 Giraffes');
    expect(multipleText(13.87, 'Bison')).toBe('13 Bison');
    expect(multipleText(3.0005, 'Elephant')).toBe('3 Elephants');
    expect(multipleText(1.05, 'Giraffe')).toBe('1 Giraffe');
    expect(multipleText(0.85, 'Horse')).toBe('80% of a Horse');
    expect(multipleText(0.05, 'Horse')).toBe('Less than 10% of a Horse');
    expect(multipleText(2.9994, 'T. rex')).toBe('Almost 3 T. rexes');
  });
});

describe('the Bull’s reference weight', () => {
  it('is about 1,900 lb, kept in code (not in the catalogue, so the ladder never picks the Bull)', () => {
    expect(CARD_REFERENCE_WEIGHT_KG.bull! / KG_PER_LB).toBeCloseTo(1900, 6);
    expect(cardReferenceKg('bull')).toBe(CARD_REFERENCE_WEIGHT_KG.bull);
    expect(STICKERS.find((s) => s.key === 'bull')!.weightKg).toBeUndefined();
  });

  it('a ladder animal’s reference is its catalogue weight; other stickers have none', () => {
    expect(cardReferenceKg('giraffe')).toBe(1200);
    expect(cardReferenceKg('red-fox')).toBeNull();
    expect(cardReferenceKg('mouse')).toBeNull();
    expect(cardReferenceKg('nope')).toBeNull();
  });
});
