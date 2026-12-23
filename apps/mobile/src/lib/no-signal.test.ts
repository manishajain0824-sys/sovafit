import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({ supabase: {} }));
import { isNetworkFailure, isNoSignal } from './network-failure';
import { FoodCallError } from './food-items-api';
import { planErrorText } from './meal-plan-logic';

// "No signal" only when the request never reached the server. Everything unsure reads as "Couldn't load" / "Couldn't save".
describe('isNoSignal', () => {
  it('a dropped or refused connection is no signal', () => {
    expect(isNoSignal({ message: 'TypeError: Network request failed', details: '', hint: '', code: '' })).toBe(true);
    expect(isNoSignal({ message: 'Error: fetch failed: The network connection was lost.', hint: '', code: '' })).toBe(true);
    expect(isNoSignal({ message: 'TypeError: Could not connect to the server.', code: '' })).toBe(true);
    expect(isNoSignal(new TypeError('Network request failed'))).toBe(true);
    expect(isNoSignal(Object.assign(new Error('Something went wrong.'), { cause: { message: 'TypeError: Network request failed', code: '' } }))).toBe(true);
  });
  it('the food-search function: a dropped connection (FunctionsFetchError with the fetch error inside) is no signal', () => {
    const inner = new TypeError('Network request failed');
    expect(isNoSignal(Object.assign(new Error('Failed to send a request to the Edge Function'), { name: 'FunctionsFetchError', context: inner }))).toBe(true);
    // an answer the function gave (a Response) or a timeout inside is not sure
    expect(isNoSignal({ name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code', context: new Response('{}', { status: 502 }) })).toBe(false);
    expect(isNoSignal(Object.assign(new Error('Failed to send a request to the Edge Function'), { name: 'FunctionsFetchError', context: new Error('The request timed out.') }))).toBe(false);
  });
  it('the 20 s timeout, a held read and a dropped queued read (postgrest hint) are not sure', () => {
    const aborted = { message: 'TypeError: Network request failed', details: '', hint: 'Request was aborted (timeout or manual cancellation)', code: '' };
    expect(isNetworkFailure(aborted)).toBe(true); // still retried and queued as before
    expect(isNoSignal(aborted)).toBe(false);
  });
  it('the app own aborted error (code ABORT_ERR, also on the cause or context) is not sure', () => {
    const own = Object.assign(new TypeError('Network request failed'), { code: 'ABORT_ERR' });
    expect(isNoSignal(own)).toBe(false);
    expect(isNoSignal(Object.assign(new Error('x'), { cause: own }))).toBe(false);
    expect(isNoSignal({ name: 'FunctionsFetchError', message: 'Failed to send a request', context: own })).toBe(false);
  });
  it('AbortError, TimeoutError and timeout wording are not sure', () => {
    expect(isNoSignal(Object.assign(new Error('Aborted'), { name: 'AbortError' }))).toBe(false);
    expect(isNoSignal(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toBe(false);
    expect(isNoSignal(new Error('The request timed out.'))).toBe(false);
  });
  it('a plain-text gateway page that says timeout is an answer, not no signal', () => {
    expect(isNoSignal({ message: 'upstream request timeout', details: '', hint: '', code: '' })).toBe(false);
    expect(isNoSignal({ message: '<html>504 Gateway Time-out: network error</html>', code: '' })).toBe(false);
  });
  it('an answer with a code or status is not no signal, and non-errors are false', () => {
    expect(isNoSignal({ message: 'permission denied', code: '42501' })).toBe(false);
    expect(isNoSignal({ message: 'x', status: 503 })).toBe(false);
    expect(isNoSignal(null)).toBe(false);
  });
});

describe('FoodCallError keeps offline (retry) apart from noSignal (wording)', () => {
  it('noSignal follows offline when not given (older callers)', () => {
    expect(new FoodCallError(null, true).noSignal).toBe(true);
    expect(new FoodCallError(null, false).noSignal).toBe(false);
  });
  it('an unsure failure stays offline for the retry but is not no signal', () => {
    const e = new FoodCallError(null, true, false);
    expect(e.offline).toBe(true);
    expect(e.noSignal).toBe(false);
  });
});

describe('a failed save with no signal flag says Couldn\'t save', () => {
  it('planErrorText', () => {
    expect(planErrorText(null, false)).toBe("Couldn't save. Please try again.");
  });
});
