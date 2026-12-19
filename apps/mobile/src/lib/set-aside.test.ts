import { describe, expect, it, vi } from 'vitest';
import { AUTO_FINISH_IDLE_MS, autoFinish, discardLog, type WorkoutLogDoc } from '@caltracker/shared';
import { memoryStorage, sampleLog } from './log-fixtures';
import { createLogStore } from './log-store';
import { carryOn, closeOnReopen, closeOnStart, discardOffer, endOfferOnStart, openOffer, rememberSetAside } from './set-aside';

const H = 60 * 60 * 1000;
const LAST = '2026-11-05T09:10:00.000Z';
const SET_ASIDE = Date.parse(LAST) + AUTO_FINISH_IDLE_MS;

/** A planned workout forgotten with 8 × 60 kg typed and nothing ticked, set aside by the 3 h rule. */
function setAside(over: Partial<WorkoutLogDoc> = {}): WorkoutLogDoc {
  const l = sampleLog({ workoutId: '00000000-0000-4000-8000-0000000000aa', lastActivityAt: LAST, ...over });
  l.blocks[0].exercises[0].sets[0].completedAt = null;
  return autoFinish(l);
}
const store = () => createLogStore(memoryStorage(), 'user-1');

describe('the set-aside offer, as the provider uses it (audit R1, #635 review)', () => {
  it('is saved when the log ends, and shown on every open after a restart', async () => {
    const storage = memoryStorage();
    const s = createLogStore(storage, 'user-1');
    const log = setAside();
    const r = await rememberSetAside(s, log, SET_ASIDE);
    expect(r && 'offer' in r ? r.offer.logId : null).toBe(log.id);
    // The app is closed; the log has uploaded and left the active slot.
    const again = createLogStore(storage, 'user-1');
    expect((await openOffer(again, null, SET_ASIDE + H))?.logId).toBe(log.id);
  });

  it('is made on open when the app closed before the offer was saved (the log still in the active slot)', async () => {
    const s = store();
    const log = setAside();
    expect((await openOffer(s, log, SET_ASIDE + H))?.logId).toBe(log.id);
  });

  it('gives the too-late note, and no offer, when found after its 24 h', async () => {
    const s = store();
    expect(await rememberSetAside(s, setAside(), SET_ASIDE + 24 * H)).toEqual({ tooLate: 'Upper A' });
    expect(await openOffer(s, null, SET_ASIDE + 24 * H)).toBeNull();
  });

  it('is forgotten on the first open after its 24 h', async () => {
    const s = store();
    await rememberSetAside(s, setAside(), SET_ASIDE);
    expect(await openOffer(s, null, SET_ASIDE + 24 * H)).toBeNull();
    expect(await s.loadSetAside()).toBeNull();
  });

  it('"Discard it" closes it for good, even while the set-aside log still sits in the store', async () => {
    const s = store();
    const log = setAside();
    await rememberSetAside(s, log, SET_ASIDE);
    await discardOffer(s);
    expect(await openOffer(s, log, SET_ASIDE + H)).toBeNull();
    expect(await rememberSetAside(s, log, SET_ASIDE + H)).toBeNull();
  });

  it('starting or resuming the same workout closes it (no double count); a different workout keeps it', async () => {
    const s = store();
    const log = setAside();
    await rememberSetAside(s, log, SET_ASIDE);
    expect(await closeOnStart(s, sampleLog({ id: '00000000-0000-4000-8000-0000000000c1', workoutId: 'other' }))).toBeNull();
    expect((await openOffer(s, null, SET_ASIDE + H))?.logId).toBe(log.id);
    // e.g. the same workout already in progress on another phone, resumed here
    const redo = sampleLog({ id: '00000000-0000-4000-8000-0000000000c2', workoutId: log.workoutId });
    expect((await closeOnStart(s, redo))?.logId).toBe(log.id);
    expect(await openOffer(s, log, SET_ASIDE + H)).toBeNull();
  });

  it('reopening it ends the offer; the same log set aside again later is offered afresh', async () => {
    const s = store();
    const log = setAside();
    await rememberSetAside(s, log, SET_ASIDE);
    expect(await closeOnStart(s, { ...log, status: 'in_progress' })).toBeNull(); // the reopen itself
    await closeOnReopen(s, log.id);
    expect(await openOffer(s, null, SET_ASIDE + H)).toBeNull();
    const later = setAside({ lastActivityAt: new Date(SET_ASIDE + 2 * H).toISOString() });
    const r = await rememberSetAside(s, later, SET_ASIDE + 6 * H);
    expect(r && 'offer' in r).toBe(true);
  });

  it('reopened, then thrown away by hand: no offer comes back (phone check D1b, #652)', async () => {
    const s = store();
    const log = setAside();
    await rememberSetAside(s, log, SET_ASIDE);
    await closeOnReopen(s, log.id);
    // Reopened via the server: in progress again, still carrying the stored auto_finished = true.
    const reopened: WorkoutLogDoc = { ...log, status: 'in_progress', autoFinished: true, lastActivityAt: new Date(SET_ASIDE + H).toISOString() };
    const gone = discardLog(reopened, new Date(SET_ASIDE + 2 * H).toISOString());
    expect(await rememberSetAside(s, gone, SET_ASIDE + 2 * H)).toBeNull();
    // Nor on the next open, with the discarded log still in the active slot.
    expect(await openOffer(s, gone, SET_ASIDE + 3 * H)).toBeNull();
  });

  it('makes no offer for a finished workout', async () => {
    const done = autoFinish(sampleLog({ lastActivityAt: LAST }));
    expect(done.status).toBe('completed');
    expect(await rememberSetAside(store(), done, SET_ASIDE)).toBeNull();
  });
});

