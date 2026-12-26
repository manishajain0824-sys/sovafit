import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgreementTick } from './join-consent';

type State = {
  session: null | { access_token: string; user: { id: string } };
  sessionError: unknown;
  answer: { data: unknown; error: unknown };
  calls: unknown[][];
};
const state = vi.hoisted((): State => ({ session: null, sessionError: null, answer: { data: null, error: null }, calls: [] }));

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(() => Promise.resolve(null)), setItem: vi.fn(() => Promise.resolve()), removeItem: vi.fn(() => Promise.resolve()) } }));
const reported = vi.hoisted(() => vi.fn());
vi.mock('./error-reporting', () => ({ reportError: reported }));
vi.mock('./log-api', () => ({ fetchInProgressLog: vi.fn(() => Promise.resolve(null)) }));
vi.mock('./supabase', () => {
  // A query builder that records each step and settles with state.answer.
  const builder = (): unknown =>
    new Proxy({}, {
      get: (_t, name) =>
        name === 'then'
          ? (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(state.answer).then(ok, no)
          : (...args: unknown[]) => (state.calls.push([name, ...args]), builder()),
    });
  return {
    supabase: {
      from: (...a: unknown[]) => (state.calls.push(['from', ...a]), builder()),
      rpc: (...a: unknown[]) => (state.calls.push(['rpc', ...a]), builder()),
      auth: { getSession: () => Promise.resolve({ data: { session: state.session }, error: state.sessionError }) },
    },
  };
});

const { fetchSwitch, fetchSaved, sendTick } = await import('./join-consent-api');
const tick: AgreementTick = { agreements: { terms: 'v1', privacy: 'v1', health_data: 'v1' }, source: 'join', agreedAt: '2026-12-25T10:00:00.000Z' };

beforeEach(() => {
  state.session = { access_token: 'token-1', user: { id: 'u1' } };
  state.sessionError = null;
  state.answer = { data: null, error: null };
  state.calls = [];
  reported.mockClear();
});

describe('sendTick', () => {
  it('saves the texts, where and when, as the person who ticked', async () => {
    expect(await sendTick('u1', tick)).toBe('sent');
    expect(state.calls).toEqual([
      ['rpc', 'save_my_agreements', { p_agreements: tick.agreements, p_source: 'join', p_agreed_at: tick.agreedAt }],
      // Tied to this person's own sign-in: a change of account meanwhile can't save it for someone else.
      ['setHeader', 'Authorization', 'Bearer token-1'],
    ]);
  });

  it('sends nothing for someone who is no longer signed in', async () => {
    state.session = { access_token: 'token-2', user: { id: 'u2' } };
    expect(await sendTick('u1', tick)).toBe('kept');
    state.session = null;
    expect(await sendTick('u1', tick)).toBe('kept');
    expect(state.calls).toEqual([]);
  });

  it('tells no signal from a refusal', async () => {
    state.answer = { data: null, error: { message: 'TypeError: Network request failed', code: '' } };
    expect(await sendTick('u1', tick)).toBe('offline');
    state.answer = { data: null, error: { message: 'Unknown text or version.', code: '22023', hint: 'unknown_version' } };
    expect(await sendTick('u1', tick)).toBe('kept');
    state.session = null;
    state.sessionError = new TypeError('Network request failed');
    expect(await sendTick('u1', tick)).toBe('offline');
  });
});

describe('a refused save', () => {
  it('is reported with its code only, never the server’s words, the person or their answer', async () => {
    state.answer = { data: null, error: { message: 'Unknown text or version for u1.', code: '22023', hint: 'unknown_version' } };
    await sendTick('u1', tick);
    expect(reported).toHaveBeenCalledTimes(1);
    const [area, error, extra] = reported.mock.calls[0] as [string, Error & { code: string }, unknown];
    expect([area, error.message, error.code, extra]).toEqual(['other', 'agreement not saved', '22023', { step: 'save_agreement' }]);
    expect(Object.keys(error)).toEqual(['code']);
  });

  it('says nothing when saved, with no signal, or when somebody else is signed in', async () => {
    await sendTick('u1', tick);
    state.answer = { data: null, error: { message: 'TypeError: Network request failed', code: '' } };
    await sendTick('u1', tick);
    state.session = null;
    await sendTick('u1', tick);
    expect(reported).not.toHaveBeenCalled();
  });
});

describe('the reads', () => {
  it('fail loudly, so a failed read is never taken for an answer', async () => {
    state.answer = { data: null, error: { message: 'x', code: '42703' } };
    await expect(fetchSwitch()).rejects.toBeTruthy();
    await expect(fetchSaved('u1')).rejects.toBeTruthy();
  });

  it('give the switch and this person’s own agreements', async () => {
    state.answer = { data: { join_consent_enabled: true }, error: null };
    expect(await fetchSwitch()).toBe(true);
    state.answer = { data: null, error: null };
    expect(await fetchSwitch()).toBe(false);
    state.answer = { data: [{ kind: 'terms', version: 'v1' }], error: null };
    expect(await fetchSaved('u1')).toEqual([{ kind: 'terms', version: 'v1' }]);
    expect(state.calls).toContainEqual(['eq', 'user_id', 'u1']);
  });
});
