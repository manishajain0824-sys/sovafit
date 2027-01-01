import { describe, expect, it } from 'vitest';
import { createFormRoute, searchCreateRoute, numberBoxEdge } from './create-form';

describe('the one Create form: where it opens from', () => {
  it('opens with the day and time of Add food', () => {
    expect(createFormRoute({ day: '2027-01-01', minutes: '750' })).toEqual({ pathname: '/food/create', params: { day: '2027-01-01', minutes: '750' } });
  });

  it('opens from search "+ Create a food", but picking a recipe ingredient keeps Create a food', () => {
    expect(searchCreateRoute(false, { day: '2027-01-01' })).toEqual({ pathname: '/food/create', params: { day: '2027-01-01' } });
    expect(searchCreateRoute(true, { day: '2027-01-01' })).toEqual({ pathname: '/food/custom', params: { day: '2027-01-01' } });
  });
});

describe('numberBoxEdge', () => {
  it('gives only the empty boxes the warning edge after "Log and save", and drops it once typed', () => {
    expect(numberBoxEdge('protein', ['protein', 'fat'], '')).toBe('warning');
    expect(numberBoxEdge('calories', ['protein', 'fat'], '210')).toBe('normal');
    expect(numberBoxEdge('protein', ['protein'], '20')).toBe('normal');
    expect(numberBoxEdge('protein', [], '')).toBe('normal');
  });
});
