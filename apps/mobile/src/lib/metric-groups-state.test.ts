import { describe, expect, it } from 'vitest';
import { groupHeaderLabel, metricGroupsKey, parseCollapsed, toggleCollapsed } from './metric-groups-state';

describe('metric groups state', () => {
  it('is per user', () => {
    expect(metricGroupsKey('u1')).not.toBe(metricGroupsKey('u2'));
  });
  it('reads a saved list and ignores corrupt data', () => {
    expect(parseCollapsed('["body","fitness"]')).toEqual(['body', 'fitness']);
    expect(parseCollapsed(null)).toEqual([]);
    expect(parseCollapsed('{oops')).toEqual([]);
    expect(parseCollapsed('{"a":1}')).toEqual([]);
    expect(parseCollapsed('["body",3,"nope"]')).toEqual(['body']);
  });
  it('toggles a group', () => {
    expect(toggleCollapsed([], 'body')).toEqual(['body']);
    expect(toggleCollapsed(['body', 'fitness'], 'body')).toEqual(['fitness']);
  });
  it('words the header label for screen readers', () => {
    expect(groupHeaderLabel('BODY', 4, true)).toBe('BODY, 4 metrics, expanded');
    expect(groupHeaderLabel('FITNESS', 1, false)).toBe('FITNESS, 1 metric, collapsed');
  });
});
