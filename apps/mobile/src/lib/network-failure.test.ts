import { describe, expect, it } from 'vitest';
import { isNetworkFailure } from './network-failure';

describe('isNetworkFailure', () => {
  it('recognises the PostgREST shape for a dropped connection', () => {
    expect(isNetworkFailure({ message: 'TypeError: Network request failed', details: '', hint: '', code: '' })).toBe(true);
  });
  it('recognises the storage-js shape for a dropped connection', () => {
    const e = Object.assign(new Error('Network request failed'), { name: 'StorageUnknownError', originalError: new TypeError('Network request failed') });
    expect(isNetworkFailure(e)).toBe(true);
  });
  it('recognises a plain fetch TypeError and a timeout', () => {
    expect(isNetworkFailure(new TypeError('Network request failed'))).toBe(true);
    expect(isNetworkFailure(new Error('The request timed out.'))).toBe(true);
  });
  it('does not treat an answer from the server as a dropped connection', () => {
    expect(isNetworkFailure({ message: 'permission denied', code: '42501' })).toBe(false);
    expect(isNetworkFailure({ name: 'StorageApiError', message: 'Payload too large', status: 413, statusCode: '413' })).toBe(false);
    expect(isNetworkFailure({ message: 'new row violates row-level security policy', status: 403 })).toBe(false);
  });
  it('is false for things that are not errors', () => {
    expect(isNetworkFailure(null)).toBe(false);
    expect(isNetworkFailure('Network request failed')).toBe(false);
  });
});

describe('isOfflineError / isPostgrestShapeError (build 18)', () => {
  it('looks one level into cause, as the read helpers keep the server error there', async () => {
    const { isOfflineError } = await import('./network-failure');
    expect(isOfflineError(Object.assign(new Error('Something went wrong.'), { cause: { message: 'TypeError: Network request failed', code: '' } }))).toBe(true);
    expect(isOfflineError(Object.assign(new Error('Something went wrong.'), { cause: { message: 'denied', code: '42501' } }))).toBe(false);
    expect(isOfflineError(new Error('Something went wrong.'))).toBe(false);
    expect(isOfflineError({ message: 'TypeError: Network request failed', code: '' })).toBe(true);
  });

  it('PGRST2xx only', async () => {
    const { isPostgrestShapeError } = await import('./network-failure');
    expect(isPostgrestShapeError({ code: 'PGRST200', message: 'Could not find a relationship' })).toBe(true);
    expect(isPostgrestShapeError({ code: 'PGRST201' })).toBe(true);
    expect(isPostgrestShapeError({ code: 'PGRST116' })).toBe(false);
    expect(isPostgrestShapeError({ code: '', message: 'TypeError: Network request failed' })).toBe(false);
    expect(isPostgrestShapeError(null)).toBe(false);
  });
});

describe('AbortError / TimeoutError count as no signal (re-review)', () => {
  it('matches by name', async () => {
    const { isNetworkFailure } = await import('./network-failure');
    expect(isNetworkFailure(Object.assign(new Error('Aborted'), { name: 'AbortError' }))).toBe(true);
    expect(isNetworkFailure(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toBe(true);
  });
});

describe('iOS fetch wording of this React Native (seen on the simulator, build 18)', () => {
  it('a dropped or refused connection is no signal', async () => {
    const { isNetworkFailure, isOfflineError } = await import('./network-failure');
    const dropped = { message: 'Error: fetch failed: The network connection was lost.', details: 'Error: The network connection was lost.', hint: '', code: '' };
    expect(isNetworkFailure(dropped)).toBe(true);
    expect(isNetworkFailure({ message: 'TypeError: Could not connect to the server.', code: '' })).toBe(true);
    expect(isOfflineError(Object.assign(new Error('Something went wrong.'), { cause: dropped }))).toBe(true);
    // An answer from the server still isn't.
    expect(isNetworkFailure({ message: 'fetch failed', code: '42501' })).toBe(false);
  });
});
