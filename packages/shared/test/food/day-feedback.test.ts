import { describe, expect, it } from 'vitest';
import {
  BANNED_WORDS,
  WORDING_B,
  allFeedbackTexts,
  classifyDay,
  findBannedWord,
  onTrackWindow,
  selectFeedback,
  type FeedbackDay,
} from '../../src/food/day-feedback';

const on = { positiveOn: true, hintsOn: true };
const day = (eaten: number | null, target = 2000): FeedbackDay => ({ eaten, target });

describe('classifyDay', () => {
  it('on track within 100 kcal or 5%, whichever is larger', () => {
    expect(onTrackWindow(1500)).toBe(100);
    expect(onTrackWindow(3000)).toBe(150);
    expect(classifyDay(2100, 2000, 'lose').status).toBe('on_track');
    expect(classifyDay(1900, 2000, 'lose').status).toBe('on_track');
    expect(classifyDay(2101, 2000, 'lose').status).toBe('higher');
    expect(classifyDay(3150, 3000, 'lose').status).toBe('on_track');
    expect(classifyDay(3151, 3000, 'lose').status).toBe('higher');
    expect(classifyDay(1899, 2000, 'lose').status).toBe('lower');
  });
  it('not logged is never 0, and a missing target is its own state', () => {
    expect(classifyDay(null, 2000, 'lose')).toEqual({ status: 'not_logged', diff: null, flagged: false });
    expect(classifyDay(1500, null, 'lose').status).toBe('no_target');
  });
  it('goal-aware flag: lose/maintain flags higher, gain flags lower', () => {
    expect(classifyDay(2500, 2000, 'lose').flagged).toBe(true);
    expect(classifyDay(2500, 2000, 'maintain').flagged).toBe(true);
    expect(classifyDay(1500, 2000, 'lose').flagged).toBe(false);
    expect(classifyDay(2500, 2000, 'gain').flagged).toBe(false);
    expect(classifyDay(1500, 2000, 'gain').flagged).toBe(true);
    expect(classifyDay(2050, 2000, 'gain').flagged).toBe(false);
  });
});

describe('selectFeedback', () => {
  it('praises an on-target day, even with hints off, but not when positive messages are off', () => {
    expect(selectFeedback('day', [day(2050)], 'lose', { positiveOn: true, hintsOn: false })?.title).toBe('Nailed it today');
    expect(selectFeedback('day', [day(2050)], 'lose', { positiveOn: false, hintsOn: true })).toBeNull();
  });
  it('never praises or hints a day that was not logged', () => {
    expect(selectFeedback('day', [day(null)], 'lose', on)).toBeNull();
    expect(selectFeedback('week', [day(null), day(null), day(null)], 'gain', on)).toBeNull();
  });
  it('a single off day gets no card (one day does not change the week)', () => {
    expect(selectFeedback('day', [day(2600)], 'lose', on)).toBeNull();
  });
  it('week praise has no cap: shows every time it is on target', () => {
    const week = [day(2000), day(1950), day(2100), day(null)];
    for (let i = 0; i < 3; i++) expect(selectFeedback('week', week, 'maintain', on)?.key).toBe('praise_week');
  });
  it('lose / maintain: over is an optional hint, under is reassurance', () => {
    const over = selectFeedback('week', [day(2100 + 80), day(2300), day(2200)], 'lose', on);
    expect(over).toMatchObject({ key: 'over_lose', kind: 'hint', title: 'Right on track' });
    expect(over?.body).toContain('680 kcal over across 3 days is small');
    const under = selectFeedback('week', [day(1800), day(1700), day(1900)], 'lose', on);
    expect(under).toMatchObject({ key: 'under_lose', kind: 'reassure' });
    expect(under?.body).toBe('You are 600 kcal under plan on the days you logged. Nothing to change.');
  });
  it('gain: over is good news with no action, under is the flag', () => {
    expect(selectFeedback('week', [day(2400), day(2300), day(2500)], 'gain', on)).toMatchObject({ key: 'over_gain', kind: 'reassure', title: 'Ahead of plan, great' });
    const under = selectFeedback('week', [day(1800), day(1700), day(1900)], 'gain', on);
    expect(under).toMatchObject({ key: 'under_gain', kind: 'hint', title: 'You have some calories left.' });
    expect(under?.body).toBe('That is 600 kcal from earlier days. Eat your planned meals, and add a snack if you want one.');
  });
  it('suggestions need hints on and 3 logged days; reassurance needs positive on', () => {
    const two = [day(2400), day(2500), day(null)];
    expect(selectFeedback('week', two, 'lose', on)).toBeNull();
    const three = [day(2400), day(2500), day(2600)];
    expect(selectFeedback('week', three, 'lose', { positiveOn: true, hintsOn: false })).toBeNull();
    expect(selectFeedback('week', [day(1500), day(1500), day(1500)], 'lose', { positiveOn: false, hintsOn: true })).toBeNull();
  });
  it('only logged days count toward the gap', () => {
    const r = selectFeedback('week', [day(2300), day(null), day(2300), day(2300)], 'lose', on);
    expect(r?.body).toContain('900 kcal over across 3 days');
  });
});

describe('banned words', () => {
  it('no client-facing wording contains one', () => {
    for (const t of allFeedbackTexts()) expect(findBannedWord(t), t).toBeNull();
  });
  it('the check catches each banned word and its common forms, in any case', () => {
    for (const w of BANNED_WORDS) expect(findBannedWord(`Please ${w.toUpperCase()} today.`), w).not.toBeNull();
    expect(findBannedWord('Try to skip a snack tomorrow to balance things out.')).toBe('skip');
    expect(findBannedWord('You should make up for it')).toBe('make up for');
  });
  it('does not flag words that merely contain one', () => {
    expect(findBannedWord('Breakfast was a learner, steady, dietitian approved')).toBeNull();
  });
  it('wording keys are complete', () => {
    expect(Object.keys(WORDING_B).sort()).toEqual(['over_gain', 'over_lose', 'praise_day', 'praise_week', 'under_gain', 'under_lose']);
  });
});
