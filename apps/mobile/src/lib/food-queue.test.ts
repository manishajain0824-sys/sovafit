import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from './log-fixtures';
import { OutboxSendError } from './outbox';
import { createFoodQueue, foodQueueKey, parseFoodQueue, type FoodOp } from './food-queue';

const save = (opId: string, mealId = `meal-${opId}`): FoodOp => ({
  opId,
  createdAt: '2026-11-07T12:00:00.000Z',
  state: 'sending',
  kind: 'save',
  meal: {
    id: mealId,
    workspaceId: 'ws',
    eatenAt: '2026-11-07T12:00:00.000Z',
    eatenOn: '2026-11-07',
    name: null,
    note: '',
    macros: { calories: 400, protein: null, carbs: null, fat: null },
    photo: null,
    coachMealId: null,
  },
  localPhoto: null,
  dropPaths: [],
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('parseFoodQueue', () => {
  it('reads a save queued by the previous app version (no coach link) as not linked', () => {
    const legacy = save('old') as FoodOp & { kind: 'save' };
    const oldMeal: Record<string, unknown> = { ...legacy.meal };
    delete oldMeal.coachMealId;
    const parsed = parseFoodQueue(JSON.stringify([{ ...legacy, meal: oldMeal }]));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.kind === 'save' && parsed[0].meal.coachMealId).toBeNull();
  });
  it('keeps a coach link', () => {
    const op = save('new') as FoodOp & { kind: 'save' };
    const parsed = parseFoodQueue(JSON.stringify([{ ...op, meal: { ...op.meal, coachMealId: 'c1' } }]));
    expect(parsed[0]?.kind === 'save' && parsed[0].meal.coachMealId).toBe('c1');
  });
});

describe('food queue', () => {
  it('a meal queued while another send finishes is not lost', async () => {
    const storage = memoryStorage();
    const real = storage.setItem.bind(storage);
    const gate: { release: (() => void) | null; finishA: (() => void) | null } = { release: null, finishA: null };
    let hold = false;
    storage.setItem = async (k: string, v: string) => {
      if (hold) await new Promise<void>((r) => (gate.release = r));
      return real(k, v);
    };
    const sent: string[] = [];
    const send = vi.fn(async (op: FoodOp) => {
      sent.push(op.opId);
      if (op.opId === 'a') await new Promise<void>((r) => (gate.finishA = r));
    });
    const q = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send });
    await q.enqueue(save('a'));
    const running = q.flush();
    await vi.waitFor(() => expect(gate.finishA).not.toBeNull());
    hold = true;
    const second = q.enqueue(save('b')); // its write is held
    gate.finishA?.(); // A's send returns while B's write is pending
    for (let i = 0; i < 10; i++) await Promise.resolve();
    hold = false;
    gate.release?.();
    await second;
    await running;
    await q.flush();
    expect(sent.filter((x) => x === 'b')).toHaveLength(1);
    expect(q.items()).toEqual([]);
  });

  it('a failed phone write leaves nothing behind, so trying again queues exactly one copy', async () => {
    const storage = memoryStorage();
    const real = storage.setItem.bind(storage);
    let fail = true;
    storage.setItem = async (k: string, v: string) => {
      if (fail) {
        fail = false;
        throw new Error('disk full');
      }
      return real(k, v);
    };
    const send = vi.fn().mockResolvedValue(undefined);
    const q = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send });
    await expect(q.enqueue(save('a'))).rejects.toThrow('disk full');
    expect(q.items()).toEqual([]);
    await q.flush();
    expect(send).not.toHaveBeenCalled();
    await q.enqueue(save('a'));
    await q.flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('keeps a queued save on the phone and sends it', async () => {
    const storage = memoryStorage();
    const send = vi.fn().mockResolvedValue(undefined);
    const q = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send });
    await q.enqueue(save('a'));
    await q.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(q.items()).toEqual([]);
    expect(storage.map.get(foodQueueKey('u', 'ws'))).toBe('[]');
  });

  it('survives a restart and sends later', async () => {
    const storage = memoryStorage();
    const first = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send: vi.fn().mockRejectedValue(new OutboxSendError('network', 'offline')) });
    await first.enqueue(save('a'));
    await first.flush();
    first.stop();
    const send = vi.fn().mockResolvedValue(undefined);
    const second = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send });
    expect((await second.load()).map((o) => o.opId)).toEqual(['a']);
    await second.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(second.items()).toEqual([]);
  });

  it('retries no signal with the message backoff', async () => {
    const send = vi.fn().mockRejectedValue(new OutboxSendError('network', 'offline'));
    const q = createFoodQueue({ storage: memoryStorage(), userId: 'u', workspaceId: 'ws', send });
    await q.enqueue(save('a'));
    await q.flush();
    await vi.advanceTimersByTimeAsync(4999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(15000);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('sends in order, and a failed save holds back later operations on the same meal only', async () => {
    const sent: string[] = [];
    const send = vi.fn((op: FoodOp) => {
      if (op.opId === 'a1') return Promise.reject(new OutboxSendError('refused', 'No'));
      sent.push(op.opId);
      return Promise.resolve();
    });
    const q = createFoodQueue({ storage: memoryStorage(), userId: 'u', workspaceId: 'ws', send });
    await q.enqueue(save('a1', 'A'));
    await q.enqueue(save('b1', 'B'));
    await q.enqueue(save('a2', 'A'));
    await q.flush();
    expect(sent).toEqual(['b1']);
    expect(q.items().map((o) => [o.opId, o.state, o.error])).toEqual([
      ['a1', 'failed', 'No'],
      ['a2', 'sending', undefined],
    ]);

    send.mockImplementation((op: FoodOp) => {
      sent.push(op.opId);
      return Promise.resolve();
    });
    await q.retry('a1');
    expect(sent).toEqual(['b1', 'a1', 'a2']);
    expect(q.items()).toEqual([]);
  });

  const editOf = (opId: string, mealId: string): FoodOp => ({ ...save(opId, mealId), edit: true }) as FoodOp;
  const marks = (ops: FoodOp[]) => ops.map((o) => [o.opId, o.kind === 'save' && o.edit === true]);

  it('keeps an edit of a saved meal as an edit, also after a restart', async () => {
    const storage = memoryStorage();
    const send = vi.fn().mockRejectedValue(new OutboxSendError('network', 'x'));
    await createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send }).enqueue(editOf('e', 'A'));
    const again = createFoodQueue({ storage, userId: 'u', workspaceId: 'ws', send });
    expect(marks(await again.load())).toEqual([['e', true]]);
  });

  it('lets an edit create the meal while its first save is unsent, and only update once that save is in', async () => {
    const sent: (readonly [string, boolean])[] = [];
    let offline = 'e1';
    const send = vi.fn((op: FoodOp) => {
      if (op.opId === offline) return Promise.reject(new OutboxSendError('network', 'x'));
      sent.push([op.opId, op.kind === 'save' && op.edit === true]);
      return Promise.resolve();
    });
    const q = createFoodQueue({ storage: memoryStorage(), userId: 'u', workspaceId: 'ws', send });
    await q.enqueue(save('new', 'A'));
    await q.enqueue(editOf('e1', 'A'));
    await q.enqueue(editOf('other', 'B'));
    expect(marks(q.items())).toEqual([['new', false], ['e1', false], ['other', true]]);
    await q.flush();
    expect(marks(q.items())).toEqual([['e1', true], ['other', true]]);
    offline = '';
    await q.flush();
    expect(sent).toEqual([['new', false], ['e1', true], ['other', true]]);
  });

  it('lets the next edit create the meal when its first save was discarded', async () => {
    const sent: (readonly [string, boolean])[] = [];
    const send = vi.fn((op: FoodOp) => {
      if (op.opId === 'new') return Promise.reject(new OutboxSendError('refused', 'No'));
      sent.push([op.opId, op.kind === 'save' && op.edit === true]);
      return Promise.resolve();
    });
    const q = createFoodQueue({ storage: memoryStorage(), userId: 'u', workspaceId: 'ws', send });
    await q.enqueue(save('new', 'A'));
    await q.enqueue(editOf('e1', 'A'));
    await q.enqueue(editOf('e2', 'A'));
    await q.flush();
    await q.remove('new');
    await q.flush();
    expect(sent).toEqual([['e1', false], ['e2', true]]);
  });

  it('discards a failed operation, and only a failed one', async () => {
    const onRemoved = vi.fn();
    const q = createFoodQueue({
      storage: memoryStorage(),
      userId: 'u',
      workspaceId: 'ws',
      send: vi.fn().mockRejectedValue(new OutboxSendError('photo', 'bad photo')),
      onRemoved,
    });
    await q.enqueue(save('a'));
    await q.remove('a');
    expect(q.items()).toHaveLength(1);
    await q.flush();
    await q.remove('a');
    expect(q.items()).toEqual([]);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  it('ignores a repeated enqueue and unreadable storage', async () => {
    const q = createFoodQueue({ storage: memoryStorage(), userId: 'u', workspaceId: 'ws', send: vi.fn().mockRejectedValue(new OutboxSendError('network', 'x')) });
    await q.enqueue(save('a'));
    await q.enqueue(save('a'));
    expect(q.items()).toHaveLength(1);
    expect(parseFoodQueue('not json')).toEqual([]);
    expect(parseFoodQueue(JSON.stringify([{ opId: 'x' }, save('ok')])).map((o) => o.opId)).toEqual(['ok']);
  });
});
