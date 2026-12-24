import { describe, expect, it } from 'vitest';
import { INITIAL_INTERVIEW, findQuestion, toggleChoice, type FormQuestion } from '@caltracker/shared';
import {
  aboutLine,
  barFill,
  doneLine,
  formTile,
  headerSub,
  mergeAnswers,
  nextLabel,
  numberAnswer,
  openingStep,
  progressAfter,
  questionLayout,
  ratingEnds,
  sendLabel,
  sentNotice,
  sliderDisplay,
  sliderEnds,
  sliderValue,
  tileFromLine,
  type FormRow,
} from './forms-logic';

const doc = INITIAL_INTERVIEW;
const q = (id: string) => findQuestion(doc, id)!;
const row = (over: Partial<FormRow>): FormRow => ({
  id: 'f1',
  name: 'Initial client interview',
  snapshot: doc,
  note: '',
  status: 'sent',
  progress: 0,
  filledBy: 'client',
  createdAt: '2026-11-21T10:00:00Z',
  ...over,
});

describe('Today tile (QN6)', () => {
  it('says New form before she starts, then the sections done', () => {
    expect(tileFromLine('Luca', false)).toBe('New form from Luca');
    expect(tileFromLine('Luca', true)).toBe('Form from Luca');
    expect(tileFromLine(null, false)).toBe('New form from your coach');
    expect(aboutLine(doc)).toBe('About 10 min · 4 sections');
    expect(doneLine(2, 4)).toBe('2 of 4 sections done');
  });

  it('shows the oldest open form the client fills in', () => {
    const tile = formTile(
      [
        row({ id: 'new', createdAt: '2026-11-21T12:00:00Z' }),
        row({ id: 'old', createdAt: '2026-11-20T12:00:00Z', status: 'in_progress', progress: 2 }),
        row({ id: 'coach', filledBy: 'coach', status: 'submitted', createdAt: '2026-11-01T00:00:00Z' }),
      ],
      () => null,
    );
    expect(tile).toMatchObject({ id: 'old', started: true, progress: 2 });
  });

  it('goes away once sent, on the server or from the phone', () => {
    expect(formTile([row({ status: 'submitted' })], () => null)).toBeNull();
    expect(formTile([row({})], () => ({ answered: true, progress: 4, submitted: true }))).toBeNull();
  });

  it('counts the phone’s own taps and progress before the server has them', () => {
    expect(formTile([row({})], () => ({ answered: true, progress: 0, submitted: false }))).toMatchObject({ started: true, progress: 0 });
    expect(formTile([row({ status: 'in_progress', progress: 1 })], () => ({ answered: true, progress: 2, submitted: false }))?.progress).toBe(2);
  });

  it('skips a form whose snapshot the phone can’t read, never crashing', () => {
    expect(formTile([row({ snapshot: { v: 2 } })], () => null)).toBeNull();
    const unknownType = { v: 1, sections: [{ id: 's', title: 'S', questions: [{ id: 'x', title: 'X', type: 'video', required: false }] }] };
    expect(formTile([row({ snapshot: unknownType })], () => null)).toBeNull();
  });
});

describe('where the form opens', () => {
  it('opens the start screen before any answer, else where she left off, else the review', () => {
    expect(openingStep(doc, false, 0)).toEqual({ kind: 'intro' });
    expect(openingStep(doc, true, 0)).toEqual({ kind: 'section', index: 0 });
    expect(openingStep(doc, true, 2)).toEqual({ kind: 'section', index: 2 });
    expect(openingStep(doc, true, 4)).toEqual({ kind: 'review' });
  });

  it('never lowers progress when an early section is edited', () => {
    expect(progressAfter(0, 0)).toBe(1);
    expect(progressAfter(3, 0)).toBe(3);
  });

  it('names the next section, then Review', () => {
    expect(nextLabel(doc, 0)).toBe('Next: Exercise');
    expect(nextLabel(doc, 3)).toBe('Review');
    expect(headerSub(doc, { kind: 'section', index: 0 })).toBe('Section 1 of 4');
    expect(headerSub(doc, { kind: 'intro' })).toBe('4 sections');
    expect(headerSub(doc, { kind: 'review' })).toBe('Ready to send');
    expect(sendLabel('Luca')).toBe('Send to Luca');
  });

  it('fills the bar: done sections full, the current one by its answers', () => {
    const fill = barFill(doc, { kind: 'section', index: 1 }, { gym_experience: { choices: ['new_to_it'] } });
    expect(fill[0]).toBe(1);
    expect(fill[1]).toBeCloseTo(1 / 6);
    expect(fill.slice(2)).toEqual([0, 0]);
    expect(barFill(doc, { kind: 'review' }, {})).toEqual([1, 1, 1, 1]);
  });
});

