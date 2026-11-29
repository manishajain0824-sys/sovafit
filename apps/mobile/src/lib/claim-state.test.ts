import type { Session } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { claimedAfterFailure, claimedFromSaved, forgetsSavedClaim, sessionAfterLoad, type Claimed } from './claim-state';

const ws = { workspaceId: 'ws1', workspaceName: 'Luca Fitness' };
const saved: Claimed = { userId: 'u1', workspace: ws, removedFrom: null, coachAccount: null, pendingInvite: null };
const noCoach: Claimed = { userId: 'u1', workspace: null, removedFrom: null, coachAccount: null, pendingInvite: null };
const network = { message: 'TypeError: Network request failed', code: '' };
const refused = { message: 'client paused', code: 'P0001' };
const forbidden = { message: 'permission denied for table workspace_members', code: '42501' };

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
    for (const e of [refused, forbidden, new Error('boom')]) {
      expect(claimedAfterFailure(saved, 'u1', 'read', e)).toEqual({ claimed: noCoach, forgetSaved: true });
      expect(forgetsSavedClaim('read', e)).toBe(true);
    }
  });

  it('nothing shown yet: the "could not check" screen either way; the saved link goes only when it wasn’t no signal', () => {
    expect(claimedAfterFailure(null, 'u1', 'read', network)).toEqual({ claimed: noCoach, forgetSaved: false });
    expect(claimedAfterFailure(null, 'u1', 'read', refused)).toEqual({ claimed: noCoach, forgetSaved: true });
  });

  it('a failed Join keeps the Join screen and the saved state', () => {
    const asked: Claimed = { ...noCoach, pendingInvite: ws };
    expect(claimedAfterFailure(asked, 'u1', 'claim', refused)).toEqual({ claimed: asked, forgetSaved: false });
  });

  it('another account’s state is never kept', () => {
    expect(claimedAfterFailure(saved, 'u2', 'read', network).claimed).toEqual({ ...noCoach, userId: 'u2' });
  });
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
