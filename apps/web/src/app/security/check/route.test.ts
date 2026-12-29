import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// /security/check (the method check) must never turn a code-only session into a secure one: codes count only through
// the code step (verifyCode), which holds the lock-out. A session at AAL2 by codes sent straight to Supabase Auth goes
// back to the code step.

const checkMethods = vi.fn<(...a: unknown[]) => Promise<unknown>>();
const vouch = vi.fn<(...a: unknown[]) => Promise<void>>();
const setSessionStep = vi.fn<(...a: unknown[]) => Promise<void>>();
const setCookie = vi.fn<(...a: unknown[]) => void>();
let ctx: Record<string, unknown>;

vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ set: (...a: unknown[]) => setCookie(...a), get: vi.fn(), delete: vi.fn() }) }));
vi.mock('../context', () => ({ loadSecurityContext: () => Promise.resolve(ctx) }));
vi.mock('@/lib/coach-security/store', () => ({ checkMethods: (...a: unknown[]) => checkMethods(...a), recordSignIn: vi.fn() }));
vi.mock('@/lib/coach-security/server', () => ({
  clearSessionStep: vi.fn(),
  freshStepExpiry: () => new Date(),
  setSessionStep: (...a: unknown[]) => setSessionStep(...a),
  setFreshProof: () => Promise.resolve(),
  vouch: (...a: unknown[]) => vouch(...a),
}));

import { ENDED_SESSION_COOKIE } from '@/lib/ended-session';
import { GET as signedOut } from '../signed-out/route';
import { GET } from './route';

const NOW = Math.floor(Date.now() / 1000);
const makeCtx = (amr: Array<{ method: string; timestamp: number }>) => ({
  claims: { userId: 'u1', sessionId: 's1', aal: 'aal2', amr },
  state: { verdict: { kind: 'method_check' }, route: '/security/check', facts: { codesSaved: true } },
  supabase: { auth: { signOut: vi.fn() } },
  row: null,
  host: 'localhost:3000',
  methods: () => Promise.resolve({ passkey: true, totp: true }),
});

beforeEach(() => {
  checkMethods.mockReset().mockResolvedValue({ ok: true, removed: 0 });
  vouch.mockReset();
  setSessionStep.mockReset();
  setCookie.mockReset();
});

describe('GET /security/check', () => {
  it('sends a code-only session to the code step without marking or vouching for it', async () => {
    ctx = makeCtx([{ method: 'password', timestamp: NOW - 10 }, { method: 'totp', timestamp: NOW }]);
    const res = await GET(new NextRequest('https://coach.test/security/check?next=%2Fclients'));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/security/verify?next=%2Fclients');
    expect(checkMethods).not.toHaveBeenCalled();
    expect(setSessionStep).not.toHaveBeenCalled();
    expect(vouch).not.toHaveBeenCalled();
  });

  it('checks and vouches for a passkey sign-in', async () => {
    ctx = makeCtx([{ method: 'passkey', timestamp: NOW }]);
    const res = await GET(new NextRequest('https://coach.test/security/check?next=%2Fclients'));
    expect(res.headers.get('location')).toBe('/clients');
    expect(checkMethods).toHaveBeenCalledWith('u1', { usedPasskey: true, usedCode: false, codeProven: false });
    expect(setSessionStep).toHaveBeenCalled();
    expect(vouch).toHaveBeenCalledWith(expect.anything(), 'passkey', expect.any(Date));
  });

  it.each([['planted', 'method-removed'], ['passkeys_off', 'passkeys-off'], ['admin_code', 'two-step-again']])(
    'refused (%s): ends the session and tells the sign-in page whose it was, not that they chose it',
    async (reason, error) => {
      ctx = makeCtx([{ method: 'passkey', timestamp: NOW }]);
      checkMethods.mockResolvedValue({ ok: false, reason });
      const res = await GET(new NextRequest('https://coach.test/security/check'));
      expect(res.headers.get('location')).toBe(`/sign-in?error=${error}`);
      expect(setCookie).toHaveBeenCalledWith(ENDED_SESSION_COOKIE, expect.stringMatching(/^u1\.ended\./), expect.objectContaining({ httpOnly: true, maxAge: 60 }));
    },
  );
});

describe('GET /security/signed-out', () => {
  it('only ends a session from before "Sign out everywhere", and says whose it was', async () => {
    ctx = makeCtx([]);
    expect((await signedOut()).headers.get('location')).toBe('/security');
    expect(setCookie).not.toHaveBeenCalled();
    ctx = { ...makeCtx([]), state: { verdict: { kind: 'stale' } } };
    expect((await signedOut()).headers.get('location')).toBe('/sign-in?error=signed-out');
    expect(setCookie).toHaveBeenCalledWith(ENDED_SESSION_COOKIE, expect.stringMatching(/^u1\.ended\./), expect.objectContaining({ httpOnly: true, maxAge: 60 }));
  });
});
