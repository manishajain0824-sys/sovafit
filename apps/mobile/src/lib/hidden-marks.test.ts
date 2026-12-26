import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HiddenItem } from '@caltracker/shared';
import { createHiddenMarks, type HiddenMarksState } from './hidden-marks';

const mark = (key: string, hiddenAt = '2026-12-24T12:50:00Z'): HiddenItem => ({ kind: 'recent_food', key, hiddenAt });
function later<T>() {
  let ok!: (v: T) => void;
  let bad!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((ok = a), (bad = b)));
  return { promise, ok, bad };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A pretend server whose every call waits until it is let through. */
function setup() {
  const server = new Map<string, HiddenItem>();
  const calls: { what: string; go: () => void; fail: (e: unknown) => void }[] = [];
  const reads: ReturnType<typeof later<HiddenItem[] | null>>[] = [];
  let state: HiddenMarksState = { items: [], ready: false };
  const call = (what: string, apply: () => void) => {
    const l = later<void>();
    calls.push({ what, go: () => (apply(), l.ok()), fail: l.bad });
    return l.promise;
  };
  const marks = createHiddenMarks({
    read: () => {
      const l = later<HiddenItem[] | null>();
      reads.push(l);
      return l.promise;
    },
    hide: (i) => call(`hide ${i.key}`, () => server.set(i.key, i)),
    show: (r) => call(`show ${r.key}`, () => server.delete(r.key)),
    onChange: (s) => (state = s),
    waitMs: 50,
  });
  return { marks, server, calls, reads, state: () => state, keys: () => state.items.map((i) => i.key).sort() };
}
afterEach(() => vi.useRealTimers());

describe('loading the removed rows', () => {
  it('the lists wait until the marks are there, or the read failed', async () => {
    const a = setup();
    const p = a.marks.load();
    expect(a.state().ready).toBe(false);
    a.reads[0].ok([mark('banana')]);
    await p;
    expect(a.state()).toEqual({ items: [mark('banana')], ready: true });

    const b = setup();
    const q = b.marks.load();
    b.reads[0].ok(null);
    await q;
    expect(b.state()).toEqual({ items: [], ready: true });
  });
  it('a read that hangs does not hold the lists for ever, and still counts when it lands', async () => {
    vi.useFakeTimers();
    const a = setup();
    const p = a.marks.load();
    await vi.advanceTimersByTimeAsync(60);
    expect(a.state().ready).toBe(true);
    a.reads[0].ok([mark('banana')]);
    await p;
    expect(a.keys()).toEqual(['banana']);
  });
  it('a failed reload keeps what is known', async () => {
    const a = setup();
    const p = a.marks.load();
    a.reads[0].ok([mark('banana')]);
    await p;
    const q = a.marks.load();
    a.reads[1].ok(null);
    await q;
    expect(a.keys()).toEqual(['banana']);
  });
  it('a Remove made while it loads stays, saved or not', async () => {
    const a = setup();
    const p = a.marks.load();
    const r = a.marks.hide(mark('banana'));
    const s = a.marks.hide(mark('rice'));
    await tick();
    a.calls[0].go(); // banana is saved, rice still on its way
    await r;
    a.reads[0].ok([]); // read before either
    await p;
    expect(a.keys()).toEqual(['banana', 'rice']);
    a.calls[1].go();
    await s;
    const q = a.marks.load();
    a.reads[1].ok([...a.server.values()]);
    await q;
    expect(a.keys()).toEqual(['banana', 'rice']);
  });
  it('an Undo made while it loads stays', async () => {
    const a = setup();
    const p = a.marks.load();
    a.reads[0].ok([mark('banana')]);
    await p;
    const q = a.marks.load();
    const u = a.marks.show(mark('banana'));
    await tick();
    a.calls[0].go();
    await u;
    a.reads[1].ok([mark('banana')]);
    await q;
    expect(a.keys()).toEqual([]);
  });
});

