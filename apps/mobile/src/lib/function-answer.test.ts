import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FunctionsFetchError, FunctionsHttpError, createClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE_FAILED, deleteMyAccount, deleteWithReauth } from './delete-account';
import { functionAnswer } from './function-answer';
import { isNoSignal } from './network-failure';

/** What Expo's fetch gives on the phone: everything a Response has, but not an instance of it. */
class PhoneAnswer {
  readonly headers = new Headers({ 'content-type': 'application/json' });
  private used = false;
  constructor(
    readonly status: number,
    private readonly text_: string,
  ) {}
  get ok() {
    return this.status < 300;
  }
  async text() {
    if (this.used) throw new TypeError('Body already used');
    this.used = true;
    return Promise.resolve(this.text_);
  }
  async json() {
    return JSON.parse(await this.text()) as unknown;
  }
}
const answer = (status: number, body: unknown) => new PhoneAnswer(status, JSON.stringify(body));

const invoke = vi.fn<() => Promise<{ data: unknown; error: unknown }>>();
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('./supabase', () => ({ supabase: { functions: { invoke } } }));
const { lookupBarcode, searchFoods } = await import('./food-items-api');
beforeEach(() => void invoke.mockReset());

describe('functionAnswer', () => {
  it('reads an answer that is not an instance of Response, as on the phone', async () => {
    expect(answer(403, {})).not.toBeInstanceOf(Response);
    await expect(functionAnswer(new FunctionsHttpError(answer(403, { error: 'x' })))).resolves.toEqual({ status: 403, body: { error: 'x' } });
    await expect(functionAnswer(new FunctionsHttpError(new Response('{"error":"x"}', { status: 403 })))).resolves.toEqual({ status: 403, body: { error: 'x' } });
    await expect(functionAnswer(new FunctionsHttpError(new PhoneAnswer(502, '<html>')))).resolves.toEqual({ status: 502, body: null });
  });

  it('is null when no answer came', async () => {
    for (const e of [new FunctionsFetchError(new Error('fetch failed: offline')), new Error('x'), { context: { status: 403 } }, null, undefined])
      await expect(functionAnswer(e)).resolves.toBeNull();
  });

  it('an answer is never "no signal", a dropped call is', () => {
    expect(isNoSignal(new FunctionsHttpError(answer(500, {})))).toBe(false);
    expect(isNoSignal(new FunctionsFetchError(new Error('fetch failed: The network connection was lost.')))).toBe(true);
  });

  // The trap this file is for: such a check passes every test in Node and never matches on the phone.
  it('nothing in the app asks "instanceof Response" (or Request, or Headers)', () => {
    const src = join(process.cwd(), 'src');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(300);
    const code = (f: string) => readFileSync(join(src, f), 'utf8').replace(/^\s*(\/\/|\/?\*).*$/gm, '');
    expect(files.filter((f) => /instanceof\s+(globalThis\.)?(Response|Request|Headers)\b/.test(code(f)))).toEqual([]);
  });
});

describe('Delete account with the phone’s answers', () => {
  const REAUTH = { error: 'reauth_required', message: 'For your security, sign in again to delete your account.' };
  /** The real supabase-js on a made-up server: only a token from the new sign-in may delete, as in the real function. */
  function phone(server: { login?: () => PhoneAnswer | Promise<never>; remove?: () => PhoneAnswer } = {}) {
    const calls: string[] = [];
    const session = (token: string) => ({ access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user: { id: 'u', email: 'sam@x.com' } });
    const fetch = (input: unknown, init?: { headers?: HeadersInit }) => {
      const path = new URL(String(input)).pathname;
      const token = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? '';
      if (path === '/auth/v1/token') {
        calls.push('sign in');
        return Promise.resolve(calls.length === 1 ? answer(200, session('old')) : (server.login?.() ?? answer(200, session('new'))));
      }
      calls.push(`delete with ${token}`);
      return Promise.resolve(token === 'new' ? (server.remove?.() ?? answer(200, { deleted: true })) : answer(403, REAUTH));
    };
    const client = createClient('http://phone.test', 'public-key', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetch as never } });
    return { client, calls, start: () => client.auth.signInWithPassword({ email: 'sam@x.com', password: 'pw' }) };
  }

  it('an old sign-in asks for the password, and the password finishes the deletion', async () => {
    const p = phone();
    await p.start();
    await expect(deleteMyAccount(p.client)).resolves.toEqual({ status: 'reauth_required', message: REAUTH.message });
    await expect(deleteWithReauth(p.client, 'sam@x.com', 'pw')).resolves.toEqual({ status: 'deleted' });
    expect(p.calls).toEqual(['sign in', 'delete with old', 'sign in', 'delete with new']);
  });

  it.each([
    ['a wrong password', () => answer(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' }), 'reauth_failed', 'That password didn’t work. Try again.'],
    ['too many tries', () => answer(429, { code: 'over_request_rate_limit', msg: 'Request rate limit reached' }), 'retry', 'Too many tries. Wait a minute, then try again.'],
    ['a server fault', () => answer(500, { code: 'unexpected_failure', msg: 'x' }), 'retry', DELETE_FAILED],
    ['no signal', () => Promise.reject(new Error('fetch failed: The Internet connection appears to be offline.')), 'retry', "You're offline. Check your connection and try again."],
  ])('%s at the password says so and deletes nothing', async (_name, login, status, message) => {
    const p = phone({ login });
    await p.start();
    await expect(deleteWithReauth(p.client, 'sam@x.com', 'pw')).resolves.toEqual({ status, message });
    expect(p.calls.filter((c) => c.startsWith('delete'))).toEqual([]);
  });

  it('after the right password, the answers of the deletion keep their own words', async () => {
    const message = "Coach accounts are closed by email. Write to support@sovafit.app and we'll do it for you.";
    for (const [remove, result] of [
      [answer(500, { error: 'retry' }), { status: 'retry', message: DELETE_FAILED }],
      [answer(429, { error: 'busy' }), { status: 'retry', message: DELETE_FAILED }],
      [answer(403, { error: 'forbidden' }), { status: 'retry', message: DELETE_FAILED }],
      [answer(409, { error: 'coach_account', message }), { status: 'coach_account', message }],
    ] as const) {
      const p = phone({ remove: () => remove });
      await p.start();
      await expect(deleteWithReauth(p.client, 'sam@x.com', 'pw')).resolves.toEqual(result);
    }
  });
});

describe('food search with the phone’s answers', () => {
  const failed = (status: number, body: unknown) => invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(answer(status, body)) });

  it.each([
    [429, { error: 'food_search_busy' }, 'food_search_busy'],
    [502, { error: 'upstream_unavailable' }, 'upstream_unavailable'],
    [503, {}, '503'],
  ])('%s keeps its code', async (status, body, code) => {
    failed(status, body);
    await expect(searchFoods('oats')).rejects.toMatchObject({ code, offline: false, noSignal: false });
  });

  it('a barcode nobody knows is "not found", not a failure', async () => {
    failed(404, { error: 'not_found' });
    await expect(lookupBarcode('4006381333931')).resolves.toBeNull();
  });

  it('no signal stays no signal', async () => {
    invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError(new Error('fetch failed: The network connection was lost.')) });
    await expect(searchFoods('oats')).rejects.toMatchObject({ code: null, noSignal: true });
  });
});
