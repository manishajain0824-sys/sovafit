import { describe, expect, it } from 'vitest';
import { shareRow } from './recipe-share-logic';

const at = (state: Parameters<typeof shareRow>[0]['state'], over: Partial<Parameters<typeof shareRow>[0]> = {}) =>
  shareRow({ state, offline: false, failure: null, ...over });

describe('the share row on my recipe (drawings 1, 3, 4, 26, 33, 34, 37, 38)', () => {
  it('a copy saved from someone has no share row', () => {
    expect(at('saved_copy')).toBeNull();
  });

  it.each(['not_shared', 'removed_can_share'] as const)('%s: Share to community', (state) => {
    expect(at(state)).toEqual({ kind: 'share', title: 'Share to community', sub: 'Your coach’s group can see it', why: null, error: null, updateLabel: null, stopLabel: null });
  });

  it('shared: where it is, and Stop sharing', () => {
    expect(at('shared')).toMatchObject({ kind: 'shared', title: 'Shared', sub: 'In Recipes › Shared', stopLabel: 'Stop sharing', updateLabel: null, error: null });
  });

  it('changed: the group keeps the earlier version until Update', () => {
    expect(at('changed')).toMatchObject({ kind: 'changed', title: 'Your group sees the earlier version', sub: 'Your changes show after you update.', updateLabel: 'Update shared recipe', stopLabel: 'Stop sharing' });
  });

  it('removed by the coach: words only', () => {
    expect(at('removed')).toEqual({ kind: 'removed', title: 'Your coach removed this from Shared', sub: 'It is still in Mine. You can share it again after you change it.', why: null, error: null, updateLabel: null, stopLabel: null });
  });

  it('offline says why sharing, updating and stopping are off', () => {
    expect(at('not_shared', { offline: true })?.why).toBe('No signal. Sharing needs a connection.');
    expect(at('changed', { offline: true, failure: { action: 'update', message: 'x' } })).toMatchObject({ why: 'No signal. Updating and stopping need a connection.', error: null, updateLabel: 'Update shared recipe' });
    // Not drawn for a shared recipe: it stays as it is, and a failed stop says so.
    expect(at('shared', { offline: true })?.why).toBeNull();
    expect(at('removed', { offline: true })?.why).toBeNull();
  });

  it('a failed update or stop says so, and that button reads Try again', () => {
    expect(at('changed', { failure: { action: 'update', message: 'no update' } })).toMatchObject({ error: 'no update', updateLabel: 'Try again', stopLabel: 'Stop sharing' });
    expect(at('shared', { failure: { action: 'stop', message: 'no stop' } })).toMatchObject({ error: 'no stop', stopLabel: 'Try again' });
    expect(at('changed', { failure: { action: 'stop', message: 'no stop' } })).toMatchObject({ error: 'no stop', stopLabel: 'Try again', updateLabel: 'Update shared recipe' });
    // An old update failure says nothing once the group sees the latest version.
    expect(at('shared', { failure: { action: 'update', message: 'no update' } })?.error).toBeNull();
  });
});
