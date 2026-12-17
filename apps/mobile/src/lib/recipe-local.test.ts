import { describe, expect, it } from 'vitest';
import { parseFavs, recipeFavsKey, recipesSeenKey } from './recipe-local';

describe('saved recipe favourites', () => {
  it('reads a list of ids and ignores anything else', () => {
    expect([...parseFavs('["a","b",3,null]')]).toEqual(['a', 'b']);
    expect(parseFavs(null).size).toBe(0);
    expect(parseFavs('not json').size).toBe(0);
    expect(parseFavs('{"a":1}').size).toBe(0);
  });
  it('keys are per account under the app prefix', () => {
    expect(recipeFavsKey('u1')).toBe('caltracker.recipeFavs.u1');
    expect(recipesSeenKey('u1')).toBe('caltracker.recipesSeen.u1');
  });
});
