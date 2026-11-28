import { describe, expect, it } from 'vitest';
import { addPin, movePin, movePinTo, pinnedFirst, removePin } from '../../src/forms/pins';

const forms = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

describe('pinnedFirst', () => {
  it('puts pinned forms first in pin order and keeps the rest in their order', () => {
    const { pinned, others } = pinnedFirst(forms, ['c', 'a']);
    expect(pinned.map((f) => f.id)).toEqual(['c', 'a']);
    expect(others.map((f) => f.id)).toEqual(['b', 'd']);
  });
  it('drops pins of forms that are gone (deleted, other workspace)', () => {
    const { pinned, others } = pinnedFirst(forms, ['x', 'b', 'y']);
    expect(pinned.map((f) => f.id)).toEqual(['b']);
    expect(others).toHaveLength(3);
  });
  it('lists a form once even if its pin appears twice', () => {
    expect(pinnedFirst(forms, ['a', 'a']).pinned.map((f) => f.id)).toEqual(['a']);
  });
  it('nothing pinned: every form is in others', () => {
    expect(pinnedFirst(forms, [])).toEqual({ pinned: [], others: forms });
  });
});

describe('addPin / removePin', () => {
  it('adds at the end, never twice', () => {
    expect(addPin(['a'], 'b')).toEqual(['a', 'b']);
    expect(addPin(['a', 'b'], 'a')).toEqual(['a', 'b']);
  });
  it('removes, and ignores an id that is not pinned', () => {
    expect(removePin(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(removePin(['a'], 'z')).toEqual(['a']);
  });
});

describe('movePin', () => {
  it('moves up and down by one', () => {
    expect(movePin(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(movePin(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
  });
  it('does nothing at the ends or for an unknown id', () => {
    expect(movePin(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(movePin(['a', 'b'], 'b', 1)).toEqual(['a', 'b']);
    expect(movePin(['a', 'b'], 'z', 1)).toEqual(['a', 'b']);
  });
  it('never changes the list it was given', () => {
    const list = ['a', 'b'];
    movePin(list, 'a', 1);
    expect(list).toEqual(['a', 'b']);
  });
});

describe('movePinTo', () => {
  it('moves to a place', () => {
    expect(movePinTo(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(movePinTo(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
  });
  it('clamps places outside the list', () => {
    expect(movePinTo(['a', 'b', 'c'], 'a', 9)).toEqual(['b', 'c', 'a']);
    expect(movePinTo(['a', 'b', 'c'], 'c', -3)).toEqual(['c', 'a', 'b']);
  });
  it('unknown id: unchanged', () => {
    expect(movePinTo(['a', 'b'], 'z', 0)).toEqual(['a', 'b']);
  });
});
