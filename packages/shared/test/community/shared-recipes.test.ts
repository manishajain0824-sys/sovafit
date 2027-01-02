import { describe, expect, it } from 'vitest';
import { SHARED_RECIPES_TAB, communityRecipeTag, filterFeed } from '../../src';

describe('the Shared tab', () => {
  it('is called Shared', () => {
    expect(SHARED_RECIPES_TAB).toBe('Shared');
  });

  it('tags my own share "You" and everyone else by name', () => {
    expect(communityRecipeTag({ authorId: 'me', me: 'me', name: 'Jo Lee' })).toEqual({ kind: 'you', label: 'You' });
    expect(communityRecipeTag({ authorId: 'a', me: 'me', name: 'Alex P.' })).toEqual({ kind: 'member', label: 'Alex P.' });
    expect(communityRecipeTag({ authorId: 'a', me: 'me', name: '  ' })).toEqual({ kind: 'member', label: 'Former member' });
  });
});

describe('the Recipes feed filter', () => {
  const posts = [
    { id: '1', authorId: 'a', card: { kind: 'recipe' } },
    { id: '2', authorId: 'b', card: { kind: 'workout' } },
    { id: '3', authorId: 'b', card: null },
  ];
  it('keeps recipe posts only', () => {
    expect(filterFeed(posts, 'recipes', new Set()).map((p) => p.id)).toEqual(['1']);
  });
});
