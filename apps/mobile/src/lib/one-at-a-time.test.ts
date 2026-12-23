// Docs finding: supabase-js `abortSignal` is documented as "Set the AbortSignal for the fetch request"
// (https://supabase.com/docs/reference/javascript/using-modifiers-abortsignal): it cancels the HTTP call only. Neither that
// page nor PostgREST's docs (https://docs.postgrest.org/en/stable/references/api/preferences.html) say a client abort stops
// the running Postgres statement (or releases the per-user rate-limit row lock), so we do not rely on it and add no
// AbortController: only one ref search runs at a time instead.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOneAtATime } from './one-at-a-time';

type Call = { q: string; resolve: (v: string) => void; reject: (e: unknown) => void };
function setup() {
  const calls: Call[] = [];
  const run = vi.fn((q: string) => new Promise<string>((resolve, reject) => calls.push({ q, resolve, reject })));
  return { calls, run, gate: createOneAtATime(run) };
}
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('createOneAtATime', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fast typing: one search at a time, then only the newest text (2-char prefix still searched)', async () => {
    const { calls, run, gate } = setup();
    const p1 = gate.search('da', () => true);
    void gate.search('dal', () => true);
    void gate.search('dal m', () => true);
    const p4 = gate.search('dal makhani', () => true);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    expect(calls[0].q).toBe('da');
    calls[0].resolve('r-da');
    await expect(p1).resolves.toBe('r-da');
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
    expect(calls[1].q).toBe('dal makhani');
    calls[1].resolve('r-final');
    await expect(p4).resolves.toBe('r-final');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('slow search then new text: the new text runs after it and its answer is the final one', async () => {
    const { calls, gate } = setup();
    let first = true;
    const p1 = gate.search('ka', () => first);
    first = false;
    const p2 = gate.search('kadhi', () => true);
    await flush();
    calls[0].resolve('old');
    await expect(p1).resolves.toBe('old');
    await flush();
    calls[1].resolve('new');
    await expect(p2).resolves.toBe('new');
  });

  it('a failed search does not stick: the newest text still runs, and the error is only for the failed one', async () => {
    const { calls, run, gate } = setup();
    const p1 = gate.search('ka', () => true).catch((e: unknown) => e);
    const p2 = gate.search('kadhi', () => true);
    await flush();
    calls[0].reject(new Error('timeout'));
    expect(await p1).toEqual(new Error('timeout'));
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
    calls[1].resolve('ok');
    await expect(p2).resolves.toBe('ok');
    void gate.search('rice', () => true);
    await flush();
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('box cleared or screen left: the waiting search is dropped and nothing more is called', async () => {
    const { calls, run, gate } = setup();
    let alive = true;
    void gate.search('ka', () => alive);
    const settled = gate.search('kadhi', () => alive).then(() => 'resolved', () => 'dropped');
    await flush();
    alive = false;
    calls[0].resolve('x');
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    expect(await settled).toBe('dropped');
  });

  it('does not repeat the text that just ran', async () => {
    const { calls, run, gate } = setup();
    void gate.search('dal', () => true);
    const p2 = gate.search('dal', () => true);
    await flush();
    calls[0].resolve('same');
    await expect(p2).resolves.toBe('same');
    expect(run).toHaveBeenCalledTimes(1);
  });
});
