import { describe, expect, it } from 'vitest';
import { finishPrompt, startFinish, supersetSkip } from './logger-v2-finish';

describe('Finish workout with sets not ticked', () => {
  it('asks with the count, "Finish workout" and "Keep going"', () => {
    expect(finishPrompt(3)).toEqual({ title: 'Finish with 3 sets not ticked?', body: 'Unticked sets won’t be saved as done.', confirm: 'Finish workout', cancel: 'Keep going' });
    expect(finishPrompt(1)?.title).toBe('Finish with 1 set not ticked?');
  });
  it('everything ticked: no box', () => {
    expect(finishPrompt(0)).toBeNull();
  });
});

describe('Skip superset (head coach, 3 Dec 2026): also on the last superset, where it finishes the workout', () => {
  const page = { blockIndex: 2, exerciseIndex: 0, round: 1 };
  it('a page after it: on to that page’s first step, labelled with its exercise', () => {
    expect(supersetSkip({ superset: true, readOnly: false, nextPage: page, nextPageName: 'Leg Curl' })).toEqual({ to: 'step', stop: page, label: 'Skip superset, go to Leg Curl' });
  });
  it('the last superset: Skip superset finishes the workout (the same finish flow as Finish workout)', () => {
    expect(supersetSkip({ superset: true, readOnly: false, nextPage: null, nextPageName: null })).toEqual({ to: 'finish', label: 'Skip superset, finish workout' });
  });
  it('read only: no finish from Skip (the last superset keeps the count); earlier ones still move on', () => {
    expect(supersetSkip({ superset: true, readOnly: true, nextPage: null, nextPageName: null })).toBeNull();
    expect(supersetSkip({ superset: true, readOnly: true, nextPage: page, nextPageName: 'Leg Curl' })?.to).toBe('step');
  });
  it('a single exercise: no Skip superset', () => {
    expect(supersetSkip({ superset: false, readOnly: false, nextPage: page, nextPageName: 'Leg Curl' })).toBeNull();
    expect(supersetSkip({ superset: false, readOnly: false, nextPage: null, nextPageName: null })).toBeNull();
  });
});

describe('the finish flow (Finish workout, or Skip superset on the last superset) cancels a pending "Moving to … Stay" first', () => {
  it('sets not ticked: cancels the move, then asks', () => {
    const calls: string[] = [];
    startFinish(2, { cancelMove: () => calls.push('cancel'), finish: () => calls.push('finish'), ask: (p) => calls.push(`ask:${p.title}`) });
    expect(calls).toEqual(['cancel', 'ask:Finish with 2 sets not ticked?']);
  });
  it('everything ticked: cancels the move, then finishes', () => {
    const calls: string[] = [];
    startFinish(0, { cancelMove: () => calls.push('cancel'), finish: () => calls.push('finish'), ask: () => calls.push('ask') });
    expect(calls).toEqual(['cancel', 'finish']);
  });
});
