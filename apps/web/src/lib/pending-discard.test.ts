import { afterEach, describe, expect, it, vi } from 'vitest';
import { commitDiscard, discardLater, pendingDiscard, subscribeDiscard, undoDiscard } from './pending-discard';

afterEach(() => {
  undoDiscard();
});

describe('pending discard (Form discarded · Undo)', () => {
  it('waits: nothing is deleted until the toast is done', async () => {
    const commit = vi.fn(() => Promise.resolve({ ok: true as const }));
    discardLater({ id: 'f1', href: '/forms/filled/f1', commit });
    expect(pendingDiscard()?.id).toBe('f1');
    expect(commit).not.toHaveBeenCalled();
    await commitDiscard();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(pendingDiscard()).toBeNull();
  });

  it('Undo keeps the form: the delete never runs', async () => {
    const commit = vi.fn(() => Promise.resolve({ ok: true as const }));
    discardLater({ id: 'f1', href: '/forms/filled/f1', commit });
    expect(undoDiscard()?.href).toBe('/forms/filled/f1');
    await commitDiscard();
    expect(commit).not.toHaveBeenCalled();
    expect(undoDiscard()).toBeNull();
  });

  it('a second discard first finishes the one before', () => {
    const first = vi.fn(() => Promise.resolve({ ok: true as const }));
    const second = vi.fn(() => Promise.resolve({ ok: true as const }));
    discardLater({ id: 'f1', href: '/a', commit: first });
    discardLater({ id: 'f2', href: '/b', commit: second });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(pendingDiscard()?.id).toBe('f2');
  });

  it('only the waiting form can be undone by id, and commits run once', async () => {
    const commit = vi.fn(() => Promise.resolve({ ok: true as const }));
    discardLater({ id: 'f1', href: '/a', commit });
    expect(undoDiscard('other')).toBeNull();
    expect(pendingDiscard()?.id).toBe('f1');
    await Promise.all([commitDiscard(), commitDiscard()]);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('tells listeners when it changes', () => {
    const listener = vi.fn();
    const stop = subscribeDiscard(listener);
    discardLater({ id: 'f1', href: '/a', commit: () => Promise.resolve({ ok: true as const }) });
    undoDiscard();
    stop();
    discardLater({ id: 'f2', href: '/a', commit: () => Promise.resolve({ ok: true as const }) });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('returns the commit result (a failure can be shown)', async () => {
    discardLater({ id: 'f1', href: '/a', commit: () => Promise.resolve({ ok: false as const, code: 'form_discard_failed' as const }) });
    await expect(commitDiscard()).resolves.toEqual({ ok: false, code: 'form_discard_failed' });
    await expect(commitDiscard()).resolves.toBeNull();
  });
});
