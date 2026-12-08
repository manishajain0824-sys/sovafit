import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_PAUSED_MESSAGE } from '@caltracker/shared';
import { PAUSED_COPY, STORED_ACCESS_TIMEOUT_MS, accessKey, fetchAccess, isPausedRefusal, nextAccess, onPausedRefusal, parseStoredAccess, reportPausedRefusal } from './access';

const src = (data: unknown, error: unknown = null) => ({ read: () => Promise.resolve({ data, error }) });

afterEach(() => {
  vi.useRealTimers();
});

describe('fetchAccess', () => {
  it('reads my_access()', async () => {
    expect(await fetchAccess(src({ status: 'paused' }))).toBe('paused');
    expect(await fetchAccess(src({ status: 'active' }))).toBe('active');
    expect(await fetchAccess(src({ status: 'none' }))).toBe('none');
  });
  it('is null on an error, a strange answer or a throw', async () => {
    expect(await fetchAccess(src(null, { message: 'offline' }))).toBeNull();
    expect(await fetchAccess(src({ status: 'locked' }))).toBeNull();
    expect(await fetchAccess(src('paused'))).toBeNull();
    expect(await fetchAccess({ read: () => Promise.reject(new Error('down')) })).toBeNull();
  });
  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    const p = fetchAccess({ read: () => new Promise(() => undefined) }, 100);
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toBeNull();
  });
});

describe('nextAccess', () => {
  it('a failed read never locks anyone out, and never unlocks a paused account either', () => {
    expect(nextAccess('active', null)).toBe('active');
    expect(nextAccess('paused', null)).toBe('paused');
    expect(nextAccess('paused', 'active')).toBe('active');
    expect(nextAccess('active', 'paused')).toBe('paused');
    // Cold start: the server's answer ends 'checking'; a failed read leaves it to the stored answer (or its timeout).
    expect(nextAccess('checking', 'paused')).toBe('paused');
    expect(nextAccess('checking', null)).toBe('checking');
    expect(STORED_ACCESS_TIMEOUT_MS).toBeLessThanOrEqual(1000);
  });
});

describe('PAUSED_COPY', () => {
  it('uses the agreed sentence and never mentions prices, plans or upgrading (Apple)', () => {
    expect(PAUSED_COPY.body).toBe(CLIENT_PAUSED_MESSAGE);
    const all = Object.values(PAUSED_COPY).join(' ').toLowerCase();
    for (const word of ['price', 'plan', 'upgrade', 'pay', 'subscription', '$', '₹']) expect(all).not.toContain(word);
  });
});

describe('stored answer', () => {
  it('is kept per account under the app prefix (so Sign out forgets it)', () => {
    expect(accessKey('u1')).toBe('caltracker.access.u1');
  });
  it('reads back paused / none, anything else is active', () => {
    expect(parseStoredAccess('paused')).toBe('paused');
    expect(parseStoredAccess('none')).toBe('none');
    expect(parseStoredAccess(null)).toBe('active');
    expect(parseStoredAccess('garbage')).toBe('active');
  });
});

describe('paused refusals', () => {
  it('recognises the server refusal by message or hint, and nothing else', () => {
    expect(isPausedRefusal({ code: 'PT429', message: 'client_paused' })).toBe(true);
    expect(isPausedRefusal({ code: 'PT429', message: 'save_workout_log: client_paused', hint: 'client_paused' })).toBe(true);
    expect(isPausedRefusal({ code: 'PT429', message: 'rate_limited' })).toBe(false);
    expect(isPausedRefusal({ code: '42501', hint: 'not_a_client' })).toBe(false);
    expect(isPausedRefusal(null)).toBe(false);
  });
  it('recognises a Storage refusal (only the message text comes through)', () => {
    expect(isPausedRefusal({ statusCode: '400', message: 'client_paused' })).toBe(true);
    expect(isPausedRefusal({ statusCode: '403', message: 'new row violates row-level security policy' })).toBe(false);
  });
  it('tells every listener, survives a throwing one, and stops after unsubscribe', () => {
    const a = vi.fn();
    const offBad = onPausedRefusal(() => {
      throw new Error('x');
    });
    const off = onPausedRefusal(a);
    reportPausedRefusal();
    expect(a).toHaveBeenCalledTimes(1);
    off();
    offBad();
    reportPausedRefusal();
    expect(a).toHaveBeenCalledTimes(1);
  });
});

describe('PAUSED_COPY (fix wave)', () => {
  it('offers Delete account and does not claim nothing is deleted', () => {
    expect(PAUSED_COPY.deleteAccount).toBe('Delete account');
    expect(PAUSED_COPY.note.toLowerCase()).not.toContain('nothing is deleted');
  });
});
