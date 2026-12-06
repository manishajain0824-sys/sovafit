import { afterEach, describe, expect, it, vi } from 'vitest';
import { didRevalidate, isServerAction, resetActionSyncForTests, setActionSync, syncedFetch, takeSynced } from './client-shell-actions';

afterEach(() => {
  resetActionSyncForTests();
  vi.useRealTimers();
});

const answer = (headers: Record<string, string> = {}, status = 200) => new Response('0:{}', { status, headers });
const action = { method: 'POST', headers: { 'Next-Action': 'abc', Accept: 'text/x-component' } };

describe('which answers wait for the re-read', () => {
  it('a server action (any header shape) that revalidated', () => {
    expect(isServerAction('/x', action)).toBe(true);
    expect(isServerAction('/x', { headers: new Headers({ 'next-action': 'a' }) })).toBe(true);
    expect(isServerAction('/x', { headers: [['Next-Action', 'a']] })).toBe(true);
    expect(isServerAction(new Request('http://h/x', { method: 'POST', headers: { 'next-action': 'a' } }))).toBe(true);
    expect(isServerAction('/x', { headers: { rsc: '1' } })).toBe(false);
    expect(isServerAction('/x')).toBe(false);
    expect(didRevalidate(answer({ 'x-action-revalidated': '1' }))).toBe(true);
    expect(didRevalidate(answer({ 'x-action-revalidated': '2' }))).toBe(true);
    expect(didRevalidate(answer({ 'x-action-revalidated': '0' }))).toBe(false);
    expect(didRevalidate(answer())).toBe(false);
  });
});

describe('syncedFetch', () => {
  it('holds a revalidating save until the shell has re-read, then the re-render is not read again', async () => {
    const order: string[] = [];
    let finish!: () => void;
    const undo = setActionSync(() => new Promise<void>((ok) => (finish = () => (order.push('re-read'), ok()))));
    const f = syncedFetch(() => Promise.resolve(answer({ 'x-action-revalidated': '1' })));
    const pending = f('/clients/x/training', action).then(() => order.push('answer'));
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual([]);
    finish();
    await pending;
    expect(order).toEqual(['re-read', 'answer']);
    expect(takeSynced()).toBe(true);
    expect(takeSynced()).toBe(false);
    undo();
  });

  it('passes straight through: no revalidation, a failed save, other requests, or no shell on screen', async () => {
    const sync = vi.fn(() => Promise.resolve());
    const undo = setActionSync(sync);
    await syncedFetch(() => Promise.resolve(answer({ 'x-action-revalidated': '0' })))('/x', action);
    await syncedFetch(() => Promise.resolve(answer({ 'x-action-revalidated': '1' }, 500)))('/x', action);
    await syncedFetch(() => Promise.resolve(answer({ 'x-action-revalidated': '1' })))('/x', { headers: { rsc: '1' } });
    expect(sync).not.toHaveBeenCalled();
    undo();
    await syncedFetch(() => Promise.resolve(answer({ 'x-action-revalidated': '1' })))('/x', action);
    expect(sync).not.toHaveBeenCalled();
    expect(takeSynced()).toBe(false);
  });

  it('never holds a save longer than the cap; a timed-out re-read leaves the re-render to read', async () => {
    vi.useFakeTimers();
    setActionSync(() => new Promise<void>(() => {}));
    const done = syncedFetch(() => Promise.resolve(answer({ 'x-action-revalidated': '1' })))('/x', action);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(done).resolves.toBeInstanceOf(Response);
    expect(takeSynced()).toBe(false);
  });

  it('matches only a re-render that comes soon after the save', async () => {
    setActionSync(() => Promise.resolve());
    await syncedFetch(() => Promise.resolve(answer({ 'x-action-revalidated': '1' })))('/x', action);
    expect(takeSynced(Date.now() + 10_000)).toBe(false);
  });
});
