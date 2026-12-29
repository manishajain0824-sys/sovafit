import { currentAgreements } from '@caltracker/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  agreementKey,
  agreementShown,
  createAgreementQueue,
  missingAgreement,
  parseTicks,
  pressContinue,
  questionPlace,
  readSwitch,
  shouldAsk,
  tickNow,
  type AgreementTick,
  type SendResult,
} from './join-consent';

const saved = (version?: string) =>
  Object.entries(agreementShown()).map(([kind, v]) => ({ kind, version: version ?? v }));
const tick = (at = '2026-12-25T10:00:00.000Z'): AgreementTick => ({ agreements: agreementShown(), source: 'existing_client', agreedAt: at });
const never = () => new Promise<never>(() => undefined);

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: vi.fn((k: string) => Promise.resolve(map.get(k) ?? null)),
    setItem: vi.fn((k: string, v: string) => Promise.resolve(void map.set(k, v))),
    removeItem: vi.fn((k: string) => Promise.resolve(void map.delete(k))),
  };
}

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00.000Z') }));
afterEach(() => void vi.useRealTimers());

describe('readSwitch', () => {
  it('is on only for a clear yes', async () => {
    expect(await readSwitch(() => Promise.resolve(true))).toBe(true);
    for (const v of [false, null, undefined, 'true', 1]) expect(await readSwitch(() => Promise.resolve(v))).toBe(false);
  });

  it('is off when it fails or takes too long, whatever it said before', async () => {
    expect(await readSwitch(() => Promise.resolve(true))).toBe(true);
    expect(await readSwitch(() => Promise.reject(new TypeError('Network request failed')))).toBe(false);
    const slow = readSwitch(never, 3000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await slow).toBe(false);
  });
});

describe('what a screen with the box records', () => {
  it('is the terms, the privacy policy and health data at today’s versions, and nothing else', () => {
    expect(agreementShown()).toEqual(currentAgreements(['terms', 'privacy', 'health_data']));
    expect(tickNow('join')).toEqual({ agreements: agreementShown(), source: 'join', agreedAt: '2026-12-25T10:00:00.000Z' });
  });

  it('is missing until every text is agreed at today’s version', () => {
    expect(missingAgreement([], [])).toBe(true);
    expect(missingAgreement(saved(), [])).toBe(false);
    expect(missingAgreement(saved().slice(1), [])).toBe(true);
    expect(missingAgreement(saved('old-1'), [])).toBe(true);
  });

  it('counts a yes still waiting on this phone', () => {
    expect(missingAgreement([], [tick()])).toBe(false);
    expect(missingAgreement([], [{ ...tick(), agreements: { terms: 'old-1' } }])).toBe(true);
  });
});