describe('answers', () => {
  it('puts the phone’s answers on top of the server’s and skips bad rows', () => {
    const merged = mergeAnswers(
      [
        { questionId: 'a', value: { n: 1 } },
        { questionId: 'b', value: { n: 'x' } },
        { questionId: 'c', value: { yes: true } },
      ],
      { a: { n: 5 } },
    );
    expect(merged).toEqual({ a: { n: 5 }, c: { yes: true } });
  });

  it('loads an old one-choice "Main goal" answer into the pick-several question, and adds a second goal', () => {
    const goal = q('main_goal');
    expect(goal.type).toBe('multi');
    expect(questionLayout(goal)).toBe('chips');
    const merged = mergeAnswers([{ questionId: 'main_goal', value: { choices: ['sport'] } }], {});
    expect(merged.main_goal).toEqual({ choices: ['sport'] });
    expect(toggleChoice(goal, merged.main_goal, 'feel_better')).toEqual({ choices: ['sport', 'feel_better'] });
  });

  it('reads a typed number, clears on empty, refuses words', () => {
    expect(numberAnswer('72,5')).toEqual({ n: 72.5 });
    expect(numberAnswer(' ')).toEqual({});
    expect(numberAnswer('abc')).toBeNull();
  });

  it('reads the iPad keyboard comma and refuses what Number() alone would take (PR #211)', () => {
    expect(numberAnswer('1,500')).toEqual({ n: 1500 });
    expect(numberAnswer('1,234,5')).toBeNull();
    expect(numberAnswer('1e3')).toBeNull();
    expect(numberAnswer('0x10')).toBeNull();
    expect(numberAnswer('-5')).toBeNull();
    expect(numberAnswer('-5', true)).toEqual({ n: -5 });
    expect(numberAnswer('Infinity')).toBeNull();
  });
});

describe('question layout (QN7)', () => {
  it('draws each type as on the board', () => {
    expect(questionLayout(q('main_goal'))).toBe('chips');
    expect(questionLayout(q('days'))).toBe('squares');
    expect(questionLayout(q('importance'))).toBe('rating');
    expect(questionLayout(q('sleep'))).toBe('slider');
    expect(questionLayout(q('medical'))).toBe('yesno');
    expect(questionLayout(q('why'))).toBe('text');
    expect(questionLayout({ ...q('why'), type: 'number' })).toBe('number');
  });

  it('labels the 0–10 ends with the coach’s words', () => {
    expect(ratingEnds(q('importance'))).toEqual(['0 · Not at all', '10 · Very']);
    const bare: FormQuestion = { id: 'r', title: 'R', type: 'rating', required: false };
    expect(ratingEnds(bare)).toEqual(['0', '10']);
  });

  it('shows the slider as “6.5 hours” between 4 h and 12 h, on its steps', () => {
    const sleep = q('sleep');
    expect(sliderDisplay(sleep, 6.5)).toEqual({ value: '6.5', unit: 'hours' });
    expect(sliderDisplay(sleep, 1)).toEqual({ value: '1', unit: 'hour' });
    expect(sliderEnds(sleep)).toEqual(['4 h', '12 h']);
    expect(sliderValue(sleep, 0.31)).toBe(6.5);
    expect(sliderValue(sleep, -1)).toBe(4);
    expect(sliderValue(sleep, 2)).toBe(12);
  });
});

describe('sentNotice', () => {
  it('names the coach, and says when it will go with no signal', () => {
    expect(sentNotice('Luca', false)).toBe('Sent to Luca');
    expect(sentNotice(null, false)).toBe('Sent to your coach');
    expect(sentNotice('Luca', true)).toBe("Will send to Luca when you're back online");
  });
});
