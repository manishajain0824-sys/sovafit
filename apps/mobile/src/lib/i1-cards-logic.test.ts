import { describe, expect, it } from 'vitest';
import { INSIGHT_BANNED_WORDS, findInsightBannedWord, textProblems, type IsoDate } from '@caltracker/shared';
import { hideForToday, i1HiddenKey, parseHidden, proteinCardVisible, trainingCardText, trainingCardVisible, type I1Switches } from './i1-cards-logic';
import { I1_TEXT, PROTEIN_IDEAS, proteinIdeaAmount } from './i1-cards-text';

const TODAY = '2026-12-17' as IsoDate;
const TOMORROW = '2026-12-18' as IsoDate;
const ON: I1Switches = { proteinIdeas: true, trainingDay: true };
const OFF: I1Switches = { proteinIdeas: false, trainingDay: false };

describe('visibility', () => {
  it('protein card shows only with its automation on and not put away today', () => {
    expect(proteinCardVisible({ switches: ON, hidden: [] })).toBe(true);
    expect(proteinCardVisible({ switches: OFF, hidden: [] })).toBe(false);
    expect(proteinCardVisible({ switches: { proteinIdeas: false, trainingDay: true }, hidden: [] })).toBe(false);
    expect(proteinCardVisible({ switches: ON, hidden: ['protein_ideas'] })).toBe(false);
    expect(proteinCardVisible({ switches: ON, hidden: ['training_day'] })).toBe(true);
  });
  it('training card needs the automation, a Training day with a target, and not put away', () => {
    const base = { switches: ON, hidden: [], dayKind: 'training', kcal: 2450 } as const;
    expect(trainingCardVisible(base)).toBe(true);
    expect(trainingCardVisible({ ...base, switches: OFF })).toBe(false);
    expect(trainingCardVisible({ ...base, switches: { proteinIdeas: true, trainingDay: false } })).toBe(false);
    for (const k of ['rest', 'standard', 'higher', 'lower', null]) expect(trainingCardVisible({ ...base, dayKind: k })).toBe(false);
    expect(trainingCardVisible({ ...base, kcal: null })).toBe(false);
    expect(trainingCardVisible({ ...base, kcal: 0 })).toBe(false);
    expect(trainingCardVisible({ ...base, hidden: ['training_day'] })).toBe(false);
  });
});

describe('Not today: per-day dismissal', () => {
  it('hides for the day saved and is back the next day', () => {
    const saved = JSON.stringify(hideForToday([], 'protein_ideas', TODAY));
    expect(parseHidden(saved, TODAY)).toEqual(['protein_ideas']);
    expect(parseHidden(saved, TOMORROW)).toEqual([]);
  });
  it('keeps the other card hidden today and drops older days', () => {
    const first = hideForToday([], 'training_day', TODAY);
    const both = hideForToday(first.cards, 'protein_ideas', TODAY);
    expect(both).toEqual({ day: TODAY, cards: ['protein_ideas', 'training_day'] });
    const next = hideForToday(parseHidden(JSON.stringify(both), TOMORROW), 'protein_ideas', TOMORROW);
    expect(next).toEqual({ day: TOMORROW, cards: ['protein_ideas'] });
  });
  it('reads nothing from empty, broken or odd saved data', () => {
    for (const raw of [null, '', 'nope', '[]', '{"day":"2026-12-17"}', '{"day":"2026-12-17","cards":"x"}']) expect(parseHidden(raw, TODAY)).toEqual([]);
    expect(parseHidden('{"day":"2026-12-17","cards":["x","training_day"]}', TODAY)).toEqual(['training_day']);
  });
  it('saves per user under the app prefix', () => expect(i1HiddenKey('u1')).toBe('caltracker.i1CardsHidden.u1'));
});

describe('wording', () => {
  it('matches the agreed strings (i1-wording.md)', () => {
    const t = trainingCardText(2450, 'Upper A');
    expect(t).toEqual({
      label: 'Training day',
      body: 'Your target today is 2,450 kcal',
      note: 'Upper A is on the plan today. Plenty of fuel for it.',
      primary: "See today's targets",
      dismiss: 'Got it',
    });
    expect(I1_TEXT.proteinLabel).toBe('Protein ideas for today');
    expect(I1_TEXT.proteinTitle).toBe('Easy ways to add some protein');
    expect([I1_TEXT.proteinAdd, I1_TEXT.proteinDismiss]).toEqual(['Add to a meal', 'Not today']);
    expect(PROTEIN_IDEAS.map((i) => `${i.name}, ${proteinIdeaAmount(i.grams)}`)).toEqual([
      'Greek yoghurt with berries, about 17 g',
      'Eggs on wholegrain toast, about 14 g',
      'Lentil soup with a side of cottage cheese, about 24 g',
    ]);
  });
  it('names the planned workout, or says plainly that training is planned when there is no usable name', () => {
    expect(trainingCardText(2450, null).note).toBe(I1_TEXT.trainingNoteNoName);
    expect(trainingCardText(2450, '  ').note).toBe(I1_TEXT.trainingNoteNoName);
    // the coach's own workout name that would break the client rules is not shown
    expect(trainingCardText(2450, 'Bodyweight and missed makeup').note).toBe(I1_TEXT.trainingNoteNoName);
  });
  it('rounds the target and groups thousands', () => {
    expect(trainingCardText(2449.6, null).body).toBe('Your target today is 2,450 kcal');
    expect(trainingCardText(980, null).body).toBe('Your target today is 980 kcal');
  });
  it('every card string passes the client rules and has no banned, fasting or skipping word', () => {
    const all = [
      ...Object.values(I1_TEXT),
      ...PROTEIN_IDEAS.flatMap((i) => [i.name, proteinIdeaAmount(i.grams)]),
      trainingCardText(2450, 'Upper A').note,
    ];
    for (const s of all) {
      expect(findInsightBannedWord(s)).toBeNull();
      expect(textProblems({ audience: 'client', title: s, body: s })).toEqual([]);
      expect(s).not.toMatch(/\b(fast(ing|ed)?|skip(s|ped|ping)?|cut|burn|diet|guilt|cheat|behind|shortfall|short of|under target|below target|lose|loss)\b/i);
    }
    expect(INSIGHT_BANNED_WORDS.length).toBeGreaterThan(0);
  });
  it('never shows the client their own protein number, target or a shortfall', () => {
    const proteinCard = [I1_TEXT.proteinLabel, I1_TEXT.proteinTitle, I1_TEXT.proteinAdd, I1_TEXT.proteinDismiss, ...PROTEIN_IDEAS.map((i) => i.name)];
    for (const s of proteinCard) expect(s).not.toMatch(/(target|goal|left|remaining|short|under|below|need)/i);
  });
});
