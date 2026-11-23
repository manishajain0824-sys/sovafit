import { describe, expect, it } from 'vitest';
import { initials } from './avatar';

describe('initials', () => {
  it.each([
    ['Demo Client', 'DC'],
    ['sam', 'S'],
    ['  Priya   van der Rao ', 'PR'],
    ['élodie durand', 'ÉD'],
    ['', '?'],
  ])('%j -> %s', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});
