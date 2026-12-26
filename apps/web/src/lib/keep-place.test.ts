// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { PLACE_MAX_AGE_MS, grabPlace, placeShift, scrollerOf } from './keep-place';

const rowAt = (key: string, top: number, height = 100) => {
  const el = document.createElement('li');
  el.dataset.placeKey = key;
  el.getBoundingClientRect = () => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
  return el;
};
const list = (...rows: HTMLElement[]) => {
  const ul = document.createElement('ul');
  rows.forEach((r) => ul.appendChild(r));
  document.body.appendChild(ul);
  return ul;
};
afterEach(() => (document.body.innerHTML = ''));

const clear = () => (document.body.innerHTML = '');

describe('grabPlace', () => {
  it('holds the named row first, then the other rows fully on screen', () => {
    const ul = list(rowAt('a|over', 20), rowAt('b|over', 300), rowAt('far|over', 900));
    expect(grabPlace(ul, 'b|over', 800, 1000)?.rows.map((r) => r.key)).toEqual(['b|over', 'a|over']);
  });
  it('holds the first row fully on screen when no row is named, or the named one is off screen', () => {
    const ul = list(rowAt('above|over', -60), rowAt('a|over', 40), rowAt('far|over', 900));
    expect(grabPlace(ul, null, 800, 0)?.rows[0]?.key).toBe('a|over');
    expect(grabPlace(ul, 'far|over', 800, 0)?.rows[0]?.key).toBe('a|over');
  });
  it('holds nothing when no row is on screen', () => {
    expect(grabPlace(list(rowAt('far|over', 900)), null, 800, 0)).toBeNull();
  });
});

describe('placeShift', () => {
  it('reports how far the held row moved (down is positive)', () => {
    const place = grabPlace(list(rowAt('a|over', 100)), 'a|over', 800, 0)!;
    clear();
    expect(placeShift(list(rowAt('a|over', 246)), place, 100)?.shift).toBe(146);
    clear();
    expect(placeShift(list(rowAt('a|over', 100)), place, 100)?.shift).toBe(0);
  });
  it('follows the same muscle to its new section', () => {
    const place = grabPlace(list(rowAt('a|over', 100)), 'a|over', 800, 0)!;
    clear();
    expect(placeShift(list(rowAt('a|under', 900)), place, 100)?.shift).toBe(800);
  });
  it('a muscle with a row in both sections: holds the row on screen, never the other one', () => {
    const before = () => [rowAt('calves|over', -450), rowAt('calves|under', 300), rowAt('b|under', 420)];
    const place = grabPlace(list(...before()), 'calves|under', 800, 0)!;
    clear();
    expect(placeShift(list(...before()), place, 100)?.shift).toBe(0);
    clear();
    // calves|under is taken away: hold the next row on screen instead of jumping to calves|over.
    expect(placeShift(list(rowAt('calves|over', -450), rowAt('b|under', 300)), place, 100)?.shift).toBe(-120);
  });
  it('gives nothing when every held row is gone or the place is stale', () => {
    const place = grabPlace(list(rowAt('a|over', 100)), 'a|over', 800, 0)!;
    clear();
    expect(placeShift(list(rowAt('b|over', 100)), place, 10)).toBeNull();
    clear();
    expect(placeShift(list(rowAt('a|over', 100)), place, PLACE_MAX_AGE_MS + 1)).toBeNull();
  });
});

describe('scrollerOf', () => {
  it('finds the nearest scrolling ancestor, else the page scroller', () => {
    const box = document.createElement('div');
    box.style.overflowY = 'auto';
    Object.defineProperty(box, 'scrollHeight', { value: 900 });
    Object.defineProperty(box, 'clientHeight', { value: 500 });
    const inner = document.createElement('p');
    box.appendChild(inner);
    document.body.appendChild(box);
    expect(scrollerOf(inner)).toBe(box);
    const lone = document.createElement('p');
    document.body.appendChild(lone);
    expect(scrollerOf(lone)).toBe(document.documentElement);
  });
});
