import { describe, expect, it } from 'vitest';
import type { ClientTask } from '@caltracker/shared';
import {
  EMPTY_TICKS,
  coachFirst,
  createSerialQueue,
  fromLine,
  listModel,
  listTitle,
  moreLine,
  tickReducer,
  tileModel,
  undoToastText,
  withTicks,
  type TickState,
} from './tasks-logic';

const TODAY = '2026-11-21';
const task = (over: Partial<ClientTask>): ClientTask => ({
  id: 't',
  clientId: 'me',
  title: 'Task',
  note: '',
  dueOn: null,
  repeat: 'none',
  kind: 'general',
  createdBy: 'luca',
  createdAt: '2026-11-10T10:00:00Z',
  completions: [],
  ...over,
});

const fridge = task({ id: 'fridge', title: 'Send me a photo of your fridge', dueOn: '2026-11-19' });
const walk = task({ id: 'walk', title: 'Walk 8,000 steps daily', repeat: 'daily', dueOn: '2026-11-01' });
const physio = task({ id: 'physio', title: 'Book a physio appointment', dueOn: '2026-11-27', note: 'Any clinic near work is fine.' });
const intake = task({ id: 'intake', title: 'Fill in the intake form', completions: [{ occurredOn: null, completedAt: '2026-11-18T20:14:00Z', completedBy: 'me' }] });
const ALL = [physio, walk, fridge, intake];

const tick = (s: TickState, t: ClientTask, occurredOn: string | null = null) =>
  tickReducer(s, { type: 'tick', taskId: t.id, occurredOn, at: '2026-11-21T09:30:00Z' });

describe('words', () => {
  it('names the coach by first name, or plainly', () => {
    expect(coachFirst('Luca Banks')).toBe('Luca');
    expect(coachFirst('  ')).toBeNull();
    expect(fromLine('Luca')).toBe('From Luca');
    expect(fromLine(null)).toBe('From your coach');
    expect(listTitle('Luca')).toBe('Tasks from Luca');
    expect(moreLine(2, 'Luca')).toBe('2 more from Luca');
    expect(undoToastText('Luca')).toBe('Done · Luca will see it');
    expect(undoToastText(null)).toBe('Done · Your coach will see it');
  });
});

