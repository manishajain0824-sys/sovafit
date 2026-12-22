import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { user_id: string; expires_at: string; code_at?: string } | null;
const calls: { rpc: [string, unknown][]; deleted: Record<string, string>[] } = { rpc: [], deleted: [] };
const reply = { rpc: { data: null as unknown, error: null as { message: string } | null }, row: null as Row, rowError: null as { message: string } | null, deleteError: null as { message: string } | null };

const client = {
  rpc: (name: string, args: unknown) => {
    calls.rpc.push([name, args]);
    return Promise.resolve(reply.rpc);
  },
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: reply.row, error: reply.rowError }) }) }),
    delete: () => {
      const f: Record<string, string> = {};
      const q = {
        eq: (k: string, v: string) => {
          f[k] = v;
          return q;
        },
        then: (r: (v: unknown) => void) => {
          calls.deleted.push(f);
          r({ error: reply.deleteError });
        },
      };
      return q;
    },
  }),
};
const createClient = vi.fn(() => client);
vi.mock('@supabase/supabase-js', () => ({ createClient: (...a: unknown[]) => createClient(...(a as [])) }));
vi.mock('server-only', () => ({}));

const NOW = Date.parse('2026-12-21T12:00:00Z');
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
const ahead = (s: number) => new Date(NOW + s * 1000).toISOString();

async function load() {
  vi.resetModules();
  return await import('./store');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  calls.rpc = [];
  calls.deleted = [];
  reply.rpc = { data: null, error: null };
  reply.row = null;
  reply.rowError = null;
  reply.deleteError = null;
  createClient.mockClear();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db.test');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('service client', () => {
  it('refuses to run without a URL or key (never falls back to anything)', async () => {
    vi.stubEnv('SUPABASE_SECRET_KEY', '');
    const s = await load();
    await expect(s.takeAttempt('u')).rejects.toThrow('SUPABASE_SECRET_KEY');
    expect(createClient).not.toHaveBeenCalled();
  });

  it('uses the legacy service-role key when there is no secret key, and never keeps a session', async () => {
    vi.stubEnv('SUPABASE_SECRET_KEY', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'legacy');
    const s = await load();
    await s.takeAttempt('u');
    expect(createClient).toHaveBeenCalledWith('http://db.test', 'legacy', { auth: { persistSession: false, autoRefreshToken: false } });
  });

  it('builds the client once', async () => {
    const s = await load();
    await s.takeAttempt('u');
    await s.noteFailure('u');
    expect(createClient).toHaveBeenCalledTimes(1);
  });
});

describe('attempts and lock-out', () => {
  it('takeAttempt: a number is a slot, anything else is locked', async () => {
    const s = await load();
    reply.rpc.data = 3;
    expect(await s.takeAttempt('u1')).toBe(true);
    expect(calls.rpc[0]).toEqual(['admin_mfa_take_attempt', { p_user_id: 'u1' }]);
    reply.rpc.data = null;
    expect(await s.takeAttempt('u1')).toBe(false);
  });

  it('noteFailure: true means now locked', async () => {
    const s = await load();
    reply.rpc.data = true;
    expect(await s.noteFailure('u1')).toBe(true);
    reply.rpc.data = false;
    expect(await s.noteFailure('u1')).toBe(false);
  });

  it('a database error is thrown, never read as success or "not locked"', async () => {
    const s = await load();
    reply.rpc.error = { message: 'boom' };
    await expect(s.takeAttempt('u')).rejects.toThrow('admin-security: take attempt: boom');
    await expect(s.noteFailure('u')).rejects.toThrow('note failure: boom');
    await expect(s.clearFailures('u')).rejects.toThrow('clear failures: boom');
    await expect(s.recordCode('u', 's')).rejects.toThrow('record code: boom');
    await expect(s.takeSetup('u')).rejects.toThrow('take set-up: boom');
    await expect(s.noteSetup('u')).rejects.toThrow('record set-up: boom');
  });
});

describe('sessionState', () => {
  it('no session id is missing, without asking the database', async () => {
    const s = await load();
    expect(await s.sessionState('u1', null)).toBe('missing');
    expect(createClient).not.toHaveBeenCalled();
  });

  it('missing when there is no row or the row is another user\'s', async () => {
    const s = await load();
    expect(await s.sessionState('u1', 's1')).toBe('missing');
    reply.row = { user_id: 'someone-else', expires_at: ahead(60) };
    expect(await s.sessionState('u1', 's1')).toBe('missing');
  });

  it('ok before expiry, expired at and after it', async () => {
    const s = await load();
    reply.row = { user_id: 'u1', expires_at: ahead(1) };
    expect(await s.sessionState('u1', 's1')).toBe('ok');
    reply.row = { user_id: 'u1', expires_at: ago(0) };
    expect(await s.sessionState('u1', 's1')).toBe('expired');
    reply.row = { user_id: 'u1', expires_at: ago(5) };
    expect(await s.sessionState('u1', 's1')).toBe('expired');
  });

  it('a read error throws', async () => {
    const s = await load();
    reply.rowError = { message: 'nope' };
    await expect(s.sessionState('u1', 's1')).rejects.toThrow('load session: nope');
  });
});

describe('recordCode, takeSetup and sign-out', () => {
  it('recordCode: an id back means recorded, nothing means the session is too old', async () => {
    const s = await load();
    reply.rpc.data = 'sess-1';
    expect(await s.recordCode('u1', 's1')).toBe(true);
    expect(calls.rpc[0]).toEqual(['admin_record_code', { p_user_id: 'u1', p_session_id: 's1' }]);
    reply.rpc.data = null;
    expect(await s.recordCode('u1', 's1')).toBe(false);
  });

  it('takeSetup is true only for exactly true', async () => {
    const s = await load();
    for (const [data, want] of [[true, true], [false, false], [null, false], ['true', false]] as const) {
      reply.rpc.data = data;
      expect(await s.takeSetup('u1')).toBe(want);
    }
  });

  it('forgetSession deletes only this user\'s session and throws on error', async () => {
    const s = await load();
    await s.forgetSession('u1', 's1');
    expect(calls.deleted.at(-1)).toEqual({ session_id: 's1', user_id: 'u1' });
    reply.deleteError = { message: 'x' };
    await expect(s.forgetSession('u1', 's1')).rejects.toThrow('forget session: x');
  });
});

describe('codeFresh (owner actions need a code from the last 10 minutes)', () => {
  it('false with no session id, no row, another user, or an expired session', async () => {
    const s = await load();
    expect(await s.codeFresh('u1', null)).toBe(false);
    expect(await s.codeFresh('u1', 's1')).toBe(false);
    reply.row = { user_id: 'other', code_at: ago(10), expires_at: ahead(600) };
    expect(await s.codeFresh('u1', 's1')).toBe(false);
    reply.row = { user_id: 'u1', code_at: ago(10), expires_at: ago(1) };
    expect(await s.codeFresh('u1', 's1')).toBe(false);
  });

  it('true just inside the fresh window, false at it', async () => {
    const s = await load();
    const { FRESH_CODE_SECONDS } = await import('./fresh');
    reply.row = { user_id: 'u1', code_at: ago(FRESH_CODE_SECONDS - 1), expires_at: ahead(3600) };
    expect(await s.codeFresh('u1', 's1')).toBe(true);
    reply.row = { user_id: 'u1', code_at: ago(FRESH_CODE_SECONDS), expires_at: ahead(3600) };
    expect(await s.codeFresh('u1', 's1')).toBe(false);
  });
});
