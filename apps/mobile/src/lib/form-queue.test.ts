import { describe, expect, it } from 'vitest';
import { FormRefusedError, createFormQueue, formQueueKey, parseFormQueue, pendingAnswers, pendingForm, saveState, type FormOp } from './form-queue';
import type { KeyValueStorage } from './log-store';

function memory(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => Promise.resolve(map.get(k) ?? null),
    setItem: (k, v) => {
      map.set(k, v);
      return Promise.resolve();
    },
    removeItem: (k) => {
      map.delete(k);
      return Promise.resolve();
    },
  };
}

/** A send we control: each call waits until released, or fails as told. */
function controlledSend() {
  const sent: FormOp[] = [];
  let mode: 'ok' | 'offline' | 'refuse' = 'ok';
  return {
    sent,
    set: (m: typeof mode) => (mode = m),
    send: async (op: FormOp) => {
      await Promise.resolve();
      if (mode === 'offline') throw new Error('network');
      if (mode === 'refuse') throw new FormRefusedError('42501');
      sent.push(op);
    },
  };
}

const describeOp = (o: FormOp) => (o.kind === 'answer' ? `${o.questionId}=${JSON.stringify(o.value)}` : o.kind === 'progress' ? `progress=${o.progress}` : 'submit');
let n = 0;
const newId = () => `op${n++}`;

function setup() {
  const storage = memory();
  const net = controlledSend();
  const timers: Array<() => void> = [];
  const q = createFormQueue({
    storage,
    userId: 'u1',
    send: net.send,
    newId,
    schedule: (fn) => {
      timers.push(fn);
      return () => undefined;
    },
  });
  return { storage, net, timers, q };
}