describe('the Today tile', () => {
  it('shows the most urgent open task and how many more', () => {
    const tile = tileModel(ALL, EMPTY_TICKS, TODAY)!;
    expect(tile.top.task.id).toBe('fridge');
    expect(tile.top.status).toBe('overdue');
    expect(tile.more).toBe(2);
  });

  it('one task: no "more" line', () => {
    expect(tileModel([physio], EMPTY_TICKS, TODAY)).toMatchObject({ top: { task: { id: 'physio' } }, more: 0 });
  });

  it('goes away when nothing is open (or only done tasks)', () => {
    expect(tileModel([], EMPTY_TICKS, TODAY)).toBeNull();
    expect(tileModel([intake], EMPTY_TICKS, TODAY)).toBeNull();
  });

  it('a tick slides the next task in at once and shows the Undo toast', () => {
    const s = tick(EMPTY_TICKS, fridge);
    expect(s.toast).toEqual({ taskId: 'fridge' });
    const tile = tileModel(ALL, s, TODAY)!;
    expect(tile.top.task.id).toBe('walk');
    expect(tile.more).toBe(1);
  });

  it('Undo puts the task back on top and hides the toast', () => {
    const ticked = tick(EMPTY_TICKS, fridge);
    const undone = tickReducer(ticked, { type: 'undo', taskId: 'fridge', occurredOn: null });
    expect(undone.toast).toBeNull();
    expect(tileModel(ALL, undone, TODAY)!.top.task.id).toBe('fridge');
  });

  it('Undo after the server has the tick takes the completion away too', () => {
    // The server's copy already has the tick; the undo hides it until the delete is read back.
    const serverFridge = { ...fridge, completions: [{ occurredOn: null, completedAt: '2026-11-21T09:30:00Z', completedBy: 'me' }] };
    const s = tickReducer(EMPTY_TICKS, { type: 'undo', taskId: 'fridge', occurredOn: null });
    expect(tileModel([serverFridge, walk], s, TODAY)!.top.task.id).toBe('fridge');
  });

  it('a daily task comes back the next day after its tick', () => {
    const s = tick(EMPTY_TICKS, walk, TODAY);
    expect(tileModel([walk], s, TODAY)).toBeNull();
    const ticked = withTicks([walk], s);
    expect(tileModel(ticked, EMPTY_TICKS, '2026-11-22')!.top.task.id).toBe('walk');
  });

  it('a failed tick is forgotten and the toast goes', () => {
    const s = tickReducer(tick(EMPTY_TICKS, fridge), { type: 'failed', taskId: 'fridge' });
    expect(s).toEqual(EMPTY_TICKS);
    expect(tileModel(ALL, s, TODAY)!.top.task.id).toBe('fridge');
  });

  it('settles once the server copy is read back, keeping the toast', () => {
    const s = tickReducer(tick(EMPTY_TICKS, fridge), { type: 'settled', taskId: 'fridge' });
    expect(s.added).toEqual({});
    expect(s.toast).toEqual({ taskId: 'fridge' });
    expect(tickReducer(s, { type: 'hideToast' }).toast).toBeNull();
  });

  it('a second tick moves the toast to the newer task', () => {
    const s = tick(tick(EMPTY_TICKS, fridge), walk, TODAY);
    expect(s.toast).toEqual({ taskId: 'walk' });
    expect(tileModel(ALL, s, TODAY)!.top.task.id).toBe('physio');
    // Undoing the first one leaves the newer toast.
    expect(tickReducer(s, { type: 'undo', taskId: 'fridge', occurredOn: null }).toast).toEqual({ taskId: 'walk' });
  });
});

describe('Tasks from Luca', () => {
  it('lists open most urgent first and done newest first, with ticks on their way', () => {
    const s = tick(EMPTY_TICKS, physio);
    const { open, done } = listModel(ALL, s, TODAY);
    expect(open.map((x) => x.task.id)).toEqual(['fridge', 'walk']);
    expect(done.map((x) => x.task.id)).toEqual(['physio', 'intake']);
  });
});

describe('sends in tap order', () => {
  it('runs tick → Undo → tick one after another, so the last tap wins', async () => {
    const q = createSerialQueue();
    const log: string[] = [];
    let state = 'open';
    const slow = (what: string, ms: number, to: string) => () =>
      new Promise<void>((resolve) => setTimeout(() => {
        log.push(what);
        state = to;
        resolve();
      }, ms));
    // The first tick's network is slow; the Undo and second tick are fast. They still run in order.
    const a = q.run('fridge', slow('tick', 30, 'done'));
    const b = q.run('fridge', slow('undo', 1, 'open'));
    const c = q.run('fridge', slow('tick again', 1, 'done'));
    expect(a.isLatest()).toBe(false);
    expect(c.isLatest()).toBe(true);
    await Promise.all([a.done, b.done, c.done]);
    expect(log).toEqual(['tick', 'undo', 'tick again']);
    expect(state).toBe('done');
  });

  it('a failed send doesn\'t block the next, and other tasks don\'t wait', async () => {
    const q = createSerialQueue();
    const log: string[] = [];
    const failed = q.run('a', () => Promise.reject(new Error('offline')));
    const next = q.run('a', () => {
      log.push('a2');
      return Promise.resolve();
    });
    const other = q.run('b', () => {
      log.push('b1');
      return Promise.resolve();
    });
    await expect(failed.done).rejects.toThrow('offline');
    await next.done;
    await other.done;
    expect(log.sort()).toEqual(['a2', 'b1']);
  });
});
