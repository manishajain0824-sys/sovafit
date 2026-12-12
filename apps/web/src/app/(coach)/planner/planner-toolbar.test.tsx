import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OptionsMenu, nextToAsk, saveAllMessage } from './planner-toolbar';

describe('nextToAsk (Save Changes in a program week)', () => {
  it('asks the first changed workout and keeps the rest queued, in order', () => {
    expect(nextToAsk(['a', 'b', 'c'], ['a', 'b', 'c'])).toEqual({ ask: 'a', rest: ['b', 'c'] });
  });
  it('skips workouts saved or discarded meanwhile', () => {
    expect(nextToAsk(['a', 'b', 'c'], ['c'])).toEqual({ ask: 'c', rest: [] });
  });
  it('asks nothing when none is left', () => {
    expect(nextToAsk(['a'], [])).toEqual({ ask: null, rest: [] });
    expect(nextToAsk([], ['a'])).toEqual({ ask: null, rest: [] });
  });
});

describe('OptionsMenu', () => {
  it('is a closed menu button until opened', () => {
    const html = renderToStaticMarkup(<OptionsMenu options={[{ key: 'x', label: 'Mark repeats', on: true, toggle: () => {} }]} />);
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('menuitemcheckbox');
  });
});

describe('saveAllMessage', () => {
  it('says all saved, or how many failed', () => {
    expect(saveAllMessage(3, 3)).toBe('Saved 3 workouts in the Library.');
    expect(saveAllMessage(1, 2)).toBe('Saved 1 of 2, 1 failed. The rest are still unsaved.');
    expect(saveAllMessage(0, 2)).toContain('Saved 0 of 2, 2 failed');
  });
});
