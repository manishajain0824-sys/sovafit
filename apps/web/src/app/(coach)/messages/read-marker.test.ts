import { describe, expect, it } from 'vitest';
import { createReadMarker } from './read-marker';

const m = (id: string, second = 0) => ({ id, createdAt: `2026-12-28T10:00:${String(second).padStart(2, '0')}.000Z` });
/** Marks that finish when the test says so. */
function setup() {
  const open: ((ok: boolean | 'dropped') => Promise<void>)[] = [];
  const state = { visible: true, marks: 0 };
  const seen = createReadMarker({
    canMark: () => state.visible,
    mark: () =>
      new Promise<boolean>((resolve, reject) => {
        state.marks += 1;
        open.push(async (ok) => {
          if (ok === 'dropped') reject(new Error('dropped'));
          else resolve(ok);
          await new Promise((r) => setTimeout(r, 0));
        });
      }),
  });
  return { seen, state, finish: (ok: boolean | 'dropped' = true) => open.shift()!(ok) };
}

describe('createReadMarker', () => {
  it('marks once when the conversation opens and not again while nothing is new', async () => {
    const t = setup();
    t.seen([m('a', 1)]);
    // The live channel joins while the first mark is still on its way, and once more after a drop.
    t.seen([m('a', 1)]);
    await t.finish();
    t.seen([m('a', 1)]);
    expect(t.state.marks).toBe(1);
  });

  it('marks an empty conversation once, and again with the first message', async () => {
    const t = setup();
    t.seen([]);
    await t.finish();
    t.seen([]);
    expect(t.state.marks).toBe(1);
    t.seen([m('a')]);
    expect(t.state.marks).toBe(2);
  });

  it('marks again for a message that came between the page and the live channel, also during a mark', async () => {
    const t = setup();
    t.seen([m('a', 1)]);
    t.seen([m('b', 2), m('a', 1)]);
    expect(t.state.marks).toBe(1);
    await t.finish();
    expect(t.state.marks).toBe(2);
    await t.finish();
    t.seen([m('b', 2), m('a', 1)]);
    expect(t.state.marks).toBe(2);
  });

  it('marks again for two messages sent at the same time, and not for an older page', async () => {
    const t = setup();
    t.seen([m('a', 5)]);
    await t.finish();
    t.seen([m('b', 5)]);
    expect(t.state.marks).toBe(2);
    await t.finish();
    t.seen([m('old', 1)]);
    expect(t.state.marks).toBe(2);
  });

  it.each([false, 'dropped'] as const)('tries a mark again that failed (%s)', async (failed) => {
    const t = setup();
    t.seen([m('a')]);
    await t.finish(failed);
    expect(t.state.marks).toBe(1);
    t.seen([m('a')]);
    expect(t.state.marks).toBe(2);
    // Failed again, while the window woke up: tried once more, not for ever.
    t.seen([m('a')]);
    await t.finish(failed);
    expect(t.state.marks).toBe(3);
    await t.finish(failed);
    expect(t.state.marks).toBe(3);
  });

  it('marks nothing while the tab is hidden, and does so on return', async () => {
    const t = setup();
    t.seen([m('a', 1)]);
    await t.finish();
    t.state.visible = false;
    t.seen([m('b', 2)]);
    expect(t.state.marks).toBe(1);
    t.state.visible = true;
    t.seen([m('b', 2), m('a', 1)]);
    expect(t.state.marks).toBe(2);
  });
});
