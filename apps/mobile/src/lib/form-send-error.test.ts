import { describe, expect, it } from 'vitest';
import { isDefiniteRefusal } from './form-send-error';

const e = (code: string, extra: Record<string, unknown> = {}) => ({ code, message: 'x', ...extra });

describe('form send errors: temporary stays queued', () => {
  it.each([
    ['timeout (no code)', { message: 'AbortError: The operation was aborted', code: '' }],
    ['408 request timeout', e('', { status: 408 })],
    ['500', e('', { status: 500 })],
    ['502 gateway page (no code)', { message: '<html>Bad Gateway</html>', code: '', status: 502 }],
    ['503', e('', { status: 503 })],
    ['429 rate limit', e('', { status: 429 })],
    ['PT429 not paused', e('PT429')],
    ['401 expired sign-in', e('', { status: 401 })],
    ['PGRST301 JWT expired', e('PGRST301')],
    ['PGRST303 JWT claims', e('PGRST303')],
    ['PGRST000 no database connection', e('PGRST000')],
    ['PGRST001 internal connection', e('PGRST001')],
    ['PGRST002 schema cache', e('PGRST002')],
    ['PGRST003 pool timeout', e('PGRST003')],
    ['08006 connection failure', e('08006')],
    ['53300 too many connections', e('53300')],
    ['57014 query cancelled', e('57014')],
    ['40001 serialization failure', e('40001')],
    ['40P01 deadlock', e('40P01')],
    ['PT503', e('PT503')],
    ['unknown code', e('ZZ999')],
    ['no code at all', { message: 'weird' }],
  ])('%s is temporary', (_name, err) => {
    expect(isDefiniteRefusal(err)).toBe(false);
  });
});

describe('form send errors: real refusals are dropped', () => {
  it.each([
    ['42501 permission / RLS', e('42501')],
    ['403', e('', { status: 403 })],
    ['23514 check violation', e('23514')],
    ['23503 foreign key (form gone)', e('23503')],
    ['23505 unique violation', e('23505')],
    ['22P02 bad value', e('22P02')],
    ['PGRST116 not found', e('PGRST116')],
    ['PT403', e('PT403')],
    ['PT404', e('PT404')],
    ['404', e('', { status: 404 })],
  ])('%s is a refusal', (_name, err) => {
    expect(isDefiniteRefusal(err)).toBe(true);
  });
});