describe('form queue', () => {
  it('sends answers in tap order and the send last', async () => {
    const { net, q } = setup();
    net.set('offline');
    await q.answer('f1', 'main_goal', { choices: ['sport'] });
    await q.answer('f1', 'importance', { n: 8 });
    await q.progress('f1', 1);
    await q.submit('f1');
    net.set('ok');
    await q.flush();
    expect(net.sent.map(describeOp)).toEqual(['main_goal={"choices":["sport"]}', 'importance={"n":8}', 'progress=1', 'submit']);
    expect(q.items()).toEqual([]);
  });

  it('keeps only the newest tap per question, moved to the end of the line', async () => {
    const { net, q } = setup();
    net.set('offline');
    // Each try fails for lack of signal before the next tap (nothing is in flight when it comes).
    await q.answer('f1', 'a', { n: 1 });
    await q.flush();
    await q.answer('f1', 'b', { n: 2 });
    await q.flush();
    await q.answer('f1', 'a', { n: 3 });
    await q.flush();
    expect(q.items().map(describeOp)).toEqual(['b={"n":2}', 'a={"n":3}']);
    net.set('ok');
    await q.flush();
    expect(net.sent.map(describeOp)).toEqual(['b={"n":2}', 'a={"n":3}']);
  });

  it('keeps the newest progress only', async () => {
    const { net, q } = setup();
    net.set('offline');
    await q.progress('f1', 1);
    await q.flush();
    await q.progress('f1', 2);
    expect(q.items().map(describeOp)).toEqual(['progress=2']);
  });

  it('takes nothing more for a form once its send is queued', async () => {
    const { net, q } = setup();
    net.set('offline');
    await q.submit('f1');
    await q.answer('f1', 'a', { n: 1 });
    await q.answer('f2', 'a', { n: 1 });
    expect(q.items().map((o) => `${o.formId}:${o.kind}`)).toEqual(['f1:submit', 'f2:answer']);
  });

  it('survives a restart: the queue is read back from storage', async () => {
    const { storage, net, q } = setup();
    net.set('offline');
    await q.answer('f1', 'a', { yes: true });
    q.stop();
    const again = createFormQueue({ storage, userId: 'u1', send: () => Promise.resolve(), newId });
    expect((await again.load()).map(describeOp)).toEqual(['a={"yes":true}']);
    expect(storage.map.has(formQueueKey('u1'))).toBe(true);
  });

  it('goes offline without signal, retries later and comes back', async () => {
    const { net, q, timers } = setup();
    net.set('offline');
    await q.answer('f1', 'a', { n: 1 });
    await q.flush();
    expect(q.offline()).toBe(true);
    expect(saveState(q.items(), 'f1', q.offline())).toBe('offline');
    expect(timers.length).toBeGreaterThan(0);
    net.set('ok');
    timers.pop()!();
    await q.flush();
    expect(q.offline()).toBe(false);
    expect(saveState(q.items(), 'f1', q.offline())).toBe('saved');
  });

  it('keeps an answer after a temporary server error (not a refusal) and sends it on the next try', async () => {
    const { storage, timers, q } = setup();
    const sent: string[] = [];
    let fail = true;
    const q2 = createFormQueue({
      storage,
      userId: 'u2',
      newId,
      send: (op) => {
        if (fail) return Promise.reject(new Error('temporary'));
        sent.push(describeOp(op));
        return Promise.resolve();
      },
      schedule: (fn) => (timers.push(fn), () => undefined),
    });
    void q;
    await q2.answer('f1', 'a', { n: 1 });
    await q2.flush();
    expect(q2.items().map(describeOp)).toEqual(['a={"n":1}']);
    fail = false;
    timers.pop()!();
    await q2.flush();
    expect(sent).toEqual(['a={"n":1}']);
    expect(q2.items()).toEqual([]);
  });

  it('drops a refused operation and reports it, so the queue never sticks', async () => {
    const storage = memory();
    const refused: string[] = [];
    let first = true;
    const sent: string[] = [];
    const q = createFormQueue({
      storage,
      userId: 'u1',
      newId,
      send: (op) => {
        if (first) {
          first = false;
          return Promise.reject(new FormRefusedError('42501'));
        }
        sent.push(describeOp(op));
        return Promise.resolve();
      },
      onRefused: (op, code) => refused.push(`${op.formId}:${code}`),
    });
    await q.answer('f1', 'a', { n: 1 });
    await q.answer('f2', 'b', { n: 2 });
    await q.flush();
    expect(refused).toEqual(['f1:42501']);
    expect(sent).toEqual(['b={"n":2}']);
    expect(q.items()).toEqual([]);
  });

  it('never replaces the answer being sent: the newer tap goes after it', async () => {
    const storage = memory();
    const sent: string[] = [];
    let release: () => void = () => undefined;
    let calls = 0;
    const q = createFormQueue({
      storage,
      userId: 'u1',
      newId,
      send: (op) => {
        calls += 1;
        if (calls === 1) return new Promise<void>((r) => (release = () => (sent.push(describeOp(op)), r())));
        sent.push(describeOp(op));
        return Promise.resolve();
      },
    });
    await q.answer('f1', 'a', { n: 1 });
    await new Promise((r) => setTimeout(r, 0));
    await q.answer('f1', 'a', { n: 2 });
    release();
    await q.flush();
    expect(sent).toEqual(['a={"n":1}', 'a={"n":2}']);
  });
});

describe('queue reads', () => {
  const items: FormOp[] = [
    { opId: '1', formId: 'f1', kind: 'answer', questionId: 'a', value: { n: 1 } },
    { opId: '2', formId: 'f1', kind: 'progress', progress: 2 },
    { opId: '3', formId: 'f2', kind: 'submit' },
  ];

  it('gives the waiting answers and state of one form', () => {
    expect(pendingAnswers(items, 'f1')).toEqual({ a: { n: 1 } });
    expect(pendingForm(items, 'f1')).toEqual({ answered: true, progress: 2, submitted: false });
    expect(pendingForm(items, 'f2')).toEqual({ answered: false, progress: 0, submitted: true });
    expect(pendingForm(items, 'f3')).toBeNull();
  });

  it('says Saving… while anything waits and signal is there', () => {
    expect(saveState(items, 'f1', false)).toBe('saving');
    expect(saveState(items, 'f3', true)).toBe('saved');
  });

  it('reads a damaged stored queue as empty and skips bad entries', () => {
    expect(parseFormQueue('not json')).toEqual([]);
    expect(parseFormQueue(null)).toEqual([]);
    expect(parseFormQueue(JSON.stringify([{ kind: 'answer' }, items[1]]))).toEqual([items[1]]);
  });
});