describe('endOfferOnStart (the provider on a start or resume)', () => {
  it('closes the stored offer and hides the shown one for the same workout', async () => {
    const s = store();
    const log = setAside();
    const r = await rememberSetAside(s, log, SET_ASIDE);
    const shown = r && 'offer' in r ? r.offer : null;
    const redo = sampleLog({ id: '00000000-0000-4000-8000-0000000000d1', workoutId: log.workoutId });
    const out = await endOfferOnStart(s, redo, vi.fn());
    expect(out.closed?.logId).toBe(log.id);
    expect(out.shown(shown)).toBeNull();
  });

  it('when the store fails, still hides the shown offer for the same workout (no reopening it beside the new one)', async () => {
    const s = store();
    const log = setAside();
    const r = await rememberSetAside(s, log, SET_ASIDE);
    const shown = r && 'offer' in r ? r.offer : null;
    const broken = { ...s, loadSetAside: () => Promise.reject(new Error('disk full')) };
    const onError = vi.fn();
    const redo = sampleLog({ id: '00000000-0000-4000-8000-0000000000d2', workoutId: log.workoutId });
    const out = await endOfferOnStart(broken, redo, onError);
    expect(onError).toHaveBeenCalledOnce();
    expect(out.closed).toBeNull();
    expect(out.shown(shown)).toBeNull();
    // A different workout keeps it.
    const other = sampleLog({ id: '00000000-0000-4000-8000-0000000000d3', workoutId: 'other' });
    expect((await endOfferOnStart(broken, other, vi.fn())).shown(shown)?.logId).toBe(log.id);
    // No failure and nothing stored to close: the card is left as it is.
    expect((await endOfferOnStart(store(), redo, vi.fn())).shown(shown)?.logId).toBe(log.id);
  });
});

describe('carryOn', () => {
  it('a storage failure is reported and the caller carries on with the fallback', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    const broken = { ...store, loadSetAside: () => Promise.reject(new Error('disk full')) };
    const onError = vi.fn();
    await expect(carryOn(() => openOffer(broken, null, Date.now()), null, onError)).resolves.toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk full' }));
  });

  it('gives the result when nothing fails', async () => {
    const onError = vi.fn();
    await expect(carryOn(() => Promise.resolve(7), 0, onError)).resolves.toBe(7);
    expect(onError).not.toHaveBeenCalled();
  });
});