describe('createAgreementQueue', () => {
  it('keeps a yes with its time, across restarts, until it is sent', async () => {
    const storage = fakeStorage();
    let answer: SendResult = 'offline';
    const send = vi.fn((...args: [string, AgreementTick]) => (void args, Promise.resolve(answer)));
    const first = createAgreementQueue({ storage, send });
    await first.add('u1', tick());
    expect(await first.flush('u1')).toBe('offline');

    const later = createAgreementQueue({ storage, send });
    expect(await later.waiting('u1')).toEqual([tick()]);
    answer = 'sent';
    expect(await later.flush('u1')).toBe('sent');
    expect(send).toHaveBeenLastCalledWith('u1', tick());
    expect(await later.waiting('u1')).toEqual([]);
    expect(storage.map.size).toBe(0);
  });

  it('counts a yes at once, before the phone has saved it', async () => {
    const storage = fakeStorage();
    storage.setItem.mockImplementation(never);
    const q = createAgreementQueue({ storage, send: () => Promise.resolve('sent') });
    void q.add('u1', tick());
    expect(await q.waiting('u1')).toEqual([tick()]);
  });

  it('keeps a refused yes and tries again later', async () => {
    let answer: SendResult = 'kept';
    const q = createAgreementQueue({ storage: fakeStorage(), send: () => Promise.resolve(answer) });
    await q.add('u1', tick());
    expect(await q.flush('u1')).toBe('kept');
    expect(await q.waiting('u1')).toHaveLength(1);
    answer = 'sent';
    expect(await q.flush('u1')).toBe('sent');
  });

  it('forgets everything on Sign out, also what was still being read or sent', async () => {
    const storage = fakeStorage();
    let answer: (r: SendResult) => void = () => undefined;
    const send = vi.fn(() => new Promise<SendResult>((r) => (answer = r)));
    const q = createAgreementQueue({ storage, send });
    await q.add('u1', tick());
    const sending = q.flush('u1');
    await vi.advanceTimersByTimeAsync(0);
    q.forget();
    storage.map.clear(); // Sign out removes every account key
    answer('kept');
    await sending;
    expect(await q.waiting('u1')).toEqual([]);
    expect(await q.flush('u1')).toBe('sent');
    expect(send).toHaveBeenCalledTimes(1);
    expect(storage.map.size).toBe(0);

    let read: (v: string) => void = () => undefined;
    storage.getItem.mockImplementationOnce(() => new Promise((r) => (read = r)));
    const slow = createAgreementQueue({ storage, send });
    const reading = slow.waiting('u1');
    slow.forget();
    read(JSON.stringify([tick()]));
    expect(await reading).toEqual([]);
    expect(await slow.waiting('u1')).toEqual([]);
  });

  it('never sends one person’s yes for another', async () => {
    const send = vi.fn(() => Promise.resolve<SendResult>('sent'));
    const q = createAgreementQueue({ storage: fakeStorage(), send });
    await q.add('u1', tick());
    expect(await q.waiting('u2')).toEqual([]);
    expect(await q.flush('u2')).toBe('sent');
    expect(send).not.toHaveBeenCalled();
  });

  it('sends once when two flushes overlap', async () => {
    let done: (r: SendResult) => void = () => undefined;
    const send = vi.fn(() => new Promise<SendResult>((r) => (done = r)));
    const q = createAgreementQueue({ storage: fakeStorage(), send });
    await q.add('u1', tick());
    const both = Promise.all([q.flush('u1'), q.flush('u1')]);
    await vi.advanceTimersByTimeAsync(0);
    done('sent');
    expect(await both).toEqual(['sent', 'sent']);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('keeps a yes given while another was being sent', async () => {
    let done: (r: SendResult) => void = () => undefined;
    const q = createAgreementQueue({ storage: fakeStorage(), send: () => new Promise<SendResult>((r) => (done = r)) });
    await q.add('u1', tick());
    const sending = q.flush('u1');
    await vi.advanceTimersByTimeAsync(0);
    await q.add('u1', tick('2026-12-25T11:00:00.000Z'));
    done('sent');
    await vi.advanceTimersByTimeAsync(0);
    done('kept');
    expect(await sending).toBe('kept');
    expect(await q.waiting('u1')).toEqual([tick('2026-12-25T11:00:00.000Z')]);
  });

  it('a refused yes never holds up a newer one; no signal stops at once', async () => {
    const [old, next] = [{ ...tick(), agreements: { terms: 'unknown' } }, tick('2026-12-25T11:00:00.000Z')];
    const send = vi.fn((_u: string, t: AgreementTick) => Promise.resolve<SendResult>(t.agreements.terms === 'unknown' ? 'kept' : 'sent'));
    const q = createAgreementQueue({ storage: fakeStorage(), send });
    await q.add('u1', old);
    await q.add('u1', next);
    expect(await q.flush('u1')).toBe('kept');
    expect(await q.waiting('u1')).toEqual([old]);

    send.mockClear();
    send.mockResolvedValue('offline');
    await q.add('u1', next);
    expect(await q.flush('u1')).toBe('offline');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('works when storage or the send throws', async () => {
    const storage = fakeStorage();
    storage.getItem.mockRejectedValue(new Error('disk'));
    storage.setItem.mockRejectedValue(new Error('disk'));
    const q = createAgreementQueue({ storage, send: () => Promise.reject(new Error('boom')) });
    await q.add('u1', tick());
    expect(await q.flush('u1')).toBe('kept');
    expect(await q.waiting('u1')).toHaveLength(1);
  });

  it('ignores anything unreadable in storage', () => {
    for (const bad of [null, '', '{', '{}', '[1]', '[{"agreements":{"terms":1},"source":"join","agreedAt":"x"}]', '[{"agreements":{},"source":"join","agreedAt":"x"}]']) {
      expect(parseTicks(bad)).toEqual([]);
    }
    expect(parseTicks(JSON.stringify([tick()]))).toEqual([tick()]);
    expect(agreementKey('u1')).toBe('caltracker.agreement.u1');
  });
});

describe('shouldAsk', () => {
  const deps = (over: Partial<Parameters<typeof shouldAsk>[0]> = {}) => ({
    switchOn: vi.fn(() => Promise.resolve<unknown>(true)),
    saved: vi.fn(() => Promise.resolve<{ kind: string; version: string }[]>([])),
    workoutOnServer: vi.fn(() => Promise.resolve(false)),
    waiting: vi.fn(() => Promise.resolve<AgreementTick[]>([])),
    ...over,
  });

  it('asks a client with something missing', async () => {
    expect(await shouldAsk(deps())).toBe(true);
  });

  it('reads nothing else while the switch is off or unreadable', async () => {
    for (const switchOn of [() => Promise.resolve(false), () => Promise.reject(new Error('x'))]) {
      const d = deps({ switchOn });
      expect(await shouldAsk(d)).toBe(false);
      expect(d.saved).not.toHaveBeenCalled();
      expect(d.workoutOnServer).not.toHaveBeenCalled();
    }
  });

  it('never asks who agreed already, here or on this phone', async () => {
    expect(await shouldAsk(deps({ saved: () => Promise.resolve(saved()) }))).toBe(false);
    expect(await shouldAsk(deps({ waiting: () => Promise.resolve([tick()]) }))).toBe(false);
  });

  it('never asks during a workout on the server, offline, or when an answer is slow', async () => {
    expect(await shouldAsk(deps({ workoutOnServer: () => Promise.resolve(true) }))).toBe(false);
    expect(await shouldAsk(deps({ workoutOnServer: () => Promise.reject(new Error('x')) }))).toBe(false);
    expect(await shouldAsk(deps({ saved: () => Promise.reject(new TypeError('Network request failed')) }))).toBe(false);
    const slow = shouldAsk(deps({ saved: never }), 5000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await slow).toBe(false);
  });

  it('looks at this phone last, so a yes given while it was reading counts', async () => {
    const order: string[] = [];
    await shouldAsk(
      deps({
        saved: () => Promise.resolve().then(() => (order.push('saved'), [])),
        waiting: () => Promise.resolve().then(() => (order.push('waiting'), [])),
      }),
    );
    expect(order).toEqual(['saved', 'waiting']);
  });
});

describe('questionPlace', () => {
  const calm = { ready: true, hasLog: false, unsent: 0, pathname: '/' };
  it('covers only with no workout anywhere on the phone', () => {
    expect(questionPlace(calm)).toBe('cover');
    expect(questionPlace({ ...calm, ready: false })).toBe('drop');
    expect(questionPlace({ ...calm, hasLog: true })).toBe('drop');
    expect(questionPlace({ ...calm, unsent: 1 })).toBe('drop');
  });
  it('a workout’s own page puts it off only while that workout is running or unsent', () => {
    for (const pathname of ['/log/abc', '/log/abc/reveal', '/log/abc/summary']) {
      expect(questionPlace({ ...calm, pathname })).toBe('cover');
      expect(questionPlace({ ...calm, pathname, hasLog: true })).toBe('drop');
      expect(questionPlace({ ...calm, pathname, unsent: 1 })).toBe('drop');
    }
  });
  it('drops once the account is deleted', () => {
    expect(questionPlace({ ...calm, pathname: '/account-deleted' })).toBe('drop');
  });
  it('steps aside on Delete account, but a workout still drops it there', () => {
    const there = { ...calm, pathname: '/delete-account' };
    expect(questionPlace(there)).toBe('aside');
    expect(questionPlace({ ...there, hasLog: true })).toBe('drop');
    expect(questionPlace({ ...there, unsent: 1 })).toBe('drop');
  });
});

describe('pressContinue', () => {
  const press = (over: Partial<Parameters<typeof pressContinue>[0]> = {}) => {
    const d = { ticked: true, kept: false, keep: vi.fn(), send: vi.fn(() => Promise.resolve<SendResult>('sent')), ...over };
    return { d, result: pressContinue(d, 4000) };
  };

  it('needs the tick, and records nothing without it', async () => {
    const { d, result } = press({ ticked: false });
    expect(await result).toBe('missing');
    expect(d.keep).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it('keeps the yes before it sends it, then lets them in', async () => {
    const order: string[] = [];
    const { result } = press({ keep: () => void order.push('keep'), send: () => (order.push('send'), Promise.resolve('sent')) });
    expect(await result).toBe('done');
    expect(order).toEqual(['keep', 'send']);
  });

  it('says so when there is no signal; the next press carries on without asking or sending again', async () => {
    expect(await press({ send: () => Promise.resolve('offline') }).result).toBe('offline');
    const second = press({ kept: true });
    expect(await second.result).toBe('done');
    expect(second.d.keep).not.toHaveBeenCalled();
    expect(second.d.send).not.toHaveBeenCalled();
  });

  it('never holds anyone up when the server refuses or is slow', async () => {
    expect(await press({ send: () => Promise.resolve('kept') }).result).toBe('done');
    expect(await press({ send: () => Promise.reject(new Error('x')) }).result).toBe('done');
    const slow = press({ send: never }).result;
    await vi.advanceTimersByTimeAsync(4000);
    expect(await slow).toBe('done');
  });
});