describe('one row, quick changes', () => {
  it('Undo then a quick second Remove: the row stays removed, here and on the server', async () => {
    const a = setup();
    const one = a.marks.hide(mark('banana'));
    await tick();
    const two = a.marks.show(mark('banana'));
    const three = a.marks.hide(mark('banana', '2026-12-24T12:51:00Z'));
    await tick();
    expect(a.calls.map((c) => c.what)).toEqual(['hide banana']); // one write at a time
    a.calls[0].go();
    await tick();
    a.calls[1].go();
    expect([await one, await two, await three].map((r) => r.kind)).toEqual(['replaced', 'replaced', 'done']);
    expect(a.server.get('banana')?.hiddenAt).toBe('2026-12-24T12:51:00Z');
    expect(a.keys()).toEqual(['banana']);
  });
  it('an Undo already being written is finished before the second Remove', async () => {
    const a = setup();
    const one = a.marks.hide(mark('banana'));
    await tick();
    a.calls[0].go();
    await one;
    void a.marks.show(mark('banana'));
    await tick();
    const again = a.marks.hide(mark('banana'));
    await tick();
    expect(a.calls.map((c) => c.what)).toEqual(['hide banana', 'show banana']);
    a.calls[1].go();
    await tick();
    a.calls[2].go();
    await again;
    expect(a.server.has('banana')).toBe(true);
    expect(a.keys()).toEqual(['banana']);
  });
  it('rows do not wait for each other', async () => {
    const a = setup();
    void a.marks.hide(mark('banana'));
    void a.marks.hide(mark('rice'));
    await tick();
    expect(a.calls.map((c) => c.what)).toEqual(['hide banana', 'hide rice']);
  });
});

describe('a save that fails', () => {
  it('Remove: the row comes back and the error is told', async () => {
    const a = setup();
    const r = a.marks.hide(mark('banana'));
    await tick();
    expect(a.keys()).toEqual(['banana']);
    a.calls[0].fail(new Error('no'));
    expect(await r).toEqual({ kind: 'failed', error: new Error('no') });
    expect(a.keys()).toEqual([]);
  });
  it('Undo: the row is removed again', async () => {
    const a = setup();
    const r = a.marks.hide(mark('banana'));
    await tick();
    a.calls[0].go();
    await r;
    const u = a.marks.show(mark('banana'));
    expect(a.keys()).toEqual([]);
    await tick();
    a.calls[1].fail(new Error('no'));
    expect((await u).kind).toBe('failed');
    expect(a.keys()).toEqual(['banana']);
  });
  it('a failed first Remove does not take away a second one, and the row can be removed again later', async () => {
    const a = setup();
    const one = a.marks.hide(mark('banana'));
    await tick();
    const two = a.marks.hide(mark('banana'));
    a.calls[0].fail(new Error('no'));
    expect((await one).kind).toBe('replaced');
    expect(a.keys()).toEqual(['banana']);
    await tick();
    a.calls[1].go();
    expect((await two).kind).toBe('done');
    expect(a.server.has('banana')).toBe(true);
  });
});

describe('a row whose meal still waits to be sent', () => {
  it('is hidden at once; the mark is written after the meal, with the later time', async () => {
    const a = setup();
    const sent = later<HiddenItem>();
    const r = a.marks.hide(mark('banana'), () => sent.promise);
    await tick();
    expect(a.keys()).toEqual(['banana']);
    expect(a.calls).toEqual([]);
    sent.ok(mark('banana', '2026-12-24T12:59:00Z'));
    await tick();
    a.calls[0].go();
    await r;
    expect(a.server.get('banana')?.hiddenAt).toBe('2026-12-24T12:59:00Z');
    expect(a.state().items[0].hiddenAt).toBe('2026-12-24T12:59:00Z');
  });
  it('could not be sent: nothing is written and the row comes back', async () => {
    const a = setup();
    const r = a.marks.hide(mark('banana'), () => Promise.reject(new Error('no signal')));
    expect((await r).kind).toBe('failed');
    expect(a.calls).toEqual([]);
    expect(a.keys()).toEqual([]);
  });
});

describe('waiting for another page first', () => {
  afterEach(() => vi.useRealTimers());
  it('the 4 seconds for the read start after that wait, so a removed row does not show early', async () => {
    vi.useFakeTimers();
    let state: HiddenMarksState = { items: [], ready: false };
    const marks = createHiddenMarks({
      before: () => new Promise((r) => setTimeout(r, 3000)),
      read: () => new Promise((r) => setTimeout(() => r([mark('rice')]), 3500)),
      hide: () => Promise.resolve(),
      show: () => Promise.resolve(),
      onChange: (s) => (state = s),
    });
    void marks.load();
    await vi.advanceTimersByTimeAsync(6400);
    expect(state.ready).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(state.ready).toBe(true);
    expect(state.items.map((i) => i.key)).toEqual(['rice']);
  });
});
