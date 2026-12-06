import { describe, expect, it } from 'vitest';
import { STICKERS, cardText, earnedSentence, type LegendRequirement } from '../../src';

const def = (key: string) => STICKERS.find((s) => s.key === key)!;

describe('earnedSentence: what earned a sticker that is not about weight', () => {
  it('one sentence per requirement kind, third person', () => {
    expect(earnedSentence(def('dragon'), 'Luis')).toBe('Luis reached 100 workouts');
    expect(earnedSentence(def('quokka'), 'Luis')).toBe('Luis trained 4 weeks in a row');
    expect(earnedSentence(def('minotaur'), 'Luis')).toBe('Luis set 10 personal bests');
    expect(earnedSentence(def('narwhal'), 'Luis', 'kg')).toBe('Luis lifted over 1,000,000 kg in total');
    expect(earnedSentence(def('narwhal'), 'Luis', 'lb')).toBe('Luis lifted over 2,204,622 lb in total');
    expect(earnedSentence(def('phoenix'), 'Luis')).toBe('Luis came back after 14 days off');
    expect(earnedSentence(def('yeti'), 'Luis')).toBe('Luis did 12 workouts in one winter');
    expect(earnedSentence(def('baku'), 'Luis')).toBe('Luis did 10 workouts before 7 am');
    expect(earnedSentence(def('jackalope'), 'Luis')).toBe('Luis did 10 workouts from 9 pm');
    expect(earnedSentence(def('chimera'), 'Luis')).toBe('Luis set 3 personal bests in one workout');
    expect(earnedSentence(def('mermaid'), 'Luis')).toBe('Luis found it by luck');
  });
  it('your own preview says "You"', () => {
    expect(earnedSentence(def('chimera'), 'You')).toBe('You set 3 personal bests in one workout');
  });
  it('the other sticker kinds', () => {
    expect(earnedSentence(def('bull'), 'Luis')).toBe('Luis set a first personal best');
    expect(earnedSentence(def('ram'), 'Luis')).toBe('Luis set 20 personal bests');
    expect(earnedSentence(def('red-fox'), 'Luis')).toBe('Luis reached 5 workouts');
    expect(earnedSentence(def('waterfall'), 'Luis')).toBe('Luis finished a first drop set');
    expect(earnedSentence(def('otter-pair'), 'Luis')).toBe('Luis finished a first superset');
    expect(earnedSentence(def('oxpecker-and-rhino'), 'Luis')).toBe('Luis logged a first workout with a coach');
    expect(earnedSentence(def('sova'), 'Luis')).toBe('Luis started a first workout from 9 pm');
    expect(earnedSentence(def('diwali-diya'), 'Luis')).toBe('Luis trained around Diwali');
    expect(earnedSentence(def('pink-river-dolphin'), 'Luis')).toBe('Luis found a surprise visitor after a workout');
    expect(earnedSentence(def('great-pyramid'), 'Luis')).toBe('Luis trained 12 weeks in a row, week 12 of the journey');
    expect(earnedSentence(def('hummingbird'), 'Luis')).toBe('Luis finished a set in a workout');
    expect(earnedSentence(def('mouse'), 'Luis')).toBe('Luis finished 3 or more sets in a workout');
  });
  it('a weight animal has none (its card says what was lifted)', () => {
    expect(earnedSentence(def('giraffe'), 'Luis')).toBeNull();
  });
  it('every sticker that is not a weight animal has a sentence, and every requirement kind is covered', () => {
    const kinds = new Set<LegendRequirement['kind']>();
    for (const s of STICKERS) {
      const heavy = s.kind === 'ladder' && s.tier !== 'light';
      expect(earnedSentence(s, 'Pat') === null, s.key).toBe(heavy);
      if (s.requirement) kinds.add(s.requirement.kind);
    }
    expect([...kinds].sort()).toEqual(['comeback', 'early', 'late', 'luck', 'prs', 'prsInOneWorkout', 'streak', 'volume', 'winter', 'workouts']);
  });
  it('the older card and the coach site say it too', () => {
    const t = cardText({ kind: 'sticker', stickerKey: 'chimera', shiny: false, count: 1 } as never, 'lb', 'Luis Ortega');
    expect(t.lines).toContain('Luis set 3 personal bests in one workout');
  });
});
