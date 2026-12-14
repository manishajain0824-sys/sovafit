import type { Session } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { checkFailureKind, claimedAfterFailure, claimedFromSaved, forgetsSavedClaim, sessionAfterLoad, type Claimed } from './claim-state';

const ws = { workspaceId: 'ws1', workspaceName: 'Luca Fitness' };
const saved: Claimed = { userId: 'u1', workspace: ws, removedFrom: null, coachAccount: null, pendingInvite: null };
const noCoach: Claimed = { userId: 'u1', workspace: null, removedFrom: null, coachAccount: null, pendingInvite: null };
const network = { message: 'TypeError: Network request failed', code: '' };
const refused = { message: 'client paused', code: 'P0001', status: 400 };
const forbidden = { message: 'permission denied for table workspace_members', code: '42501', status: 403 };

describe('the coach link saved on the phone, at launch', () => {
  it('draws the app from it until the check answers', () => {
    expect(claimedFromSaved(null, 'u1', ws)).toEqual(saved);
  });

  it('never over an answer already in, nor for another account', () => {
    expect(claimedFromSaved(noCoach, 'u1', ws)).toBe(noCoach);
    expect(claimedFromSaved(null, 'u1', null)).toBeNull();
    expect(claimedFromSaved(saved, 'u2', ws)).toEqual({ ...saved, userId: 'u2' });
  });
});

describe('a failed coach-link check (review I1)', () => {
  it('saved link + no signal: the client stays in the app (as a connected client always did)', () => {
    expect(claimedAfterFailure(saved, 'u1', 'read', network)).toEqual({ claimed: saved, forgetSaved: false });
  });

  it('saved link + any other error (removed, paused, refused): moved out, and the saved link is forgotten', () => {
    for (const e of [refused, forbidden]) {
      expect(claimedAfterFailure(saved, 'u1', 'read', e)).toEqual({ claimed: noCoach, forgetSaved: true });
      expect(forgetsSavedClaim('read', e)).toBe(true);
    }
  });

  it('nothing shown yet: the "could not check" screen either way; the saved link goes only when it wasn’t no signal', () => {
    expect(claimedAfterFailure(null, 'u1', 'read', network)).toEqual({ claimed: noCoach, forgetSaved: false });
    expect(claimedAfterFailure(null, 'u1', 'read', refused)).toEqual({ claimed: noCoach, forgetSaved: true });
  });

  it('offline launch: the check fails before the saved link was drawn, and the saved link still keeps the client in', () => {
    expect(claimedAfterFailure(null, 'u1', 'read', network, ws)).toEqual({ claimed: saved, forgetSaved: false });
    expect(claimedAfterFailure(null, 'u1', 'read', { message: 'Bad Gateway', code: '', status: 502 }, ws).claimed).toEqual(saved);
    // A definitive refusal ignores it.
    expect(claimedAfterFailure(null, 'u1', 'read', forbidden, ws)).toEqual({ claimed: noCoach, forgetSaved: true });
  });

  it('a failed Join keeps the Join screen and the saved state', () => {
    const asked: Claimed = { ...noCoach, pendingInvite: ws };
    expect(claimedAfterFailure(asked, 'u1', 'claim', refused)).toEqual({ claimed: asked, forgetSaved: false });
  });

  it('another account’s state is never kept', () => {
    expect(claimedAfterFailure(saved, 'u2', 'read', network).claimed).toEqual({ ...noCoach, userId: 'u2' });
  });
});

describe('an outage is not a removal (re-review: transient vs definitive)', () => {
  const transient = {
    '502 gateway page, no code': { message: '<html>Bad Gateway</html>', code: '', status: 502 },
    'empty body, no code at all': { message: '', status: 503 },
    'PGRST002 (schema cache / database unreachable)': { message: 'Could not query the database for the schema cache', code: 'PGRST002', status: 503 },
    'PGRST000': { message: 'Could not connect with the database', code: 'PGRST000', status: 503 },
    '57014 statement timeout': { message: 'canceling statement due to statement timeout', code: '57014', status: 500 },
    'any 5xx with a code': { message: 'oops', code: 'XX000', status: 500 },
    'AbortError': Object.assign(new Error('Aborted'), { name: 'AbortError' }),
    'TimeoutError': Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' }),
    'no signal': network,
  };
  const definitive = {
    '42501 permission denied': forbidden,
    'PGRST301 JWT': { message: 'JWT expired', code: 'PGRST301', status: 401 },
    'PGRST302': { message: 'Anonymous access is disabled', code: 'PGRST302', status: 401 },
    'a raise of its own (paused client)': refused,
  };

  for (const [name, e] of Object.entries(transient)) {
    it(`${name}: transient, the saved link and the client stay`, () => {
      expect(checkFailureKind(e)).toBe('transient');
      expect(claimedAfterFailure(saved, 'u1', 'read', e)).toEqual({ claimed: saved, forgetSaved: false });
    });
  }

  for (const [name, e] of Object.entries(definitive)) {
    it(`${name}: definitive, moved out and the saved link forgotten`, () => {
      expect(checkFailureKind(e)).toBe('definitive');
      expect(claimedAfterFailure(saved, 'u1', 'read', e)).toEqual({ claimed: noCoach, forgetSaved: true });
    });
  }

});

describe('the session at launch (review M4)', () => {
  const stored = { access_token: 'a', refresh_token: 'r', user: { id: 'u1' } } as unknown as Session;
  const fresh = { access_token: 'b', refresh_token: 'r2', user: { id: 'u1' } } as unknown as Session;
  const retryable = Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError', status: 0 });

  it('uses supabase-js’s answer when it has one', () => {
    expect(sessionAfterLoad({ session: fresh, error: null }, stored)).toBe(fresh);
  });

  it('offline with an expired token (no session + a network error): keeps the saved one, no sign-in flash', () => {
    expect(sessionAfterLoad({ session: null, error: retryable }, stored)).toBe(stored);
    expect(sessionAfterLoad({ session: null, error: network }, stored)).toBe(stored);
  });

  it('a refused refresh, or no session at all: signed out', () => {
    const invalid = Object.assign(new Error('Invalid Refresh Token'), { name: 'AuthApiError', status: 400, code: 'refresh_token_not_found' });
    expect(sessionAfterLoad({ session: null, error: invalid }, stored)).toBeNull();
    expect(sessionAfterLoad({ session: null, error: null }, stored)).toBeNull();
    expect(sessionAfterLoad({ session: null, error: retryable }, null)).toBeNull();
  });
});

describe('a check that ran without a session token (bug 14 Dec 2026)', () => {
  it('a failed token refresh (offline or 5xx) or no session at all is only for now: the saved link stays', () => {
    const offline = Object.assign(new Error('Network request failed'), { name: 'AuthRetryableFetchError', status: 0 });
    const outage = Object.assign(new Error('Bad Gateway'), { name: 'AuthRetryableFetchError', status: 502 });
    const none = Object.assign(new Error('No signed-in session for the coach-link check'), { name: 'NoSessionError' });
    for (const e of [offline, outage, none]) {
      expect(checkFailureKind(e)).toBe('transient');
      expect(forgetsSavedClaim('read', e)).toBe(false);
    }
  });
});
